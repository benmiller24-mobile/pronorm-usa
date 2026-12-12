// Design Desk email: who hears about a step, and sending it.
//
// Three kinds of people can get mail about a job:
//   the dealer's own people on the job (the dealer account and whoever sent the request),
//   Pronorm USA (the addresses in Design Desk settings, "alert emails"; none until someone enters them),
//   Kitchen Finder (only through dd-send-brief, and only to the address entered in settings).
// Nothing here ever writes to Kitchen Finder, and a dealer's price is never put in mail that others receive.
import { kfUpdateEmail } from '../../src/lib/design-desk-core.js';

export const emails = (s) => String(s || '').split(/[,;\s]+/).map((e) => e.trim()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
const uniq = (list) => [...new Set(list.map((e) => e.toLowerCase()))];

/** Send a plain-text email through Resend. Returns { sent, note }. Never throws. */
export async function sendMail({ to, cc = [], replyTo, subject, text }) {
  const key = process.env.RESEND_API_KEY;
  const toList = uniq(to || []);
  const ccList = uniq(cc || []).filter((e) => !toList.includes(e));
  if (!toList.length) return { sent: false, note: 'Nobody to send to.' };
  if (!key) return { sent: false, note: 'Email sending is not configured on the server.' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'Pronorm USA Design Desk <notifications@pronormusa.com>', to: toList, cc: ccList.length ? ccList : undefined,
        reply_to: replyTo || undefined, subject: String(subject).slice(0, 180), text,
      }),
    });
    return res.ok ? { sent: true, note: '' } : { sent: false, note: `The email service refused the message (${res.status}).` };
  } catch {
    return { sent: false, note: 'The email service could not be reached.' };
  }
}

/** The addresses on a job: { dealer: [...], pronorm: [...] }. */
export async function jobPeople(admin, job, revision = null) {
  const ids = [job.dealer_id, revision?.requested_by].filter(Boolean);
  const [{ data: rows }, { data: settings }] = await Promise.all([
    ids.length ? admin.from('dealers').select('id, email, company_name, contact_name').in('id', ids) : Promise.resolve({ data: [] }),
    admin.from('dd_settings').select('*').limit(1).maybeSingle(),
  ]);
  const dealerRow = (rows || []).find((r) => r.id === job.dealer_id) || null;
  return {
    dealer: uniq((rows || []).flatMap((r) => emails(r.email))),
    pronorm: uniq(emails(settings?.alert_emails)),
    dealerName: dealerRow?.company_name || '',
    settings: settings || null,
  };
}

export function siteOrigin(event) {
  try { if (event?.rawUrl) return new URL(event.rawUrl).origin; } catch { /* fall through */ }
  return process.env.URL || 'https://pronormusa.com';
}

export const jobLink = (origin, jobId, roomId) => `${origin}/dealer-portal/desk/?job=${jobId}${roomId ? `&room=${roomId}` : ''}`;

/**
 * Tell the dealer's people and Pronorm USA what Kitchen Finder just did. Mail goes to the dealer with Pronorm USA
 * in copy; with no dealer address it goes to Pronorm USA alone. Never throws: a notice that fails must not undo
 * what Kitchen Finder saved.
 */
export async function notifyKitchenFinderActed(admin, event, { kind, jobId, room = null, revision = null, item = null, message = '', who }) {
  try {
    const { data: job } = await admin.from('dd_jobs').select('id, dealer_id, name').eq('id', jobId).single();
    const people = await jobPeople(admin, job, revision);
    let items = []; let previous = null;
    if (kind === 'delivered' && revision) {
      const [{ data: its }, { data: prev }] = await Promise.all([
        admin.from('dd_change_items').select('seq, elevation, position_no, instruction, kf_status, kf_reply').eq('revision_id', revision.id).order('seq'),
        admin.from('dd_revisions').select('rev_no, list_total, list_currency, catalogue_year').eq('room_id', revision.room_id).lt('rev_no', revision.rev_no)
          .not('delivered_at', 'is', null).order('rev_no', { ascending: false }).limit(1),
      ]);
      items = its || []; previous = prev?.[0] || null;
    }
    const mail = kfUpdateEmail({ kind, job, room, revision, items, previous, item, message, who, settings: people.settings, link: jobLink(siteOrigin(event), job.id, room?.id) });
    const to = people.dealer.length ? people.dealer : people.pronorm;
    const cc = people.dealer.length ? people.pronorm : [];
    return await sendMail({ to, cc, subject: mail.subject, text: mail.text });
  } catch (err) {
    console.error('dd notify error', err);
    return { sent: false, note: 'The notice could not be prepared.' };
  }
}
