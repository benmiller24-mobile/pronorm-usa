import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { SPEC_FIELDS, DELIVERABLES, revLabel, specDiff } from '../../lib/design-desk-core.js';
import { C, card, h1, h2, input, label, small, Btn, Field, Pill, fmtDate, fmtDateTime, fmtSize } from '../portal/desk/deskUi';

// Kitchen Finder's view of one job, opened from the secure link in a brief.
// No login: the token in the link is the key, and every call goes through the
// dd-kf function, which scopes it to this one job.
const API = '/.netlify/functions/dd-kf';
const remember = { get: () => { try { return localStorage.getItem('dd_kf_name') || ''; } catch { return ''; } }, set: (v: string) => { try { localStorage.setItem('dd_kf_name', v); } catch { /* private mode */ } } };

export default function KfDesk() {
  const params = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
  const token = params.get('t') || '';
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [roomId, setRoomId] = useState(params.get('room') || '');
  const [name, setName] = useState(remember.get());

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API}?t=${encodeURIComponent(token)}`);
      const j = await res.json();
      if (!res.ok) { setError(j.error || 'This link is not valid.'); return; }
      setData(j); setError('');
    } catch { setError('Could not reach the server. Check your connection and reload.'); }
  }, [token]);
  useEffect(() => { if (token) load(); else setError('This page opens from the link in a Design Desk brief.'); }, [load, token]);

  const call = useCallback(async (action: string, body: any = {}) => {
    const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: token, action, name, ...body }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'That did not save.');
    return j;
  }, [token, name]);

  const shell = (children: React.ReactNode) => (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: "'DM Sans', -apple-system, sans-serif", color: C.ink }}>
      <header style={{ background: '#2d2d2d', padding: '0.9rem 1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <div style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: '1.25rem', color: '#fdfcfa' }}>Pronorm <span style={{ color: C.copper }}>USA</span> <span style={{ fontFamily: 'inherit', fontSize: '0.68rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: C.copper, marginLeft: '0.5rem' }}>Design Desk</span></div>
        <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', color: '#b5aca3', fontSize: '0.8rem' }}>Your name
          <input value={name} onChange={(e) => { setName(e.target.value); remember.set(e.target.value); }} placeholder="Designer name" style={{ ...input, width: 170, padding: '0.35rem 0.5rem', fontSize: '0.85rem' }} />
        </label>
      </header>
      <main style={{ maxWidth: 1000, margin: '0 auto', padding: '1.25rem 1rem 3rem' }}>{children}</main>
    </div>
  );

  if (error) return shell(<div style={card}><p role="alert" style={{ color: C.red }}>{error}</p></div>);
  if (!data) return shell(<p style={small}>Loading…</p>);

  const room = data.rooms.find((r: any) => r.id === roomId) || data.rooms.find((r: any) => r.status === 'with_kf') || data.rooms[0];
  return shell(
    <>
      <h1 style={h1}>{data.job.name}</h1>
      <p style={{ ...small, margin: '0.3rem 0 1rem' }}>{[data.job.dealer_name, data.job.kf_reference, data.job.site_city].filter(Boolean).join(' · ')}{data.job.deadline_at ? ` · Client deadline ${fmtDateTime(data.job.deadline_at)}${data.job.deadline_note ? ` (${data.job.deadline_note})` : ''}` : ''}</p>
      <div role="tablist" aria-label="Rooms" style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        {data.rooms.map((r: any) => (
          <button key={r.id} role="tab" aria-selected={room?.id === r.id} type="button" onClick={() => setRoomId(r.id)}
            style={{ padding: '0.5rem 0.8rem', borderRadius: 4, cursor: 'pointer', font: 'inherit', fontSize: '0.86rem', fontWeight: 600, background: room?.id === r.id ? '#2d2d2d' : C.paper, color: room?.id === r.id ? '#fff' : C.ink, border: `1px solid ${r.status === 'with_kf' ? C.copper : C.line}` }}>
            {r.unit_label ? `${r.unit_label} · ` : ''}{r.name}{r.status === 'with_kf' ? ' •' : ''}
          </button>
        ))}
      </div>
      {room && <KfRoom key={room.id} data={data} room={room} call={call} reload={load} />}
    </>,
  );
}

function KfRoom({ data, room, call, reload }: { data: any; room: any; call: (a: string, b?: any) => Promise<any>; reload: () => void }) {
  const revs = data.revisions.filter((v: any) => v.room_id === room.id);
  const current = revs.find((v: any) => v.status === 'sent');
  const history = revs.filter((v: any) => v !== current);
  const prevSpec = (current ? revs[revs.indexOf(current) + 1] : null)?.spec_snapshot || null;
  const spec = current?.spec_snapshot || room.spec || {};
  const changed = new Set(prevSpec ? specDiff(prevSpec, spec) : []);
  const dealerFiles = data.files.filter((f: any) => (!f.room_id || f.room_id === room.id) && f.uploaded_by_role !== 'kf' && f.category !== 'markup');
  const msgs = data.messages.filter((m: any) => (!m.room_id || m.room_id === room.id) && m.author_role !== 'system');
  const [text, setText] = useState('');

  const download = async (id: string) => { try { const j = await call('file_url', { file_id: id }); window.open(j.url, '_blank', 'noopener'); } catch (e: any) { alert(e.message); } };
  const post = async () => { if (!text.trim()) return; try { await call('message', { room_id: room.id, body: text }); setText(''); reload(); } catch (e: any) { alert(e.message); } };

  return (
    <>
      <section style={card} aria-label="Spec sheet">
        <h2 style={h2}>Spec sheet <span style={{ ...small, fontFamily: 'inherit' }}>v{current?.spec_version || room.spec_version}{changed.size ? ' · highlighted fields changed since your last package' : ''}</span></h2>
        <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.55rem 1.25rem' }}>
          {SPEC_FIELDS.filter((s: any) => String(spec[s.key] ?? '').trim()).map((s: any) => (
            <div key={s.key} style={{ gridColumn: s.type === 'textarea' ? '1 / -1' : undefined, background: changed.has(s.key) ? '#fff3cd' : undefined, padding: changed.has(s.key) ? '0.3rem 0.45rem' : undefined, borderRadius: 4 }}>
              <dt style={label}>{s.label}{changed.has(s.key) ? ' · changed' : ''}</dt>
              <dd style={{ fontSize: '0.92rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{spec[s.key]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section style={card} aria-label="Dealer files">
        <h2 style={h2}>Files from the dealer</h2>
        {!dealerFiles.length && <p style={small}>None uploaded.</p>}
        {dealerFiles.map((f: any) => <KfFile key={f.id} f={f} onOpen={() => download(f.id)} />)}
      </section>

      {current ? <KfRequest data={data} room={room} v={current} call={call} reload={reload} download={download} /> : <section style={card}><p style={small}>No open request on this room.</p></section>}

      {history.length > 0 && (
        <section style={card} aria-label="Earlier packages">
          <h2 style={h2}>Earlier packages</h2>
          {history.map((v: any) => (
            <div key={v.id} style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', padding: '0.4rem 0', borderTop: `1px solid ${C.line}`, flexWrap: 'wrap' }}>
              <strong>{revLabel(room, v.rev_no)}</strong><Pill s={v.status} /><span style={small}>delivered {fmtDate(v.delivered_at)}{v.list_total != null ? ` · ${v.list_currency} ${Number(v.list_total).toLocaleString()}` : ''}{v.catalogue_year ? ` · ${v.catalogue_year} catalogue` : ''}</span>
            </div>
          ))}
        </section>
      )}

      <section style={card} aria-label="Thread">
        <h2 style={h2}>Thread with the dealer</h2>
        {!msgs.length && <p style={small}>No messages yet. Ask here if anything in the request is unclear.</p>}
        {msgs.map((m: any) => (
          <div key={m.id} style={{ padding: '0.5rem 0', borderTop: `1px solid ${C.line}` }}>
            <strong style={{ fontSize: '0.86rem', color: m.author_role === 'kf' ? '#5b3d8f' : m.author_role === 'admin' ? C.copper : C.ink }}>{m.author_name || m.author_role}</strong> <span style={small}>{fmtDateTime(m.created_at)}</span>
            <p style={{ fontSize: '0.92rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', marginTop: '0.15rem' }}>{m.body}</p>
          </div>
        ))}
        <textarea aria-label="Message" style={{ ...input, minHeight: 70, marginTop: '0.6rem' }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Question or note for the dealer" />
        <Btn onClick={post} disabled={!text.trim()} style={{ marginTop: '0.4rem' }}>Post</Btn>
      </section>
    </>
  );
}

function KfFile({ f, onOpen }: { f: any; onOpen: () => void }) {
  return (
    <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', padding: '0.35rem 0', borderTop: `1px solid ${C.line}`, flexWrap: 'wrap' }}>
      <button type="button" onClick={onOpen} style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: C.copper, fontWeight: 600, cursor: 'pointer', textAlign: 'left', overflowWrap: 'anywhere' }}>{f.file_name}</button>
      <span style={small}>{f.category.replace(/_/g, ' ')} · {fmtSize(f.file_size)} · {fmtDate(f.uploaded_at)}</span>
    </div>
  );
}

function KfRequest({ data, room, v, call, reload, download }: { data: any; room: any; v: any; call: (a: string, b?: any) => Promise<any>; reload: () => void; download: (id: string) => void }) {
  const items = data.items.filter((it: any) => it.revision_id === v.id);
  const mine = data.files.filter((f: any) => f.revision_id === v.id && f.uploaded_by_role === 'kf');
  const [busy, setBusy] = useState('');
  const [d, setD] = useState({ pkg: room.kf_package_no || '', total: '', currency: 'GBP', year: String(v.spec_snapshot?.catalogue_year || ''), notes: '' });
  const open = items.filter((it: any) => it.kf_status === 'open').length;

  async function upload(e: React.ChangeEvent<HTMLInputElement>, category: string) {
    const list = Array.from(e.target.files || []); e.target.value = '';
    for (const file of list) {
      setBusy(`Uploading ${file.name}…`);
      try {
        const u = await call('upload_url', { revision_id: v.id, file_name: file.name, file_size: file.size });
        const up = await (supabase as any).storage.from('design-desk').uploadToSignedUrl(u.path, u.token, file, { contentType: file.type || undefined });
        if (up.error) throw new Error(up.error.message);
        await call('register_file', { revision_id: v.id, path: u.path, file_name: file.name, file_type: file.type, file_size: file.size, category });
      } catch (err: any) { alert(`${file.name}: ${err.message}`); }
    }
    setBusy(''); reload();
  }
  async function deliver() {
    setBusy('Saving…');
    try { await call('deliver', { revision_id: v.id, kf_package_no: d.pkg, list_total: d.total, list_currency: d.currency, catalogue_year: d.year, kf_notes: d.notes }); reload(); } catch (e: any) { alert(e.message); }
    setBusy('');
  }

  return (
    <section style={{ ...card, borderLeft: `3px solid ${C.copper}` }} aria-label="Open request">
      <h2 style={h2}>Requested: {revLabel(room, v.rev_no)} <span style={{ ...small, fontFamily: 'inherit' }}>{v.kind === 'initial' ? 'new room package' : v.kind === 'new_package' ? 'new package, layout changed' : 'revision'} · {fmtDateTime(v.sent_at)}{v.requested_by_name ? ` · ${v.requested_by_name}` : ''}</span></h2>
      <p style={{ fontSize: '0.92rem' }}><strong>Deliver:</strong> {(DELIVERABLES as any)[v.deliverables]}</p>
      {v.summary && <p style={{ fontSize: '0.92rem', marginTop: '0.3rem' }}><strong>Summary:</strong> {v.summary}</p>}

      {items.length > 0 && <p style={{ ...label, marginTop: '0.9rem' }}>Changes: answer each one</p>}
      {items.map((it: any, i: number) => <KfItem key={it.id} it={it} n={i + 1} markup={data.files.find((f: any) => f.id === it.markup_file_id)} call={call} reload={reload} download={download} />)}

      <div style={{ marginTop: '1rem', paddingTop: '0.9rem', borderTop: `1px solid ${C.line}` }}>
        <span style={label}>Your package</span>
        {mine.map((f: any) => <KfFile key={f.id} f={f} onOpen={() => download(f.id)} />)}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', margin: '0.6rem 0' }}>
          <UploadLabel text="Upload package (zip)" disabled={!!busy} onChange={(e) => upload(e, 'kf_package')} />
          <UploadLabel text="Upload elevations (PDF)" disabled={!!busy} onChange={(e) => upload(e, 'kf_elevations')} />
        </div>
        <p style={small}>{busy || 'A separate elevations PDF lets the dealer quote position numbers back to you on the next change.'}</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0 0.7rem', marginTop: '0.7rem' }}>
          <Field name="Package no."><input style={input} value={d.pkg} onChange={(e) => setD({ ...d, pkg: e.target.value })} placeholder="e.g. 11407" /></Field>
          <Field name="List total"><input style={input} inputMode="decimal" value={d.total} onChange={(e) => setD({ ...d, total: e.target.value })} /></Field>
          <Field name="Currency"><input style={input} maxLength={3} value={d.currency} onChange={(e) => setD({ ...d, currency: e.target.value })} /></Field>
          <Field name="Catalogue year used"><input style={input} inputMode="numeric" value={d.year} onChange={(e) => setD({ ...d, year: e.target.value })} /></Field>
        </div>
        <Field name="Notes for the dealer" hint="Anything you substituted, could not source, or priced differently from the last package."><textarea style={{ ...input, minHeight: 80 }} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} /></Field>
        <Btn onClick={deliver} disabled={!!busy || open > 0 || !mine.length}>Mark delivered</Btn>
        {(open > 0 || !mine.length) && <span style={{ ...small, marginLeft: '0.6rem' }}>{open > 0 ? `${open} change${open === 1 ? '' : 's'} still to answer. ` : ''}{!mine.length ? 'Upload the package first.' : ''}</span>}
      </div>
    </section>
  );
}

function UploadLabel({ text, disabled, onChange }: { text: string; disabled?: boolean; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', padding: '0.55rem 1rem', minHeight: 38, fontSize: '0.72rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', border: '1px solid #cfc7bd', borderRadius: 3, cursor: disabled ? 'wait' : 'pointer', opacity: disabled ? 0.5 : 1 }}>
      {text}<input type="file" multiple disabled={disabled} onChange={onChange} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
    </label>
  );
}

function KfItem({ it, n, markup, call, reload, download }: { it: any; n: number; markup?: any; call: (a: string, b?: any) => Promise<any>; reload: () => void; download: (id: string) => void }) {
  const [reply, setReply] = useState(it.kf_reply || '');
  const [saving, setSaving] = useState(false);
  async function answer(kf_status: string) {
    setSaving(true);
    try { await call('answer_item', { item_id: it.id, kf_status, kf_reply: reply }); reload(); } catch (e: any) { alert(e.message); }
    setSaving(false);
  }
  return (
    <div style={{ padding: '0.7rem 0', borderTop: `1px solid ${C.line}` }}>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <strong style={{ color: C.copper, fontSize: '1.05rem' }}>{n}</strong>
        <span style={{ fontWeight: 600 }}>{[it.elevation && `Elevation ${it.elevation}`, it.position_no && `Pos ${it.position_no}`].filter(Boolean).join(' · ') || 'See markup'}</span>
        <span style={small}>{String(it.action).toUpperCase()}</span>
        {it.kf_status !== 'open' && <Pill s={it.kf_status} />}
        {markup && <Btn kind="quiet" onClick={() => download(markup.id)}>Open markup</Btn>}
      </div>
      <p style={{ fontSize: '0.95rem', margin: '0.25rem 0 0.5rem', overflowWrap: 'anywhere' }}>{it.instruction}</p>
      <input aria-label={`Reply to change ${n}`} style={input} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Note (needed for Cannot do or Question)" />
      <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.4rem', flexWrap: 'wrap' }}>
        <Btn kind={it.kf_status === 'done' ? 'primary' : 'ghost'} disabled={saving} onClick={() => answer('done')}>Done</Btn>
        <Btn kind={it.kf_status === 'cannot' ? 'primary' : 'ghost'} disabled={saving} onClick={() => answer('cannot')}>Cannot do</Btn>
        <Btn kind={it.kf_status === 'question' ? 'primary' : 'ghost'} disabled={saving} onClick={() => answer('question')}>Question</Btn>
      </div>
    </div>
  );
}
