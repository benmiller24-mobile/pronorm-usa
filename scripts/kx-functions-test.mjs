// End-to-end checks of the Kitchen Expert functions with an in-memory database and a scripted model.
// No network, no keys:   node scripts/kx-functions-test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const fake = pathToFileURL(path.resolve('scripts/kx-fake-supabase.mjs')).href;
register('data:text/javascript,' + encodeURIComponent(
  `export async function resolve(s, c, n) { return s === '@supabase/supabase-js' ? { url: ${JSON.stringify(fake)}, shortCircuit: true } : n(s, c); }`));

process.env.PUBLIC_SUPABASE_URL = 'http://db.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
process.env.ANTHROPIC_API_KEY = 'test-key';
process.env.RESEND_API_KEY = 'resend-key';

const { state } = await import(fake);
const ask = (await import('../netlify/functions/kx-ask.mjs')).default;
const action = (await import('../netlify/functions/kx-action.mjs')).default;

const A = '00000000-0000-0000-0000-0000000000a1', B = '00000000-0000-0000-0000-0000000000b1';
const uid = (n) => `10000000-0000-0000-0000-0000000000${n}`;
state.users = {
  jill: { id: uid('a1'), email: 'jill@dealer-a.test' }, annie: { id: uid('a2'), email: 'annie@dealer-a.test' },
  brooke: { id: uid('b1'), email: 'brooke@dealer-b.test' }, ben: { id: uid('c1'), email: 'ben@pronormusa.test' },
  ghost: { id: uid('ff'), email: 'ghost@nowhere.test' },
};
state.tables = {
  dealers: [
    { id: A, user_id: uid('a1'), company_name: 'Dealer A', contact_name: 'Jill Folwell', email: 'jill@dealer-a.test', role: 'dealer', parent_dealer_id: null },
    { id: '00000000-0000-0000-0000-0000000000a2', user_id: uid('a2'), company_name: 'Dealer A', contact_name: 'Annie', email: 'annie@dealer-a.test', role: 'designer', parent_dealer_id: A },
    { id: B, user_id: uid('b1'), company_name: 'Dealer B', contact_name: 'Brooke', email: 'brooke@dealer-b.test', role: 'dealer', parent_dealer_id: null },
    { id: '00000000-0000-0000-0000-0000000000c1', user_id: uid('c1'), company_name: 'Pronorm USA', contact_name: 'Ben Miller', email: 'ben@pronormusa.test', role: 'admin', parent_dealer_id: null },
  ],
  kx_settings: [{ id: true, expert_email: '', reply_to_email: '', expert_label: 'Pronorm export team', model: 'claude-sonnet-5-5', dealers_enabled: true, daily_limit: 5 }],
  kx_answers: [{ id: '50000000-0000-0000-0000-000000000001', question: 'Pending one', answer: 'Pending answer text', status: 'pending', source_label: 'Pronorm export team', product_lines: [] }],
  kx_questions: [],
  dd_jobs: [{ id: 'j-b', dealer_id: B }, { id: 'j-a', dealer_id: A }],
  dd_rooms: [
    { id: '70000000-0000-0000-0000-0000000000b1', job_id: 'j-b', name: 'Secret B kitchen', spec: { product_line: 'X-line' } },
    { id: '70000000-0000-0000-0000-0000000000a1', job_id: 'j-a', name: 'Wheat Ridge kitchen', spec: { product_line: 'Y-line', handle: 'Handleless' } },
  ],
};

// scripted model + email capture
const modelCalls = [];
const emails = [];
let modelMode = 'ok';
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  if (String(url).includes('api.resend.com')) { emails.push(body); return { ok: true, json: async () => ({ id: 'e1' }) }; }
  if (String(url).includes('api.anthropic.com')) {
    modelCalls.push(body);
    if (modelMode === 'denied') return { ok: false, status: 401, text: async () => 'invalid x-api-key' };
    const last = body.messages[body.messages.length - 1];
    if (typeof last.content === 'string') return { ok: true, json: async () => ({ content: [{ type: 'tool_use', id: 't1', name: 'standard_sizes', input: { line: 'y-line', category: 'Tall units' } }, { type: 'tool_use', id: 't0', name: 'search_confirmed_answers', input: { query: 'tall' } }], usage: { input_tokens: 10, output_tokens: 5 } }) };
    return { ok: true, json: async () => ({ content: [{ type: 'tool_use', id: 't2', name: 'final_answer', input: { answer: 'No. The nearest Y-line tall widths are 900 mm and 1200 mm.', refs: ['Z:y-line:Tall units'], grounded: true, needs_expert: false } }], usage: { input_tokens: 20, output_tokens: 9 } }) };
  }
  throw new Error(`unexpected fetch ${url}`);
};

