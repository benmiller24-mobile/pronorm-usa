// Netlify event-triggered function: runs automatically on every verified Netlify Forms
// submission for this site (the file name `submission-created` is what wires it up).
// Spam rejected by the honeypot or Akismet never reaches it.
//
// It emails the submission to the Pronorm USA team through Resend, the same mail
// service the dealer-portal notifications use, so a consultation request, dealer
// inquiry or dealer application is seen the moment it arrives.
//
// Environment variables (Netlify → Site configuration → Environment variables):
//   RESEND_API_KEY   required; already used by the portal notifications
//   LEAD_ALERT_TO    required; comma-separated recipients for the alert
//
// Without either variable the submission is still stored in Netlify Forms; only the
// alert email is skipped, and the function log says why.

const FROM = 'Pronorm USA <notifications@pronormusa.com>';

const FORM_LABELS = {
  consultation: 'Consultation request',
  'dealer-inquiry': 'Find-a-dealer request',
  'dealer-locator': 'Dealer directory request',
  'dealer-application': 'Dealer application',
  contact: 'Contact form',
  newsletter: 'Newsletter signup',
  'magazine-subscribe': 'Magazine signup',
};

const HIDDEN_FIELDS = new Set(['bot-field', 'form-name', 'ip', 'user_agent', 'referrer']);

const esc = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const prettyKey = (key) => key.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const asText = (value) => (Array.isArray(value) ? value.join(', ') : String(value ?? '')).trim();

export function buildAlert(payload) {
  const formName = payload?.form_name || payload?.data?.['form-name'] || 'unknown form';
  const label = FORM_LABELS[formName] || `Form: ${formName}`;
  const data = payload?.data || {};
  const rows = Object.entries(data)
    .filter(([key, value]) => !HIDDEN_FIELDS.has(key) && asText(value) !== '')
    .map(([key, value]) => [prettyKey(key), asText(value)]);

  const fullName = [
    asText(data['first-name'] || data.firstName || data.first_name),
    asText(data['last-name'] || data.lastName || data.last_name),
  ]
    .filter(Boolean)
    .join(' ');
  const who = asText(data.name) || fullName || asText(data.company) || asText(data.email) || 'website visitor';

  const subject = `${label}: ${who}`.slice(0, 180);
  const text = [`${label} from pronormusa.com`, '', ...rows.map(([k, v]) => `${k}: ${v}`)].join('\n');
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f7f4f0;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;">
<h2 style="margin:0 0 4px;font-size:18px;">${esc(label)}</h2>
<p style="margin:0 0 16px;color:#666;font-size:13px;">Submitted on pronormusa.com</p>
<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#fff;width:100%;max-width:640px;">
${rows
  .map(
    ([k, v]) =>
      `<tr><td style="padding:8px 12px;border-bottom:1px solid #eee;font-weight:bold;vertical-align:top;width:34%;">${esc(k)}</td><td style="padding:8px 12px;border-bottom:1px solid #eee;white-space:pre-wrap;">${esc(v)}</td></tr>`,
  )
  .join('\n')}
</table></body></html>`;
  const email = asText(data.email);
  const replyTo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined;
  return { subject, text, html, replyTo, formName };
}

export const handler = async (event) => {
  let payload;
  try {
    payload = JSON.parse(event.body || '{}').payload;
  } catch {
    console.error('submission-created: body was not JSON');
    return { statusCode: 200, body: 'ignored' };
  }
  if (!payload) return { statusCode: 200, body: 'ignored' };

  const { subject, text, html, replyTo, formName } = buildAlert(payload);
  const apiKey = process.env.RESEND_API_KEY;
  const to = (process.env.LEAD_ALERT_TO || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!apiKey || to.length === 0) {
    console.error(
      `submission-created: ${!apiKey ? 'RESEND_API_KEY' : 'LEAD_ALERT_TO'} is not set; ${formName} submission was stored but not emailed`,
    );
    return { statusCode: 200, body: 'alert skipped' };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to, subject, text, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
    });
    if (!res.ok) {
      console.error(`submission-created: Resend returned ${res.status} for ${formName}`);
    } else {
      console.log(`submission-created: alert sent for ${formName}`);
    }
  } catch (err) {
    console.error(`submission-created: mail request failed for ${formName}: ${err?.message || err}`);
  }
  // Always 200: the submission is already stored in Netlify Forms.
  return { statusCode: 200, body: 'ok' };
};
