// Pronorm European Kitchen Expert: everything that happens after an answer.
//
//   POST { action: 'feedback', id, value: 1 | -1 | 0, note? }            the person who asked
//   POST { action: 'escalate', id, note? }                               the asker, their dealership, or an admin
//   POST { action: 'expert_answer', id, answer, save?, question?, product_lines?, source_label?, confirmed_on?, notify? }   admin
//   POST { action: 'dismiss', id }                                       admin
//
// "escalate" passes a question to Pronorm. It is emailed only if an admin has entered an
// expert address in the Expert settings; otherwise it waits in the admin's review queue.
// "expert_answer" records the reply and, by default, saves it as a confirmed answer so the
// Expert can answer the same question itself next time.
import { handler, json, serviceClient, getCaller, getSettings, sendEmail, isUuid, clip } from '../lib/kx-http.mjs';
import { PRODUCT_LINES } from '../lib/kx-engine.mjs';

export default handler(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const supabase = serviceClient();
  const caller = await getCaller(req, supabase);
  const body = await req.json().catch(() => ({}));
  if (!isUuid(body.id)) return json({ error: 'Missing question.' }, 400);
  const { data: q } = await supabase.from('kx_questions').select('*').eq('id', body.id).maybeSingle();
  if (!q) return json({ error: 'That question no longer exists.' }, 404);
  const isAsker = q.asked_by === caller.user.id;
  const sameDealer = Boolean(q.dealer_id) && q.dealer_id === caller.scopeDealerId;
  if (!caller.isAdmin && !isAsker && !sameDealer) return json({ error: 'That question belongs to another dealership.' }, 403);

  switch (body.action) {
    case 'feedback': return feedback(supabase, q, body, isAsker);
    case 'escalate': return escalate(supabase, q, body, req);
    case 'expert_answer': return caller.isAdmin ? expertAnswer(supabase, q, body, caller, req) : json({ error: 'Only Pronorm USA can record an answer.' }, 403);
    case 'dismiss': return caller.isAdmin ? dismiss(supabase, q) : json({ error: 'Only Pronorm USA can do that.' }, 403);
    default: return json({ error: 'Unknown action.' }, 400);
  }
});

async function feedback(supabase, q, body, isAsker) {
  if (!isAsker) return json({ error: 'Only the person who asked can rate the answer.' }, 403);
  if (q.status !== 'answered') return json({ error: 'There is no answer to rate yet.' }, 409);
  const value = body.value === 1 ? 1 : body.value === -1 ? -1 : null;
  const note = value === -1 ? clip(String(body.note || '').trim(), 1000) || null : null;
  const { error } = await supabase.from('kx_questions').update({ feedback: value, feedback_note: note }).eq('id', q.id);
  if (error) throw new Error('feedback not saved');
  return json({ ok: true, feedback: value });
}

async function escalate(supabase, q, body, req) {
  if (q.status === 'working') return json({ error: 'Wait for the answer first.' }, 409);
  if (q.escalation === 'requested') return json({ ok: true, already: true, emailed: q.escalation_emailed });
  if (q.escalation === 'answered') return json({ error: 'Pronorm has already answered this one.' }, 409);
  const note = clip(String(body.note || '').trim(), 1500) || null;
  const settings = await getSettings(supabase);
  let emailed = false;
  let emailNote = '';
  if (settings.expert_email) {
    const line = q.context?.line || q.context?.room?.spec?.product_line || 'not stated';
    const text = [
      'A Pronorm USA dealer has a technical question that the sales manuals did not settle.',
      '', 'QUESTION', q.question,
      '', `Product line: ${line}`, `Asked by: ${q.asker_company || 'a Pronorm USA dealer'}`,
      '', 'WHAT OUR PORTAL ASSISTANT FOUND (NOT CONFIRMED)', q.answer || 'Nothing.',
      ...(q.missing ? ['', 'WHAT WE NEED CONFIRMED', q.missing] : []),
      ...(note ? ['', 'DEALER\'S NOTE', note] : []),
      '', 'Please reply to this email. Your answer is saved in our portal, so the same question will not come back to you.',
      '', 'Pronorm USA', new URL(req.url).origin,
    ].join('\n');
    const sent = await sendEmail({ to: settings.expert_email, replyTo: settings.reply_to_email, subject: `Pronorm USA dealer question: ${clip(q.question.replace(/\s+/g, ' '), 90)}`, text });
    emailed = sent.sent;
    emailNote = sent.note;
  }
  const { error } = await supabase.from('kx_questions').update({
    escalation: 'requested', escalated_at: new Date().toISOString(), escalation_note: note, escalation_emailed: emailed,
  }).eq('id', q.id);
  if (error) throw new Error('escalation not saved');
  return json({ ok: true, emailed, note: emailNote });
}