const pending = [];
const ctx = { waitUntil: (p) => pending.push(p) };
const call = async (fn, who, body, method = 'POST', qs = '') => {
  const res = await fn(new Request(`https://portal.test/.netlify/functions/x${qs}`, { method, headers: who ? { authorization: `Bearer ${who}`, 'content-type': 'application/json' } : {}, body: method === 'POST' ? JSON.stringify(body) : undefined }), ctx);
  await Promise.all(pending.splice(0));
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
};
const row = (id) => state.tables.kx_questions.find((r) => r.id === id);

// health, CORS, sign-in
let r = await call(ask, null, null, 'GET', '?health=1');
assert.equal(r.status, 200); assert.ok(r.body.knowledge.counts.passages > 2500); assert.equal(r.body.connected, true);
assert.equal((await call(ask, null, null, 'GET')).status, 404);
assert.equal((await call(ask, null, null, 'OPTIONS')).status, 204);
assert.equal((await call(ask, null, { question: 'Hello there?' })).status, 401);
assert.equal((await call(ask, 'nobody', { question: 'Hello there?' })).status, 401);
assert.equal((await call(ask, 'ghost', { question: 'Hello there?' })).status, 403, 'a login without a portal profile is refused');
assert.equal((await call(ask, 'jill', { question: 'a' })).status, 400);
assert.equal((await call(ask, 'jill', { question: 'x'.repeat(1501) })).status, 400);

// dealer asks from her own Design Desk room
r = await call(ask, 'jill', { question: 'Can I get a 36 inch tall in Y-line?', line: 'Y-LINE', room_id: '70000000-0000-0000-0000-0000000000a1' });
assert.equal(r.status, 202);
const q1 = row(r.body.id);
assert.deepEqual([q1.status, q1.grounded, q1.needs_expert, q1.dealer_id, q1.asker_company], ['answered', true, false, A, 'Dealer A']);
assert.equal(q1.citations.length, 1); assert.equal(q1.citations[0].kind, 'sizes');
assert.match(modelCalls[0].messages[0].content, /Product line the dealer selected: y-line[\s\S]*Wheat Ridge kitchen[\s\S]*handle: Handleless/);
assert.equal(modelCalls[0].model, 'claude-sonnet-5-5');
assert.equal(state.rpcCalls.at(-1)[1].include_pending, false, 'dealers never get unapproved answers');
assert.ok(!JSON.stringify(q1.citations).includes('Pending'), 'no pending answer cited');

// follow-up in the same thread carries the history; another user cannot borrow the thread
r = await call(ask, 'jill', { question: 'And in X-line?', thread_id: q1.thread_id });
assert.equal(row(r.body.id).thread_id, q1.thread_id);
assert.equal(modelCalls.at(-2).messages.length, 3);
r = await call(ask, 'brooke', { question: 'Sneak into the thread?', thread_id: q1.thread_id, room_id: '70000000-0000-0000-0000-0000000000a1' });
assert.notEqual(row(r.body.id).thread_id, q1.thread_id);
assert.ok(!modelCalls.at(-2).messages[0].content.includes('Wheat Ridge'), 'another dealer\'s room is never used as context');
assert.equal(row(r.body.id).dealer_id, B);

// designer's questions belong to the parent dealership; admin's belong to nobody and may see pending answers
r = await call(ask, 'annie', { question: 'Plinth heights?' });
assert.equal(row(r.body.id).dealer_id, A);
r = await call(ask, 'ben', { question: 'Testing a pending answer' });
assert.equal(row(r.body.id).dealer_id, null);
assert.equal(state.rpcCalls.at(-1)[1].include_pending, true);

// daily limit and the off switch
for (let i = 0; i < 3; i++) await call(ask, 'jill', { question: `Filler question ${i}?` });
assert.equal((await call(ask, 'jill', { question: 'One too many?' })).status, 429);
state.tables.kx_settings[0].dealers_enabled = false;
assert.equal((await call(ask, 'brooke', { question: 'Still there?' })).status, 403);
assert.equal((await call(ask, 'ben', { question: 'Admin can still test?' })).status, 202);
state.tables.kx_settings[0].dealers_enabled = true;

// a refused API key fails the question with a message the dealer can act on
modelMode = 'denied';
r = await call(ask, 'brooke', { question: 'Will this fail cleanly?' });
assert.equal(row(r.body.id).status, 'failed');
assert.match(row(r.body.id).error, /Pronorm USA needs to check the API key/);
modelMode = 'ok';

