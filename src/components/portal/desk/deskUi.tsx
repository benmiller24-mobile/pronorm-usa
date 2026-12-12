import React from 'react';
import { supabase } from '../../../lib/supabase';

// The generated Database type predates the dd_* tables.
export const db = supabase as any;
export const BUCKET = 'design-desk';

export const C = { ink: '#1a1a1a', text: '#4a4a4a', mute: '#8a8279', line: '#e8e4df', paper: '#fdfcfa', bg: '#f7f4f0', copper: '#b87333', red: '#b3261e', amber: '#8a6100', green: '#1e6b3a', blue: '#004085' };
export const serif = "'Cormorant Garamond', Georgia, serif";

export const card: React.CSSProperties = { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 6, padding: '1.1rem 1.25rem', marginBottom: '1rem' };
export const h1: React.CSSProperties = { fontFamily: serif, fontSize: '1.9rem', fontWeight: 400, color: C.ink, lineHeight: 1.15 };
export const h2: React.CSSProperties = { fontFamily: serif, fontSize: '1.3rem', fontWeight: 500, color: C.ink, marginBottom: '0.6rem' };
export const label: React.CSSProperties = { display: 'block', fontSize: '0.68rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.mute, marginBottom: '0.25rem' };
export const input: React.CSSProperties = { width: '100%', padding: '0.55rem 0.65rem', border: '1px solid #d4cdc5', borderRadius: 4, fontSize: '0.9rem', fontFamily: 'inherit', background: '#fff', color: C.ink };
export const small: React.CSSProperties = { fontSize: '0.8rem', color: C.mute, lineHeight: 1.45 };

export function Btn({ kind = 'primary', style, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'ghost' | 'danger' | 'quiet' }) {
  const base: React.CSSProperties = { padding: '0.55rem 1rem', fontSize: '0.72rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', borderRadius: 3, cursor: p.disabled ? 'not-allowed' : 'pointer', fontFamily: 'inherit', opacity: p.disabled ? 0.5 : 1, minHeight: 38 };
  const kinds: Record<string, React.CSSProperties> = {
    primary: { background: C.copper, color: '#fff', border: `1px solid ${C.copper}` },
    ghost: { background: 'transparent', color: C.ink, border: '1px solid #cfc7bd' },
    danger: { background: 'transparent', color: C.red, border: `1px solid ${C.red}` },
    quiet: { background: 'transparent', color: C.copper, border: '1px solid transparent', padding: '0.35rem 0.4rem' },
  };
  return <button type="button" {...p} style={{ ...base, ...kinds[kind], ...style }} />;
}

export function Field({ name, children, hint }: { name: string; children: React.ReactNode; hint?: string }) {
  return (
    <label style={{ display: 'block', marginBottom: '0.75rem' }}>
      <span style={label}>{name}</span>
      {children}
      {hint && <span style={{ ...small, display: 'block', marginTop: '0.2rem' }}>{hint}</span>}
    </label>
  );
}

const PILL: Record<string, [string, string, string]> = {
  draft: ['#f1ece4', '#6b5a3c', 'Draft'], with_kf: ['#e2d9f3', '#5b3d8f', 'With Kitchen Finder'], sent: ['#e2d9f3', '#5b3d8f', 'With Kitchen Finder'],
  delivered: ['#cce5ff', C.blue, 'Delivered'], changes_requested: ['#fff3cd', C.amber, 'Changes requested'], approved: ['#d4edda', C.green, 'Approved'],
  superseded: ['#ececec', '#666', 'Superseded'], open: ['#f1ece4', '#6b5a3c', 'Open'], quote_requested: ['#fff3cd', C.amber, 'Quote requested'],
  quote_locked: ['#d4edda', C.green, 'Quote locked'], ordered: ['#d4edda', C.green, 'Ordered'], lost: ['#ececec', '#666', 'Lost'], archived: ['#ececec', '#666', 'Archived'],
  done: ['#d4edda', C.green, 'Done'], cannot: ['#f8d7da', C.red, 'Cannot do'], question: ['#fff3cd', C.amber, 'Question'],
  error: ['#f8d7da', C.red, 'Fix'], warning: ['#fff3cd', C.amber, 'Check'], info: ['#e7eef7', C.blue, 'Note'],
};
export function Pill({ s, text }: { s: string; text?: string }) {
  const [bg, fg, lbl] = PILL[s] || ['#ececec', '#555', s];
  return <span style={{ display: 'inline-block', padding: '0.18rem 0.5rem', borderRadius: 3, background: bg, color: fg, fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{text || lbl}</span>;
}

export const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');
/** A calendar date stored without a time ("2026-12-31"), shown as that same day wherever the reader is. */
export const fmtDay = (day?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(day || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
};
export const fmtDateTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
export const fmtSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
export const money = (n: number | null | undefined, cur = 'USD') => (n == null ? '' : new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: 0 }).format(Number(n)));

// <datetime-local> works in the browser's local zone; the database stores UTC.
export const toLocalInput = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export async function uploadDeskFile(opts: { jobId: string; roomId?: string | null; revisionId?: string | null; category: string; file: File }) {
  const safe = opts.file.name.replace(/[^\w.\- ()#+]/g, '_').slice(0, 140) || 'file';
  const path = `${opts.jobId}/${opts.roomId || 'job'}/${crypto.randomUUID()}-${safe}`;
  const up = await db.storage.from(BUCKET).upload(path, opts.file, { upsert: false, contentType: opts.file.type || undefined });
  if (up.error) throw new Error(up.error.message);
  const ins = await db.from('dd_files').insert({
    job_id: opts.jobId, room_id: opts.roomId || null, revision_id: opts.revisionId || null,
    file_name: opts.file.name.slice(0, 200), file_path: path, file_type: opts.file.type || '', file_size: opts.file.size, category: opts.category,
  }).select().single();
  if (ins.error) throw new Error(ins.error.message);
  return ins.data;
}

export async function openDeskFile(filePath: string, fileName: string) {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(filePath, 600, { download: fileName });
  if (error || !data?.signedUrl) { alert('Could not open that file.'); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
}

export const deskPath = (q?: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  Object.entries(q || {}).forEach(([k, v]) => { if (v) p.set(k, v); });
  const s = p.toString();
  return `/dealer-portal/desk${s ? `?${s}` : ''}`;
};
