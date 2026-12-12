// Offline checks for the Kitchen Expert: retrieval, citation validation and the answer loop
// (with a scripted stand-in for the model; no API key and no network needed).
//   node scripts/kx-test.mjs            asserts only
//   node scripts/kx-test.mjs --show     also prints what each sample question retrieves
import assert from 'node:assert/strict';
import {
  loadKnowledge, knowledgeSummary, tokenize, searchBook, findCatalogItems, standardSizes, searchSpecial,
  describeRef, runExpert, finalize, anthropicCaller, TOOLS, SYSTEM_PROMPT, contextBlock,
} from '../netlify/lib/kx-engine.mjs';

const show = process.argv.includes('--show');
const t0 = Date.now();
const k = loadKnowledge();
const loadMs = Date.now() - t0;
const sum = knowledgeSummary();
assert.ok(sum.counts.passages > 2500, 'book passages loaded');
assert.ok(sum.counts.catalog_items > 15000, 'catalogue items loaded');
assert.ok(loadMs < 8000, `knowledge loads fast enough (${loadMs} ms)`);

// tokenizer folds line names and trade phrases
assert.deepEqual(tokenize('Y-line tall units, push-to-open'), ['yline', 'tall', 'unit', 'pushtoopen']);
assert.deepEqual(tokenize('Is it possible with Pronorm?'), []);

// no list prices in the knowledge: the ten price-group columns must be gone from order lines
const priceRows = k.chunks.filter((c) => /U 30-38-30\s+\d{3}\s+\d{3}\s+\d{3}/.test(c[2])).length;
assert.equal(priceRows, 0, 'price columns stripped from order lines');
assert.ok(!JSON.stringify(k.special).includes('"price"'), 'special constructions carry no price');

// retrieval: each sample question should surface a passage containing the expected words
const samples = [
  ['150 cm wide base unit carcase supplied', 'y-line', /carcase 90 cm wide and a carcase 60 cm wide/i],
  ['carcase heights plinth height table of dimensions', 'proline', /plinth/i],
  ['increased depth carcase side', 'proline', /depth/i],
  ['tall unit for an appliance niche height', 'proline', /niche height/i],
  ['cleaning lacquer fronts care', '', /clean/i],
];
for (const [q, line, expect] of samples) {
  const hits = searchBook(q, { line });
  assert.ok(hits.length > 0, `book search returns passages for "${q}"`);
  assert.ok(hits.some((h) => expect.test(h.text)), `"${q}" finds the expected passage`);
  if (show) console.log(`\n"${q}" [${line || 'any'}]\n` + hits.slice(0, 3).map((h) => `  ${h.ref}  ${h.text.split('\n').slice(0, 2).join(' / ').slice(0, 110)}`).join('\n'));
}
assert.deepEqual(searchBook(''), []);
assert.deepEqual(searchBook('zzzqqq xxyyzz'), []);

// the 36 inch tall question: 36 in = 91.4 cm is not a standard tall width; 90 cm is, in y-line
const tallY = standardSizes({ line: 'y-line', category: 'Tall units' });
assert.equal(tallY.length, 1);
assert.ok(tallY[0].widths_cm.includes(90) && !tallY[0].widths_cm.includes(91.4));
const tall90 = findCatalogItems({ line: 'y-line', category: 'Tall units', width_cm: 90 });
assert.ok(tall90.total > 0 && tall90.items.every((i) => i.width_cm === 90 && i.line === 'y-line'));
assert.equal(findCatalogItems({ line: 'y-line', category: 'Tall units', width_cm: 91 }).total, 0);
const bySku = findCatalogItems({ sku: 'U 30-38-30' });
assert.ok(bySku.items.some((i) => i.order_no === 'U 30-38-30' && i.book_page === 153));
assert.ok(findCatalogItems({ sku: 'hsp 60-214', line: 'proline' }).total > 3, 'prefix search, any case');
assert.ok(searchSpecial({ query: 'increased depth carcase side', line: 'proline' }).length > 0);
if (show) console.log('\ny-line tall widths (cm):', tallY[0].widths_cm, '\n90 cm y-line talls:', tall90.total, tall90.items.slice(0, 4).map((i) => i.order_no));

