// Pronorm European Kitchen Expert: ask a question.
//
//   GET  ?health=1                      knowledge counts (no sign-in; nothing sensitive)
//   POST { question, thread_id?, line?, room_id? }   sign-in required
//
// POST stores the question, answers it in the background, and returns its id at once.
// The page then reads the row from the database (row level security lets a user read
// only their own dealership's questions) until the answer is there.
import { randomUUID } from 'node:crypto';
import { runExpert, anthropicCaller, knowledgeSummary, MODELS, DEFAULT_MODEL, PRODUCT_LINES } from '../lib/kx-engine.mjs';
import { handler, json, serviceClient, getCaller, getSettings, isUuid, clip } from '../lib/kx-http.mjs';

const STALE_MS = 3 * 60 * 1000;

export default handler(async (req, context) => {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    if (url.searchParams.get('health') !== '1') return json({ error: 'Not found' }, 404);
    return json({ ok: true, connected: Boolean(process.env.ANTHROPIC_API_KEY), knowledge: knowledgeSummary() });
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabase = serviceClient();
  const caller = await getCaller(req, supabase);
  const body = await req.json().catch(() => ({}));
  const question = String(body.question || '').replace(/\s+\n/g, '\n').trim();
  if (question.length < 3) return json({ error: 'Type your question first.' }, 400);
  if (question.length > 1500) return json({ error: 'That question is too long. Keep it under 1,500 characters.' }, 400);
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: 'The Expert is not connected yet: the server has no ANTHROPIC_API_KEY.' }, 503);

  const settings = await getSettings(supabase);
  if (!caller.isAdmin && !settings.dealers_enabled) return json({ error: 'The Expert is switched off for the moment. Please message Pronorm USA instead.' }, 403);

  // Tidy up anything of this user's that was left half-done by an interrupted run.
  await supabase.from('kx_questions').update({ status: 'failed', error: 'This question was interrupted. Please ask it again.' })
    .eq('asked_by', caller.user.id).eq('status', 'working').lt('created_at', new Date(Date.now() - STALE_MS).toISOString());

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await supabase.from('kx_questions').select('id', { count: 'exact', head: true }).eq('asked_by', caller.user.id).gte('created_at', since);
  const limit = caller.isAdmin ? Math.max(settings.daily_limit, 200) : settings.daily_limit;
  if ((count || 0) >= limit) return json({ error: `You have reached today's limit of ${limit} questions. It resets over the next 24 hours.` }, 429);

  const id = randomUUID();
  let threadId = id;
  if (isUuid(body.thread_id)) {
    const { data: prior } = await supabase.from('kx_questions').select('id').eq('thread_id', body.thread_id).eq('asked_by', caller.user.id).limit(1);
    if (prior?.length) threadId = body.thread_id;
  }

  const ctx = { role: caller.dealer.role };
  const line = String(body.line || '').toLowerCase();
  if (PRODUCT_LINES.includes(line)) ctx.line = line;
  if (isUuid(body.room_id)) {
    const room = await loadRoom(supabase, body.room_id, caller);
    if (room) ctx.room = { id: room.id, name: room.name, job_id: room.job_id };
  }

  const model = MODELS.includes(settings.model) ? settings.model : DEFAULT_MODEL;
  const { error } = await supabase.from('kx_questions').insert({
    id, thread_id: threadId, asked_by: caller.user.id, dealer_id: caller.isAdmin ? null : caller.scopeDealerId,
    asker_name: clip(caller.dealer.contact_name, 120), asker_company: clip(caller.dealer.company_name, 160),
    question, context: ctx, model,
  });
  if (error) throw Object.assign(new Error('Your question could not be saved. Please try again.'), { status: 500 });

  const work = answerQuestion(supabase, id, caller).catch((e) => console.error('[kitchen-expert] answer failed', e));
  if (context && typeof context.waitUntil === 'function') context.waitUntil(work);
  else await work;
  return json({ id, thread_id: threadId }, 202);
});

/** The room a question was asked from, only if the caller may see that job. */
async function loadRoom(supabase, roomId, caller) {
  const { data: room } = await supabase.from('dd_rooms').select('id, name, spec, job_id').eq('id', roomId).maybeSingle();
  if (!room) return null;
  const { data: job } = await supabase.from('dd_jobs').select('id, dealer_id').eq('id', room.job_id).maybeSingle();
  if (!job) return null;
  if (!caller.isAdmin && job.dealer_id !== caller.scopeDealerId) return null;
  return room;
}

async function answerQuestion(supabase, id, caller) {
  // Claim the row so a retried request can never answer the same question twice.
  const { data: claimed } = await supabase.from('kx_questions').update({ started_at: new Date().toISOString() })
    .eq('id', id).eq('status', 'working').is('started_at', null).select('*');
  const row = claimed?.[0];
  if (!row) return;
  try {
    const { data: earlier } = await supabase.from('kx_questions').select('question, answer, expert_answer, created_at')
      .eq('thread_id', row.thread_id).eq('asked_by', row.asked_by).eq('status', 'answered').lt('created_at', row.created_at)
      .order('created_at', { ascending: false }).limit(4);
    const history = (earlier || []).reverse().map((h) => ({
      question: h.question,
      answer: h.expert_answer ? `${h.answer || ''}\n\nPronorm later confirmed: ${h.expert_answer}` : h.answer,
    }));
    const ctx = { ...row.context };
    if (ctx.room?.id) {
      const room = await loadRoom(supabase, ctx.room.id, caller);
      ctx.room = room ? { name: room.name, spec: room.spec || {} } : undefined;
    }
    const result = await runExpert({
      question: row.question, history, context: ctx, model: row.model || DEFAULT_MODEL,
      callModel: anthropicCaller(process.env.ANTHROPIC_API_KEY),
      searchAnswers: async (q) => {
        // Admins also see answers still waiting for approval, so they can test them before dealers do.
        const { data, error } = await supabase.rpc('kx_search_answers', { q, include_pending: caller.isAdmin, max_rows: 6 });
        if (error) throw new Error('confirmed answers are unavailable');
        return data || [];
      },
    });
    await supabase.from('kx_questions').update({
      status: 'answered', answer: result.answer, citations: result.citations, grounded: result.grounded,
      needs_expert: result.needs_expert, missing: result.missing || null, usage: result.usage, answered_at: new Date().toISOString(),
    }).eq('id', id);
  } catch (e) {
    console.error('[kitchen-expert]', e);
    const friendly = e.status === 401 || e.status === 403 ? 'The Expert\'s connection to its model was refused. Pronorm USA needs to check the API key.'
      : e.status === 404 ? 'The model chosen in the Expert settings is not available on this account.'
      : e.status === 429 || e.status === 529 ? 'The Expert is busy right now. Please ask again in a minute.'
      : 'The Expert could not finish this answer. Please ask again.';
    await supabase.from('kx_questions').update({ status: 'failed', error: friendly, usage: { detail: clip(e.message, 300) } }).eq('id', id);
  }
}
