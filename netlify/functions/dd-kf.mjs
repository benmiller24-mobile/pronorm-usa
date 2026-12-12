// Design Desk: Kitchen Finder's side, reached through a secure link (no login).
// The link token maps to exactly one job. Everything here is scoped to that
// job, and nothing about dealer pricing or locked quotes is ever returned.
import { createClient } from '@supabase/supabase-js';
import { createHash, randomUUID } from 'node:crypto';
import { notifyKitchenFinderActed } from '../lib/dd-mail.mjs';

const BUCKET = 'design-desk';
const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  body: JSON.stringify(body),
});
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));
const clip = (s, n) => String(s ?? '').replace(/\u0000/g, '').trim().slice(0, n);
const safeName = (s) => clip(s, 140).replace(/[^\w.\- ()#+]/g, '_') || 'file';
const KF_CATEGORIES = ['kf_package', 'kf_elevations', 'element_list', 'other'];

async function resolveLink(admin, token) {
  if (!token || token.length < 20 || token.length > 200) return null;
  const hash = createHash('sha256').update(token).digest('hex');
  const { data: link } = await admin.from('dd_kf_links').select('*').eq('token_hash', hash).maybeSingle();
  if (!link || link.revoked_at || new Date(link.expires_at).getTime() < Date.now()) return null;
  admin.from('dd_kf_links').update({ last_used_at: new Date().toISOString() }).eq('id', link.id).then(() => {}, () => {});
  return link;
}

async function loadJob(admin, jobId) {
  const { data: job } = await admin.from('dd_jobs').select('id, dealer_id, name, client_name, site_city, kf_reference, deadline_at, deadline_note, status').eq('id', jobId).single();
  const { data: dealer } = await admin.from('dealers').select('company_name').eq('id', job.dealer_id).single();
  const { data: rooms } = await admin.from('dd_rooms').select('id, name, unit_label, room_type, package_kind, kf_package_no, spec, spec_version, status, sort').eq('job_id', jobId).order('sort').order('created_at');
  const roomIds = (rooms || []).map((r) => r.id);
  const { data: revisions } = roomIds.length
    ? await admin.from('dd_revisions').select('id, room_id, rev_no, kind, status, summary, deliverables, spec_snapshot, spec_version, requested_by_name, sent_at, delivered_at, kf_notes, list_total, list_currency, catalogue_year').in('room_id', roomIds).neq('status', 'draft').order('rev_no', { ascending: false })
    : { data: [] };
  const revIds = (revisions || []).map((v) => v.id);
  const { data: items } = revIds.length
    ? await admin.from('dd_change_items').select('id, revision_id, seq, elevation, position_no, action, instruction, markup_file_id, kf_status, kf_reply, dealer_confirmed').in('revision_id', revIds).order('seq')
    : { data: [] };
  const { data: files } = await admin.from('dd_files').select('id, room_id, revision_id, file_name, file_size, category, uploaded_by_role, uploaded_by_name, uploaded_at').eq('job_id', jobId).order('uploaded_at');
  const { data: messages } = await admin.from('dd_messages').select('id, room_id, author_role, author_name, via, body, created_at').eq('job_id', jobId).order('created_at');
  const { dealer_id, ...jobOut } = job;
  return { job: { ...jobOut, dealer_name: dealer?.company_name || '' }, rooms: rooms || [], revisions: revisions || [], items: items || [], files: files || [], messages: messages || [] };
}

export const handler = async function (event) {
  const url = process.env.PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return json(500, { error: 'Server is missing its Supabase credentials.' });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  let body = {};
  if (event.httpMethod === 'POST') {
    try { body = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid request.' }); }
  } else if (event.httpMethod !== 'GET') return json(405, { error: 'Method not allowed' });

  const token = event.httpMethod === 'GET' ? event.queryStringParameters?.t : body.t;
  const link = await resolveLink(admin, String(token || ''));
  if (!link) return json(401, { error: 'This link has expired or been replaced. Ask the dealer or Pronorm USA for a new one.' });
  const jobId = link.job_id;

  if (event.httpMethod === 'GET') return json(200, await loadJob(admin, jobId));

  // Ownership checks: every id in a request must belong to the link's job.
  const roomInJob = async (roomId) => {
    if (!isUuid(roomId)) return null;
    const { data } = await admin.from('dd_rooms').select('*').eq('id', roomId).eq('job_id', jobId).maybeSingle();
    return data;
  };
  const revisionInJob = async (revId) => {
    if (!isUuid(revId)) return null;
    const { data: rev } = await admin.from('dd_revisions').select('*').eq('id', revId).maybeSingle();
    if (!rev) return null;
    const room = await roomInJob(rev.room_id);
    return room ? { rev, room } : null;
  };
  const who = clip(body.name, 80) || 'Kitchen Finder';

  try {
    switch (body.action) {
      case 'answer_item': {
        if (!isUuid(body.item_id)) return json(400, { error: 'Missing item.' });
        if (!['open', 'done', 'cannot', 'question'].includes(body.kf_status)) return json(400, { error: 'Unknown answer.' });
        const { data: item } = await admin.from('dd_change_items').select('id, revision_id, seq, elevation, position_no, instruction, kf_status, kf_reply').eq('id', body.item_id).maybeSingle();
        const owned = item && await revisionInJob(item.revision_id);
        if (!owned) return json(404, { error: 'Item not found.' });
        if (owned.rev.status === 'draft') return json(409, { error: 'This change has not been sent yet.' });
        const reply = clip(body.kf_reply, 2000);
        if (['cannot', 'question'].includes(body.kf_status) && !reply) return json(400, { error: 'Say why, or what you need to know.' });
        const { error } = await admin.from('dd_change_items').update({ kf_status: body.kf_status, kf_reply: reply }).eq('id', item.id);
        if (error) throw error;
        // A question or a "cannot" stops the work until the dealer answers, so the dealer and Pronorm USA hear at once
        // (once per answer: saving the same answer again sends nothing).
        if (['cannot', 'question'].includes(body.kf_status) && (item.kf_status !== body.kf_status || (item.kf_reply || '') !== reply)) {
          await notifyKitchenFinderActed(admin, event, { kind: body.kf_status, jobId, room: owned.room, revision: owned.rev, item: { ...item, kf_status: body.kf_status, kf_reply: reply }, who });
        }
        return json(200, { ok: true });
      }
      case 'message': {
        const text = clip(body.body, 4000);
        if (!text) return json(400, { error: 'Write a message first.' });
        const room = body.room_id ? await roomInJob(body.room_id) : null;
        if (body.room_id && !room) return json(404, { error: 'Room not found.' });
        const { error } = await admin.from('dd_messages').insert({ job_id: jobId, room_id: room?.id || null, author_role: 'kf', author_name: who, via: 'link', body: text });
        if (error) throw error;
        await notifyKitchenFinderActed(admin, event, { kind: 'message', jobId, room, message: text, who });
        return json(200, { ok: true });
      }
      case 'upload_url': {
        const owned = await revisionInJob(body.revision_id);
        if (!owned) return json(404, { error: 'Revision not found.' });
        const size = Number(body.file_size) || 0;
        if (size <= 0 || size > 100 * 1024 * 1024) return json(400, { error: 'Files can be up to 100 MB.' });
        const path = `${jobId}/${owned.room.id}/kf/${randomUUID()}-${safeName(body.file_name)}`;
        const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
        if (error) throw error;
        return json(200, { path, token: data.token });
      }
      case 'register_file': {
        const owned = await revisionInJob(body.revision_id);
        if (!owned) return json(404, { error: 'Revision not found.' });
        const path = String(body.path || '');
        if (!path.startsWith(`${jobId}/${owned.room.id}/kf/`) || path.includes('..')) return json(400, { error: 'Unexpected file path.' });
        const dir = path.slice(0, path.lastIndexOf('/')); const base = path.slice(path.lastIndexOf('/') + 1);
        const { data: found } = await admin.storage.from(BUCKET).list(dir, { search: base, limit: 1 });
        if (!found?.length) return json(400, { error: 'The upload did not finish.' });
        const category = KF_CATEGORIES.includes(body.category) ? body.category : 'kf_package';
        const { error } = await admin.from('dd_files').insert({
          job_id: jobId, room_id: owned.room.id, revision_id: owned.rev.id, file_name: safeName(body.file_name), file_path: path,
          file_type: clip(body.file_type, 120), file_size: Number(found[0]?.metadata?.size) || Number(body.file_size) || 0,
          category, uploaded_by_role: 'kf', uploaded_by_name: who,
        });
        if (error) throw error;
        return json(200, { ok: true });
      }
      case 'file_url': {
        if (!isUuid(body.file_id)) return json(400, { error: 'Missing file.' });
        const { data: file } = await admin.from('dd_files').select('file_path, file_name').eq('id', body.file_id).eq('job_id', jobId).maybeSingle();
        if (!file) return json(404, { error: 'File not found.' });
        const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(file.file_path, 3600, { download: file.file_name });
        if (error) throw error;
        return json(200, { url: data.signedUrl });
      }
      case 'deliver': {
        const owned = await revisionInJob(body.revision_id);
        if (!owned) return json(404, { error: 'Revision not found.' });
        if (owned.rev.status !== 'sent') return json(409, { error: owned.rev.status === 'draft' ? 'This revision has not been sent yet.' : 'This revision was already delivered. Ask for a new revision to change it.' });
        const { count } = await admin.from('dd_files').select('id', { count: 'exact', head: true }).eq('revision_id', owned.rev.id).eq('uploaded_by_role', 'kf');
        if (!count) return json(400, { error: 'Upload the package before marking it delivered.' });
        const { data: open } = await admin.from('dd_change_items').select('id').eq('revision_id', owned.rev.id).eq('kf_status', 'open');
        if (open?.length) return json(400, { error: `Answer the ${open.length} open change item${open.length === 1 ? '' : 's'} first.` });
        const total = body.list_total === '' || body.list_total == null ? null : Number(body.list_total);
        if (total !== null && (!Number.isFinite(total) || total < 0)) return json(400, { error: 'List total must be a number.' });
        const currency = clip(body.list_currency, 3).toUpperCase();
        if (total !== null && !/^[A-Z]{3}$/.test(currency)) return json(400, { error: 'Give the currency of the list total, e.g. GBP or EUR.' });
        const year = Number(body.catalogue_year);
        if (!Number.isInteger(year) || year < 2020 || year > 2100) return json(400, { error: 'Give the price catalogue year used.' });
        const pkg = clip(body.kf_package_no, 20);
        if (pkg && pkg !== owned.room.kf_package_no) await admin.from('dd_rooms').update({ kf_package_no: pkg }).eq('id', owned.room.id);
        const delivered = {
          status: 'delivered', delivered_at: new Date().toISOString(), list_total: total, list_currency: total === null ? '' : currency,
          catalogue_year: year, kf_notes: clip(body.kf_notes, 6000),
        };
        const { error } = await admin.from('dd_revisions').update(delivered).eq('id', owned.rev.id).eq('status', 'sent');
        if (error) throw error;
        await notifyKitchenFinderActed(admin, event, { kind: 'delivered', jobId, room: { ...owned.room, kf_package_no: pkg || owned.room.kf_package_no }, revision: { ...owned.rev, ...delivered }, who });
        return json(200, { ok: true });
      }
      default:
        return json(400, { error: 'Unknown action.' });
    }
  } catch (err) {
    console.error('dd-kf error', err);
    return json(500, { error: 'Something went wrong saving that. Please try again.' });
  }
};