async function expertAnswer(supabase, q, body, caller, req) {
  const answer = String(body.answer || '').trim();
  if (answer.length < 5) return json({ error: 'Write the answer first.' }, 400);
  if (answer.length > 4000) return json({ error: 'Keep the answer under 4,000 characters.' }, 400);
  const settings = await getSettings(supabase);
  const save = body.save !== false;
  let answerId = q.expert_answer_id || null;
  if (save) {
    const question = clip(String(body.question || q.question).replace(/\s+/g, ' ').trim(), 500);
    if (question.length < 5) return json({ error: 'The saved question is too short.' }, 400);
    const lines = Array.isArray(body.product_lines) ? [...new Set(body.product_lines.map((l) => String(l).toLowerCase()).filter((l) => PRODUCT_LINES.includes(l)))] : [];
    const confirmedOn = /^\d{4}-\d{2}-\d{2}$/.test(String(body.confirmed_on || '')) ? body.confirmed_on : new Date().toISOString().slice(0, 10);
    const row = {
      question, answer, product_lines: lines, source_label: clip(String(body.source_label || settings.expert_label).trim(), 80) || settings.expert_label,
      confirmed_on: confirmedOn, origin: 'escalation', status: 'approved', origin_question_id: q.id, approved_by: caller.user.id, created_by: caller.user.id,
    };
    const res = answerId
      ? await supabase.from('kx_answers').update(row).eq('id', answerId).select('id')
      : await supabase.from('kx_answers').insert(row).select('id');
    if (res.error || !res.data?.[0]) return json({ error: 'The confirmed answer could not be saved.' }, 500);
    answerId = res.data[0].id;
  }
  const { error } = await supabase.from('kx_questions').update({
    expert_answer: answer, expert_answered_at: new Date().toISOString(), expert_answer_id: answerId, escalation: 'answered',
  }).eq('id', q.id);
  if (error) throw new Error('answer not saved');

  let emailed = false;
  let emailNote = '';
  if (body.notify === true && q.asked_by !== caller.user.id) {
    const { data } = await supabase.auth.admin.getUserById(q.asked_by);
    const to = data?.user?.email;
    if (to) {
      const origin = new URL(req.url).origin;
      const text = [
        `${q.asker_name ? `Hi ${q.asker_name.split(' ')[0]},` : 'Hello,'}`, '',
        'Pronorm has answered the question you passed on from the Kitchen Expert.',
        '', 'YOUR QUESTION', q.question,
        '', 'ANSWER', answer,
        '', `See it in the portal: ${origin}/dealer-portal/expert?q=${q.id}`,
        '', 'Pronorm USA',
      ].join('\n');
      const sent = await sendEmail({ to, replyTo: settings.reply_to_email || caller.user.email, subject: `Pronorm answered: ${clip(q.question.replace(/\s+/g, ' '), 90)}`, text });
      emailed = sent.sent;
      emailNote = sent.note;
    } else {
      emailNote = 'No email address on file for the person who asked.';
    }
  }
  return json({ ok: true, answer_id: answerId, saved: save, emailed, note: emailNote });
}

async function dismiss(supabase, q) {
  const { error } = await supabase.from('kx_questions').update({ escalation: 'dismissed' }).eq('id', q.id);
  if (error) throw new Error('not saved');
  return json({ ok: true });
}