// feedback: only the asker
assert.equal((await call(action, 'brooke', { action: 'feedback', id: q1.id, value: -1 })).status, 403);
assert.equal((await call(action, 'annie', { action: 'feedback', id: q1.id, value: 1 })).status, 403);
r = await call(action, 'jill', { action: 'feedback', id: q1.id, value: -1, note: 'The client needs 36 exactly.' });
assert.deepEqual([r.status, q1.feedback, q1.feedback_note], [200, -1, 'The client needs 36 exactly.']);
assert.equal((await call(action, 'jill', { action: 'feedback', id: 'not-a-uuid', value: 1 })).status, 400);

// escalate: nothing is emailed until an admin has entered an address
r = await call(action, 'annie', { action: 'escalate', id: q1.id, note: 'Client insists on 36 in.' });
assert.deepEqual([r.status, r.body.emailed, q1.escalation, emails.length], [200, false, 'requested', 0]);
assert.equal((await call(action, 'brooke', { action: 'escalate', id: q1.id })).status, 403);
state.tables.kx_settings[0].expert_email = 'export@pronorm.test';
state.tables.kx_settings[0].reply_to_email = 'ben@pronormusa.test';
r = await call(ask, 'brooke', { question: 'Can uppers be 13 inches deep?' });
const q2 = row(r.body.id);
r = await call(action, 'brooke', { action: 'escalate', id: q2.id });
assert.deepEqual([r.body.emailed, emails.length, emails[0].to[0], emails[0].reply_to], [true, 1, 'export@pronorm.test', 'ben@pronormusa.test']);
assert.match(emails[0].text, /Can uppers be 13 inches deep\?[\s\S]*Asked by: Dealer B[\s\S]*NOT CONFIRMED/);
assert.ok(!emails[0].text.includes('brooke@'), 'the dealer\'s email address is not passed to Pronorm');
r = await call(action, 'brooke', { action: 'escalate', id: q2.id });
assert.equal(r.body.already, true); assert.equal(emails.length, 1, 'asking twice does not email twice');

// recording Pronorm's reply: admin only; saved as a confirmed answer; the dealer is told
assert.equal((await call(action, 'brooke', { action: 'expert_answer', id: q2.id, answer: 'I answer myself' })).status, 403);
assert.equal((await call(action, 'ben', { action: 'expert_answer', id: q2.id, answer: 'no' })).status, 400);
r = await call(action, 'ben', { action: 'expert_answer', id: q2.id, answer: 'Yes: wall units can be made 351 mm deep as standard.', question: 'Can wall units be 13 in deep?', product_lines: ['Y-Line', 'bogus'], notify: true });
assert.deepEqual([r.status, r.body.saved, r.body.emailed], [200, true, true]);
const saved = state.tables.kx_answers.find((a) => a.id === r.body.answer_id);
assert.deepEqual([saved.status, saved.origin, saved.origin_question_id, saved.product_lines, saved.question], ['approved', 'escalation', q2.id, ['y-line'], 'Can wall units be 13 in deep?']);
assert.deepEqual([q2.escalation, q2.expert_answer_id], ['answered', saved.id]);
assert.equal(emails[1].to[0], 'brooke@dealer-b.test');
assert.match(emails[1].text, /Hi Brooke,[\s\S]*wall units can be made 351 mm deep[\s\S]*\/dealer-portal\/expert\?q=/);
// answering again updates the same confirmed answer instead of adding a duplicate
const before = state.tables.kx_answers.length;
await call(action, 'ben', { action: 'expert_answer', id: q2.id, answer: 'Yes: 351 mm is a standard wall unit carcase depth.' });
assert.equal(state.tables.kx_answers.length, before);
assert.equal(saved.answer, 'Yes: 351 mm is a standard wall unit carcase depth.');
assert.equal((await call(action, 'brooke', { action: 'escalate', id: q2.id })).status, 409);
// answer without saving, and dismiss
r = await call(action, 'ben', { action: 'expert_answer', id: q1.id, answer: 'One-off: we will review the drawing with the factory.', save: false });
assert.deepEqual([r.body.saved, r.body.answer_id, q1.escalation], [false, null, 'answered']);
assert.equal((await call(action, 'jill', { action: 'dismiss', id: q1.id })).status, 403);
assert.equal((await call(action, 'ben', { action: 'dismiss', id: q1.id })).status, 200);
assert.equal((await call(action, 'ben', { action: 'nonsense', id: q1.id })).status, 400);

console.log(`Kitchen Expert function checks passed (${state.tables.kx_questions.length} questions, ${emails.length} emails, ${modelCalls.length} model calls simulated).`);
