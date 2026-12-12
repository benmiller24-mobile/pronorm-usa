// Design Desk: tell the other side about a step between the dealer and Pronorm USA.
//   quote_requested  dealer asked for a locked quote        -> Pronorm USA
//   quote_locked     Pronorm USA locked the dealer's price  -> the dealer
//   ordered          dealer orders at the locked price      -> Pronorm USA, dealer in copy
//   lost             dealer is not going ahead              -> Pronorm USA
// The caller has already saved the step in the database (row-level security decides who may). This function
// only reads the job as it now stands and sends the notice, so it cannot be used to claim a step that did not
// happen. Pronorm USA's addresses are the "alert emails" in Design Desk settings; none are set until someone
// enters them, and then the notice is simply not sent.
import { createClient } from '@supabase/supabase-js';
import { deskStepEmail } from '../../src/lib/design-desk-core.js';
import { sendMail, jobPeople, jobLink, siteOrigin, emails } from '../lib/dd-mail.mjs';

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });
const NEEDS = { quote_requested: 'quote_requested', quote_locked: 'quote_locked', ordered: 'ordered', lost: 'lost' };

export const handler = async function (event) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const url = process.env.PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return json(500, { error: 'Server is missing its Supabase credentials.' });
  const auth = event.headers.authorization || event.headers.Authorization || '';
  if (!auth.startsWith('Bearer ')) return json(401, { error: 'Sign in again.' });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: userData, error: userErr } = await admin.auth.getUser(auth.slice(7));
  if (userErr || !userData?.user) return json(401, { error: 'Sign in again.' });

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid request.' }); }
  const kind = String(body.kind || '');
  const jobId = String(body.job_id || '');
  if (!NEEDS[kind] || !/^[0-9a-f-]{36}$/i.test(jobId)) return json(400, { error: 'Unknown notice.' });

  const { data: caller } = await admin.from('dealers').select('*').eq('user_id', userData.user.id).maybeSingle();
  if (!caller) return json(403, { error: 'No dealer profile for this login.' });
  const { data: job } = await admin.from('dd_jobs').select('*').eq('id', jobId).maybeSingle();
  if (!job) return json(404, { error: 'Job not found.' });
  const isAdmin = caller.role === 'admin';
  const scope = caller.parent_dealer_id || caller.id;
  if (!isAdmin && job.dealer_id !== scope) return json(403, { error: 'This job belongs to another dealer.' });
  if (kind === 'quote_locked' && !isAdmin) return json(403, { error: 'Only Pronorm USA locks a quote.' });
  // the notice must describe the job as it stands
  if (job.status !== NEEDS[kind]) return json(409, { error: 'The job is not at that step.' });

  const [{ data: quotes }, { data: rooms }, people] = await Promise.all([
    admin.from('dd_quotes').select('*').eq('job_id', job.id).order('locked_at', { ascending: false }).limit(1),
    admin.from('dd_rooms').select('name, unit_label, status').eq('job_id', job.id).order('sort'),
    jobPeople(admin, job),
  ]);
  const quote = quotes?.[0] || null;
  if ((kind === 'quote_locked' || kind === 'ordered') && !quote) return json(409, { error: 'There is no locked quote on this job.' });

  const mail = deskStepEmail({ kind, job, dealerName: people.dealerName, byName: isAdmin ? '' : caller.contact_name || '', quote, rooms: rooms || [], link: jobLink(siteOrigin(event), job.id) });
  const callerMail = emails(caller.email);
  let to; let cc = [];
  if (mail.to === 'dealer') to = people.dealer;
  else { to = people.pronorm; if (kind === 'ordered') cc = [...people.dealer, ...callerMail]; }
  if (!to.length) return json(200, { ok: true, sent: false, note: mail.to === 'dealer' ? 'The dealer has no email address on file.' : 'No Pronorm USA alert address is set in Design Desk settings, so no email was sent.' });
  const out = await sendMail({ to, cc, replyTo: mail.to === 'pronorm' ? callerMail[0] : undefined, subject: mail.subject, text: mail.text });
  return json(200, { ok: true, ...out });
};
