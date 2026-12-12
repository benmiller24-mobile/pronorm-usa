// Design Desk: send a draft revision to Kitchen Finder.
// The server re-runs the pre-flight check, freezes the spec sheet on the
// revision, mints a secure link for Kitchen Finder and emails the structured
// brief. If no Kitchen Finder address is configured (dd_settings.kf_email) or
// Resend is not set up, nothing is emailed and the brief plus link come back
// to the caller to pass on by hand.
import { createClient } from '@supabase/supabase-js';
import { createHash, randomBytes } from 'node:crypto';
import { preflight, buildBrief, revisionCost, revLabel } from '../../src/lib/design-desk-core.js';

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const emails = (s) => String(s || '').split(/[,;\s]+/).map((e) => e.trim()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));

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
  const revisionId = String(body.revision_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(revisionId)) return json(400, { error: 'Missing revision.' });

  const { data: caller } = await admin.from('dealers').select('*').eq('user_id', userData.user.id).maybeSingle();
  if (!caller) return json(403, { error: 'No dealer profile for this login.' });

  const { data: revision } = await admin.from('dd_revisions').select('*').eq('id', revisionId).maybeSingle();
  if (!revision) return json(404, { error: 'Revision not found.' });
  const { data: room } = await admin.from('dd_rooms').select('*').eq('id', revision.room_id).single();
  const { data: job } = await admin.from('dd_jobs').select('*').eq('id', room.job_id).single();

  const scope = caller.parent_dealer_id || caller.id;
  if (caller.role !== 'admin' && job.dealer_id !== scope) return json(403, { error: 'This job belongs to another dealer.' });
  if (revision.status !== 'draft') return json(409, { error: 'This revision has already been sent.' });

  const [{ data: items }, { data: files }, { data: settings }, { data: dealer }, { data: priorRevs }] = await Promise.all([
    admin.from('dd_change_items').select('*').eq('revision_id', revision.id).order('seq'),
    admin.from('dd_files').select('*').eq('job_id', job.id),
    admin.from('dd_settings').select('*').limit(1).single(),
    admin.from('dealers').select('company_name, contact_name, email').eq('id', job.dealer_id).single(),
    admin.from('dd_revisions').select('rev_no, status, spec_snapshot').eq('room_id', room.id).neq('status', 'draft').order('rev_no', { ascending: false }).limit(1),
  ]);
  const lastSentSpec = priorRevs?.[0]?.spec_snapshot || null;

  const kind = revision.kind === 'initial' ? 'initial' : (revision.layout_changed ? 'new_package' : 'revision');
  const effective = { ...revision, kind };
  const findings = preflight({ job, room, revision: effective, items: items || [], files: files || [], settings, lastSentSpec });
  const errors = findings.filter((f) => f.level === 'error');
  if (errors.length) return json(422, { error: 'Pre-flight check failed.', findings });

  // Secure link for Kitchen Finder. Only the hash is stored.
  const token = randomBytes(32).toString('base64url');
  const { error: linkErr } = await admin.from('dd_kf_links').insert({
    job_id: job.id, token_hash: createHash('sha256').update(token).digest('hex'), created_by: caller.id,
  });
  if (linkErr) return json(500, { error: 'Could not create the Kitchen Finder link.' });
  let origin = process.env.URL || 'https://pronormusa.com';
  try { if (event.rawUrl) origin = new URL(event.rawUrl).origin; } catch { /* keep the site URL */ }
  const link = `${origin}/design-desk/kf/?t=${token}&room=${room.id}`;

  const cost = revisionCost(room, effective, settings);
  const requesterName = caller.contact_name || '';
  const brief = buildBrief({ job, dealerName: dealer?.company_name || '', requesterName, room, revision: effective, items: items || [], files: files || [], lastSentSpec, link });
  const briefForThread = buildBrief({ job, dealerName: dealer?.company_name || '', requesterName, room, revision: effective, items: items || [], files: files || [], lastSentSpec, link: null });

  const { error: updErr } = await admin.from('dd_revisions').update({
    status: 'sent', sent_at: new Date().toISOString(), kind, billable: cost.billable,
    spec_snapshot: room.spec, spec_version: room.spec_version, preflight: findings,
    requested_by: caller.id, requested_by_name: requesterName,
  }).eq('id', revision.id).eq('status', 'draft');
  if (updErr) return json(500, { error: 'Could not mark the revision as sent.' });

  await admin.from('dd_messages').insert({
    job_id: job.id, room_id: room.id, author_role: 'system', author_name: 'Design Desk', via: 'portal',
    body: `Sent to Kitchen Finder by ${requesterName || 'the dealer'}:\n\n${briefForThread}`,
  });

  // Email, only when an address has been configured on purpose.
  let emailed = false; let emailNote = '';
  const to = emails(settings?.kf_email);
  const resendKey = process.env.RESEND_API_KEY;
  if (!to.length) emailNote = 'No Kitchen Finder address is set in Design Desk settings, so nothing was emailed.';
  else if (!resendKey) emailNote = 'Email sending is not configured on the server, so nothing was emailed.';
  else {
    const cc = [...new Set([...emails(settings?.kf_cc), ...emails(dealer?.email), ...emails(caller.email)])].filter((e) => !to.includes(e));
    const subject = `EKD Design Desk - ${revLabel(room, revision.rev_no)} - ${room.unit_label ? room.unit_label + ' ' : ''}${room.name} - ${job.name} - European Kitchen Distributors (USA)`;
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: 'Pronorm USA Design Desk <notifications@pronormusa.com>', to, cc,
          reply_to: emails(caller.email)[0] || undefined, subject, text: brief,
          html: `<pre style="font:14px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;color:#1a1a1a">${esc(brief)}</pre>`,
        }),
      });
      emailed = res.ok;
      if (!res.ok) emailNote = 'The email provider refused the message. Pass the brief on by hand.';
    } catch { emailNote = 'The email could not be sent. Pass the brief on by hand.'; }
  }

  return json(200, { ok: true, emailed, emailNote, brief, link, findings, cost });
};