// citations: real refs resolve to a label and a deep link; made-up refs do not
const book = describeRef('B:pc25:153');
assert.match(book.label, /Proline & Classicline spec book 2025, page 153/);
assert.match(book.url, /Proline-Classic-Catalog-2025\.pdf#page=153$/);
assert.match(describeRef('C:proline:U 30-38-30').label, /Order no\. U 30-38-30/);
assert.equal(describeRef('B:nope:1'), null);
// 2027-season documents are loaded; they have no public link, so the citation is a label with a page
const fresh = describeRef('B:new27:3');
assert.match(fresh.label, /New products 2027 .*page 3/); assert.equal(fresh.url, null); assert.equal(fresh.year, 2027);
assert.ok(sum.sources.some((x) => x.key === 'fo27' && x.year === 2027) && !sum.sources.some((x) => ['fo25', 'ld25', 'hc26'].includes(x.key)), 'one edition per document');
assert.ok(searchBook('multifunction tall unit 155 hinges').some((h) => h.ref.startsWith('B:new27:')), 'new 2027 items are findable');
assert.equal(describeRef('C:proline:FAKE 99-99'), null);
assert.equal(describeRef('A:123'), null, 'a confirmed-answer ref needs the row it came from');
assert.equal(describeRef('garbage'), null);

// the spec book is the primary source: searched first, listed first, and it wins a conflict
assert.match(SYSTEM_PROMPT, /spec book is the primary source: search it first/);
assert.match(SYSTEM_PROMPT, /If a confirmed answer contradicts the spec book, give the book's answer/);
const mixed = new Map([['A:1', { ref: 'A:1', kind: 'confirmed', label: 'Pronorm export team' }], ['B:pc25:153', book], ['Z:y-line:Tall units', describeRef('Z:y-line:Tall units')]]);
assert.deepEqual(finalize({ answer: 'Yes.', refs: ['A:1', 'Z:y-line:Tall units', 'B:pc25:153'], grounded: true, needs_expert: false }, mixed).citations.map((c) => c.kind), ['book', 'sizes', 'confirmed']);

// finalize: sources the model names but no tool returned are dropped; a "fact" with no source is not confirmed
const seen = new Map([['B:pc25:153', book]]);
let f = finalize({ answer: 'Yes.', refs: ['B:pc25:153', 'B:pc25:999999', 'C:proline:INVENTED'], grounded: true, needs_expert: false }, seen);
assert.equal(f.citations.length, 1);
assert.equal(f.grounded, true);
f = finalize({ answer: 'Yes, definitely.', refs: ['B:made:up'], grounded: true, needs_expert: false }, seen);
assert.deepEqual([f.grounded, f.needs_expert, f.citations.length], [false, true, 0]);
f = finalize({ answer: '', refs: [], grounded: true, needs_expert: false }, seen);
assert.equal(f.needs_expert, true);

// the loop, with a scripted model: search -> size table -> final answer
const answersDb = [{ id: 'aaaaaaaa-0000-0000-0000-000000000001', question: 'Can a 30 in pantry be single door in Y-line?', answer: '75 cm from the dressing program, push-to-open or handle only.', product_lines: ['y-line'], source_label: 'Pronorm export team', confirmed_on: '2026-11-20', status: 'approved' }];
const script = [
  (m) => ({ content: [{ type: 'tool_use', id: 't1', name: 'search_confirmed_answers', input: { query: 'tall unit 36 inch y-line' } },
                      { type: 'tool_use', id: 't2', name: 'standard_sizes', input: { line: 'y-line', category: 'Tall units' } }], usage: { input_tokens: 900, output_tokens: 60 } }),
  (m) => {
    const results = m.messages[m.messages.length - 1].content;
    assert.equal(results.length, 2);
    assert.ok(results.every((r) => r.type === 'tool_result'));
    assert.match(results[1].content, /"widths_cm":\[30,45,55,60,75,90,120\]/);
    return { content: [{ type: 'tool_use', id: 't3', name: 'final_answer', input: {
      answer: 'No. 36 in is 914 mm, and the nearest standard Y-line tall widths are 900 mm (35.43 in) and 1200 mm.\n- Use a 900 mm tall.',
      refs: ['Z:y-line:Tall units', 'A:aaaaaaaa-0000-0000-0000-000000000001', 'B:fake:1'], grounded: true, needs_expert: false } }], usage: { input_tokens: 1500, output_tokens: 120 } };
  },
];
let step = 0;
const calls = [];
const result = await runExpert({
  question: 'Can I get a 36 inch tall in Y-line?', context: { line: 'y-line', role: 'dealer' },
  history: [{ question: 'What lines are handleless?', answer: 'Y-line and X-line.' }],
  callModel: async (body) => { calls.push(structuredClone(body)); return script[step++](body); },
  searchAnswers: async () => answersDb,
});
assert.equal(calls.length, 2);
assert.equal(calls[0].messages.length, 3, 'history is sent as earlier turns');
assert.match(calls[0].messages[2].content, /<context>\nProduct line the dealer selected: y-line/);
assert.equal(calls[0].tool_choice.type, 'auto');
assert.equal(result.grounded, true);
assert.deepEqual(result.citations.map((c) => c.kind), ['sizes', 'confirmed']);
assert.equal(result.citations[1].answer_id, answersDb[0].id);
assert.deepEqual(result.usage, { input_tokens: 2400, output_tokens: 180, model_calls: 2, tool_calls: 2 });

// a model that never finishes is cut off, forced to finish on the last allowed call, and never loops forever
let n = 0;
const stubborn = await runExpert({
  question: 'Loop?', callModel: async (body) => {
    n += 1;
    if (body.tool_choice.type === 'tool') return { content: [{ type: 'tool_use', id: `f${n}`, name: 'final_answer', input: { answer: 'I could not find this.', refs: [], grounded: false, needs_expert: true, missing: 'Whether it exists.' } }] };
    return { content: [{ type: 'tool_use', id: `s${n}`, name: 'search_book', input: { query: 'plinth' } }] };
  }, searchAnswers: async () => [],
});
assert.equal(n, 7);
assert.deepEqual([stubborn.grounded, stubborn.needs_expert, stubborn.missing], [false, true, 'Whether it exists.']);

// prose instead of a structured finish gets one nudge
let p = 0;
const prose = await runExpert({ question: 'Hi', callModel: async (body) => (p++ === 0
  ? { content: [{ type: 'text', text: 'It is outside what I can help with.' }] }
  : { content: [{ type: 'tool_use', id: 'x', name: 'final_answer', input: { answer: 'That is outside what I can help with.', refs: [], grounded: false, needs_expert: false } }] }),
  searchAnswers: async () => [] });
assert.equal(prose.answer, 'That is outside what I can help with.');
assert.equal(prose.needs_expert, false);

// a failing tool is reported to the model, not thrown
const broken = await runExpert({ question: 'x?', searchAnswers: async () => { throw new Error('db down'); }, callModel: async (body) => {
  const last = body.messages[body.messages.length - 1];
  if (Array.isArray(last.content)) { assert.match(last.content[0].content, /Tool failed: db down/); return { content: [{ type: 'tool_use', id: 'z', name: 'final_answer', input: { answer: 'Not found.', refs: [], grounded: false, needs_expert: true } }] }; }
  return { content: [{ type: 'tool_use', id: 'y', name: 'search_confirmed_answers', input: { query: 'x' } }] };
} });
assert.equal(broken.needs_expert, true);

// API caller: retries an overload, gives up on a bad request, sends the right headers
let tries = 0;
const flaky = anthropicCaller('k', { fetchImpl: async (url, init) => {
  tries += 1;
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(init.headers['x-api-key'], 'k');
  assert.equal(init.headers['anthropic-version'], '2023-06-01');
  return tries === 1 ? { ok: false, status: 529, text: async () => 'overloaded' } : { ok: true, json: async () => ({ content: [] }) };
} });
assert.deepEqual(await flaky({ model: 'm' }), { content: [] });
assert.equal(tries, 2);
let bad = 0;
await assert.rejects(anthropicCaller('k', { fetchImpl: async () => { bad += 1; return { ok: false, status: 400, text: async () => 'bad request' }; } })({}), /Anthropic API 400/);
assert.equal(bad, 1, 'a bad request is not retried');

// prompt and tool definitions are well-formed
assert.ok(SYSTEM_PROMPT.includes('Never state a price'));
assert.equal(TOOLS.length, 6);
assert.ok(TOOLS.every((t) => t.name && t.description && t.input_schema?.type === 'object'));
assert.equal(contextBlock({}), '');
assert.match(contextBlock({ room: { name: 'Kitchen', spec: { product_line: 'Y-line', handle: 'Handleless' } }, role: 'designer' }), /product line: Y-line[\s\S]*a dealer's designer/);

console.log(`Kitchen Expert checks passed. Knowledge: ${sum.counts.passages} passages, ${sum.counts.catalog_items} items, loaded in ${loadMs} ms.`);
