// Shared plumbing for the Kitchen Expert functions: responses, the signed-in caller, email.
import { createClient } from '@supabase/supabase-js';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export const isUuid = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const clip = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n)}…` : String(s ?? ''));

export function serviceClient() {
  const url = process.env.PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw Object.assign(new Error('The server is missing its database settings.'), { status: 500 });
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Who is calling: the signed-in user, their portal profile, and the dealership their work belongs to. */
export async function getCaller(req, supabase) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) throw Object.assign(new Error('Please sign in.'), { status: 401 });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) throw Object.assign(new Error('Your session has expired. Please sign in again.'), { status: 401 });
  const { data: dealer } = await supabase.from('dealers')
    .select('id, user_id, company_name, contact_name, email, role, parent_dealer_id').eq('user_id', data.user.id).maybeSingle();
  if (!dealer) throw Object.assign(new Error('This account has no portal profile.'), { status: 403 });
  const isAdmin = dealer.role === 'admin';
  return { user: data.user, dealer, isAdmin, scopeDealerId: dealer.role === 'designer' && dealer.parent_dealer_id ? dealer.parent_dealer_id : dealer.id };
}

export async function getSettings(supabase) {
  const { data, error } = await supabase.from('kx_settings').select('*').eq('id', true).maybeSingle();
  if (error || !data) throw Object.assign(new Error('The Expert has not been set up in the database yet.'), { status: 500 });
  return data;
}

/** Send a plain-text email through Resend. Returns { sent, note }. Never throws. */
export async function sendEmail({ to, replyTo, subject, text }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { sent: false, note: 'Email sending is not configured on the server.' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Pronorm USA <notifications@pronormusa.com>', to: [to], reply_to: replyTo || undefined, subject: clip(subject, 180), text }),
    });
    if (!res.ok) return { sent: false, note: `The email service refused the message (${res.status}).` };
    return { sent: true, note: '' };
  } catch (e) {
    return { sent: false, note: 'The email service could not be reached.' };
  }
}

/** Wrap a handler so thrown errors become clean JSON responses. */
export const handler = (fn) => async (req, context) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  try {
    return await fn(req, context);
  } catch (e) {
    const status = Number.isInteger(e.status) ? e.status : 500;
    if (status >= 500) console.error('[kitchen-expert]', e);
    return json({ error: status >= 500 && !e.status ? 'Something went wrong on the server.' : e.message }, status);
  }
};
