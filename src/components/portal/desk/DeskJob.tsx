import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Dealer } from '../../../lib/types';
import { SPEC_FIELDS, ACTIONS, DELIVERABLES, ALERT_LABELS, preflight, revisionCost, revLabel, hoursUntil, quoteState } from '../../../lib/design-desk-core.js';
import { db, C, card, h1, h2, input, label, small, Btn, Field, Pill, fmtDate, fmtDay, fmtDateTime, fmtSize, money, toLocalInput, fromLocalInput, uploadDeskFile, openDeskFile, deskPath } from './deskUi';

interface Props { jobId: string; roomId?: string | null; dealer: Dealer; isAdmin: boolean; onNavigate: (p: string) => void }
type Bundle = { job: any; dealerRow: any; rooms: any[]; revisions: any[]; items: any[]; files: any[]; messages: any[]; events: any[]; quotes: any[]; settings: any };

export default function DeskJob({ jobId, roomId, dealer, isAdmin, onNavigate }: Props) {
  const [b, setB] = useState<Bundle | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const job = await db.from('dd_jobs').select('*').eq('id', jobId).maybeSingle();
    if (job.error || !job.data) { setError(job.error?.message || 'This job was not found, or belongs to another dealer.'); return; }
    const rooms = await db.from('dd_rooms').select('*').eq('job_id', jobId).order('sort').order('created_at');
    const roomIds = (rooms.data || []).map((r: any) => r.id);
    const revisions = roomIds.length ? await db.from('dd_revisions').select('*').in('room_id', roomIds).order('rev_no', { ascending: false }) : { data: [] };
    const revIds = (revisions.data || []).map((v: any) => v.id);
    const [items, files, messages, events, quotes, settings, dealerRow] = await Promise.all([
      revIds.length ? db.from('dd_change_items').select('*').in('revision_id', revIds).order('seq') : Promise.resolve({ data: [] }),
      db.from('dd_files').select('*').eq('job_id', jobId).order('uploaded_at'),
      db.from('dd_messages').select('*').eq('job_id', jobId).order('created_at'),
      db.from('dd_events').select('*').eq('job_id', jobId).order('created_at', { ascending: false }).limit(200),
      db.from('dd_quotes').select('*').eq('job_id', jobId).order('locked_at', { ascending: false }),
      db.from('dd_settings').select('*').limit(1).maybeSingle(),
      db.from('dealers').select('id, company_name, contact_name').eq('id', job.data.dealer_id).maybeSingle(),
    ]);
    setB({ job: job.data, dealerRow: dealerRow.data, rooms: rooms.data || [], revisions: revisions.data || [], items: items.data || [], files: files.data || [], messages: messages.data || [], events: events.data || [], quotes: quotes.data || [], settings: settings.data || {} });
  }, [jobId]);
  useEffect(() => { load(); }, [load]);

  if (error) return <div style={{ ...card, maxWidth: 720 }}><p role="alert" style={{ color: C.red }}>{error}</p><Btn kind="ghost" onClick={() => onNavigate(deskPath())} style={{ marginTop: '0.75rem' }}>Back to Design Desk</Btn></div>;
  if (!b) return <p style={small}>Loading…</p>;

  const room = b.rooms.find((r) => r.id === roomId) || b.rooms[0] || null;
  const openAlerts = b.events.filter((e) => e.severity === 'alert' && !e.acknowledged_at);
  const h = hoursUntil(b.job.deadline_at);
  const sentRevs = b.revisions.filter((v) => v.status !== 'draft');
  const tally = {
    packages: sentRevs.filter((v) => v.kind !== 'revision').length,
    paid: sentRevs.filter((v) => v.kind === 'revision' && v.billable).length,
    free: sentRevs.filter((v) => v.kind === 'revision' && !v.billable).length,
  };

  async function patchJob(patch: any) {
    const { error: e } = await db.from('dd_jobs').update(patch).eq('id', jobId);
    if (e) alert(e.message); else load();
  }
  // A step between the dealer and Pronorm USA: saved first (the database decides who may), then the other side is told.
  async function step(status: string, kind?: string, record?: string) {
    const { error: e } = await db.from('dd_jobs').update({ status }).eq('id', jobId);
    if (e) { alert(e.message); return; }
    if (record) await db.from('dd_messages').insert({ job_id: jobId, room_id: null, body: record });
    if (kind) {
      const note = await notifyStep(jobId, kind);
      if (note) alert(note);
    }
    load();
  }
  async function ack(id: string) {
    const { error: e } = await db.from('dd_events').update({ acknowledged_at: new Date().toISOString(), acknowledged_by: dealer.id }).eq('id', id);
    if (e) alert(e.message); else load();
  }

  return (
    <div style={{ maxWidth: 1180 }}>
      <Btn kind="quiet" onClick={() => onNavigate(deskPath())} style={{ paddingLeft: 0 }}>← Design Desk</Btn>
      <header style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-start', margin: '0.3rem 0 1rem' }}>
        <div>
          <h1 style={h1}>{b.job.name}</h1>
          <p style={{ ...small, marginTop: '0.3rem' }}>{[b.dealerRow?.company_name, b.job.client_name, b.job.site_city].filter(Boolean).join(' · ')}</p>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {h !== null && h < 48 && b.job.status === 'open' && <Pill s="error" text={h < 0 ? 'Deadline passed' : `Due in ${Math.max(1, Math.round(h))}h`} />}
          <Pill s={b.job.status} />
        </div>
      </header>

      {openAlerts.length > 0 && (
        <section style={{ ...card, borderLeft: `3px solid ${C.amber}` }} aria-label="Alerts on this job">
          {openAlerts.map((a) => {
            const r = b.rooms.find((x) => x.id === a.room_id); const d = a.detail || {};
            const text = a.type === 'price_change' ? `${d.pct > 0 ? '+' : ''}${d.pct}%: ${d.currency} ${Number(d.from).toLocaleString()} to ${Number(d.to).toLocaleString()}` : a.type === 'catalogue_change' || a.type === 'currency_change' ? `${d.from} to ${d.to}` : a.type.startsWith('kf_') ? `Item ${d.seq}: ${d.reply || ''}` : '';
            return (
              <div key={a.id} style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', padding: '0.3rem 0', flexWrap: 'wrap' }}>
                <Pill s="warning" text={(ALERT_LABELS as any)[a.type] || a.type} />
                <span style={{ fontSize: '0.88rem', flex: 1, minWidth: 180 }}>{r ? `${r.unit_label ? r.unit_label + ' ' : ''}${r.name}. ` : ''}{text}</span>
                {isAdmin && <Btn kind="quiet" onClick={() => ack(a.id)}>Seen</Btn>}
              </div>
            );
          })}
        </section>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
        <section style={{ ...card, marginBottom: 0 }} aria-label="Deadline">
          <span style={label}>Client deadline</span>
          <input style={input} type="datetime-local" defaultValue={toLocalInput(b.job.deadline_at)} onBlur={(e) => { const v = fromLocalInput(e.target.value); if (v !== b.job.deadline_at) patchJob({ deadline_at: v }); }} />
          <input style={{ ...input, marginTop: '0.4rem' }} defaultValue={b.job.deadline_note} placeholder="What happens then (e.g. final client meeting)" onBlur={(e) => { if (e.target.value !== b.job.deadline_note) patchJob({ deadline_note: e.target.value.trim() }); }} />
        </section>
        <section style={{ ...card, marginBottom: 0 }} aria-label="Kitchen Finder billing">
          <span style={label}>Kitchen Finder billing on this job</span>
          <p style={{ fontSize: '0.95rem', color: C.ink }}>{tally.packages} package{tally.packages === 1 ? '' : 's'} · {tally.paid} paid revision{tally.paid === 1 ? '' : 's'} · {tally.free} included</p>
          <p style={{ ...small, marginTop: '0.25rem' }}>Billed by Kitchen Finder to {b.dealerRow?.company_name || 'the dealer'}. Every billable request needs the dealer's approval before it is sent.</p>
          <input style={{ ...input, marginTop: '0.5rem' }} defaultValue={b.job.kf_order_refs} placeholder="Kitchen Finder order or invoice numbers" onBlur={(e) => { if (e.target.value !== b.job.kf_order_refs) patchJob({ kf_order_refs: e.target.value.trim() }); }} />
        </section>
        <QuoteBox b={b} isAdmin={isAdmin} dealer={dealer} onChanged={load} onStep={step} />
      </div>

      <div className="portal-detail-grid" style={{ display: 'grid', gridTemplateColumns: '230px minmax(0, 1fr)', gap: '1rem', marginTop: '1rem', alignItems: 'start' }}>
        <nav style={{ ...card, padding: '0.5rem' }} aria-label="Rooms">
          {b.rooms.map((r) => {
            const cur = b.revisions.find((v) => v.room_id === r.id && v.status !== 'draft');
            const active = room?.id === r.id;
            return (
              <button key={r.id} type="button" onClick={() => onNavigate(deskPath({ job: jobId, room: r.id }))} aria-current={active ? 'true' : undefined}
                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '0.6rem 0.65rem', borderRadius: 4, border: 'none', cursor: 'pointer', font: 'inherit', background: active ? 'rgba(184,115,51,0.12)' : 'transparent', borderLeft: active ? `3px solid ${C.copper}` : '3px solid transparent' }}>
                <span style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem', color: C.ink }}>{r.unit_label ? `${r.unit_label} · ` : ''}{r.name}</span>
                <span style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', marginTop: '0.2rem', flexWrap: 'wrap' }}><Pill s={r.status} />{cur && <span style={small}>{revLabel(r, cur.rev_no)}</span>}</span>
              </button>
            );
          })}
          <AddRoom jobId={jobId} count={b.rooms.length} settings={b.settings} onAdded={load} />
        </nav>
        {room ? <RoomPanel key={room.id} b={b} room={room} dealer={dealer} isAdmin={isAdmin} reload={load} /> : <div style={card}><p style={small}>Add a room to begin.</p></div>}
      </div>
    </div>
  );
}

function AddRoom({ jobId, count, settings, onAdded }: { jobId: string; count: number; settings: any; onAdded: () => void }) {
  const [v, setV] = useState('');
  async function add() {
    const line = v.trim(); if (!line) return;
    const [unit, name] = line.includes('/') ? line.split('/').map((s) => s.trim()) : ['', line];
    const kitchen = /kitchen/i.test(name);
    const { error } = await db.from('dd_rooms').insert({ job_id: jobId, name, unit_label: unit, room_type: kitchen ? 'kitchen' : /bath|powder/i.test(name) ? 'bath' : 'other', package_kind: kitchen ? 'KD' : 'OD', sort: count, spec: { catalogue_year: String(settings?.default_catalogue_year || 2027), output_units: 'Metric' } });
    if (error) alert(error.message); else { setV(''); onAdded(); }
  }
  return (
    <div style={{ display: 'flex', gap: '0.35rem', padding: '0.5rem 0.3rem 0.2rem', borderTop: `1px solid ${C.line}`, marginTop: '0.4rem' }}>
      <input aria-label="New room name" style={{ ...input, padding: '0.4rem 0.5rem', fontSize: '0.82rem' }} value={v} onChange={(e) => setV(e.target.value)} placeholder="Add room" onKeyDown={(e) => { if (e.key === 'Enter') add(); }} />
      <Btn kind="ghost" onClick={add} style={{ padding: '0.3rem 0.6rem', minHeight: 32 }}>Add</Btn>
    </div>
  );
}

/** Sends the notice for a step that was just saved. Returns a line to show when the other side was NOT emailed. */
async function notifyStep(jobId: string, kind: string): Promise<string> {
  try {
    const { data: { session } } = await db.auth.getSession();
    const res = await fetch('/.netlify/functions/dd-notify', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ job_id: jobId, kind }) });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.sent) return '';
    return `Saved. ${data.note || data.error || 'The email notice could not be sent.'} Tell them directly.`;
  } catch { return 'Saved, but the email notice could not be sent. Tell them directly.'; }
}

function QuoteBox({ b, isAdmin, dealer, onChanged, onStep }: { b: Bundle; isAdmin: boolean; dealer: Dealer; onChanged: () => void; onStep: (status: string, kind?: string, record?: string) => void }) {
  const q = b.quotes[0];
  const qs = quoteState(b.job, q).state;
  const [f, setF] = useState({ amount: '', freight: '', notes: '', valid: '' });
  const [open, setOpen] = useState(false);
  const basis = q ? (q.based_on || []).filter((x: any) => x.rev).map((x: any) => `${x.unit ? x.unit + ' ' : ''}${x.room} ${x.rev}`).join(', ') : '';
  const notApproved = b.rooms.filter((r) => r.status !== 'approved').length;
  async function lock() {
    const amount = Number(f.amount);
    if (!Number.isFinite(amount) || amount <= 0) return alert('Enter the dealer price in dollars.');
    const basedOn = b.rooms.map((r) => { const v = b.revisions.find((x) => x.room_id === r.id && x.status === 'delivered'); return { room: r.name, unit: r.unit_label, rev: v ? revLabel(r, v.rev_no) : null }; });
    const { error } = await db.from('dd_quotes').insert({ job_id: b.job.id, amount_usd: amount, freight_usd: f.freight === '' ? null : Number(f.freight), notes: f.notes.trim(), valid_until: f.valid || null, based_on: basedOn, locked_by: dealer.id });
    if (error) { alert(error.message); return; }
    setOpen(false);
    const note = await notifyStep(b.job.id, 'quote_locked');
    if (note) alert(note);
    onChanged();
  }
  function order() {
    if (!q) return;
    if (!confirm(`Order ${b.job.name} at ${money(q.amount_usd)}?\n\nPronorm USA enters the order from ${basis || 'the delivered revisions'}. Changes after this point are a new request.`)) return;
    onStep('ordered', 'ordered', `Order placed at the locked price of ${money(q.amount_usd)}${basis ? `, based on ${basis}` : ''}.`);
  }
  return (
    <section style={{ ...card, marginBottom: 0 }} aria-label="Locked quote">
      <span style={label}>Your price, locked by Pronorm USA</span>
      {q ? (
        <>
          <p style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: '1.7rem', color: C.ink, lineHeight: 1.1 }}>{money(q.amount_usd)}</p>
          <p style={small}>{q.freight_usd != null ? `Freight estimate ${money(q.freight_usd)}. ` : ''}Locked {fmtDate(q.locked_at)}{q.valid_until ? `, valid to ${fmtDay(q.valid_until)}` : ''}.{q.notes ? ` ${q.notes}` : ''}</p>
          <p style={{ ...small, marginTop: '0.2rem' }}>Based on {basis || 'the delivered revisions'}.</p>
        </>
      ) : <p style={small}>No locked quote yet. Kitchen Finder's totals are Pronorm list prices, not what you pay.</p>}

      {qs === 'requested' && <p style={{ ...small, marginTop: '0.5rem', color: C.ink }}>Locked quote requested. {isAdmin ? 'Lock the dealer price below.' : 'Pronorm USA has been alerted.'}</p>}
      {qs === 'expired' && <p role="status" style={{ ...small, marginTop: '0.5rem', color: C.red }}>This price ran out on {fmtDay(q.valid_until)}. {isAdmin ? 'Lock a new quote before the dealer can order.' : 'Ask for a new locked quote before ordering.'}</p>}
      {qs === 'ordered' && <p role="status" style={{ ...small, marginTop: '0.5rem', color: C.green }}>Ordered at this price. {isAdmin ? 'Enter the order with Pronorm from exactly these revisions, then create it under Orders.' : 'Pronorm USA has the order. You will find it under Orders once it is entered, with payment and tracking.'}</p>}
      {qs === 'lost' && <p style={{ ...small, marginTop: '0.5rem' }}>Marked as not going ahead.</p>}

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.6rem' }}>
        {!isAdmin && qs === 'locked' && <Btn onClick={order}>Order at this price</Btn>}
        {!isAdmin && qs === 'locked' && <Btn kind="quiet" onClick={() => { if (confirm('Mark this job as not going ahead?')) onStep('lost', 'lost', 'Marked as not going ahead.'); }}>Not going ahead</Btn>}
        {!isAdmin && (qs === 'none' || qs === 'expired') && (
          <Btn kind="ghost" onClick={() => { if (notApproved && !confirm(`${notApproved} room${notApproved === 1 ? ' is' : 's are'} not approved yet. Pronorm USA prices what is approved. Ask for the quote anyway?`)) return; onStep('quote_requested', 'quote_requested'); }}>
            {qs === 'expired' ? 'Request a new locked quote' : 'Request locked quote'}
          </Btn>
        )}
        {(qs === 'lost' || (isAdmin && qs === 'ordered')) && <Btn kind="quiet" onClick={() => onStep(q && qs === 'ordered' ? 'quote_locked' : 'open')}>Reopen</Btn>}
        {isAdmin && !open && qs !== 'ordered' && <Btn kind="ghost" onClick={() => setOpen(true)}>{q ? 'Lock a new quote' : 'Lock quote'}</Btn>}
      </div>
      {isAdmin && open && (
        <div style={{ marginTop: '0.6rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 0.6rem' }}>
            <Field name="Dealer price (USD)"><input style={input} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
            <Field name="Freight estimate (USD)"><input style={input} inputMode="decimal" value={f.freight} onChange={(e) => setF({ ...f, freight: e.target.value })} /></Field>
          </div>
          <Field name="Valid until"><input style={input} type="date" value={f.valid} onChange={(e) => setF({ ...f, valid: e.target.value })} /></Field>
          <Field name="Note to dealer"><input style={input} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <div style={{ display: 'flex', gap: '0.5rem' }}><Btn onClick={lock}>Lock</Btn><Btn kind="ghost" onClick={() => setOpen(false)}>Cancel</Btn></div>
        </div>
      )}
    </section>
  );
}

function RoomPanel({ b, room, dealer, isAdmin, reload }: { b: Bundle; room: any; dealer: Dealer; isAdmin: boolean; reload: () => void }) {
  const revs = b.revisions.filter((v) => v.room_id === room.id);
  const draft = revs.find((v) => v.status === 'draft');
  const sent = revs.filter((v) => v.status !== 'draft');
  const latest = sent[0];
  const files = b.files.filter((f) => !f.room_id || f.room_id === room.id);
  const dealerFiles = files.filter((f) => f.uploaded_by_role !== 'kf' && f.category !== 'markup');
  const [busy, setBusy] = useState(false);

  async function startRevision() {
    setBusy(true);
    const next = revs.length ? Math.max(...revs.map((v) => v.rev_no)) + 1 : 0;
    const { error } = await db.from('dd_revisions').insert({ room_id: room.id, rev_no: next, kind: next === 0 ? 'initial' : 'revision', requested_by: dealer.id, requested_by_name: dealer.contact_name, deliverables: latest?.deliverables || 'pricing_and_drawings' });
    setBusy(false);
    if (error) alert(error.message); else reload();
  }
  async function setRoomStatus(status: string) { const { error } = await db.from('dd_rooms').update({ status }).eq('id', room.id); if (error) alert(error.message); else reload(); }
  async function onUpload(e: React.ChangeEvent<HTMLInputElement>, category: string) {
    const list = Array.from(e.target.files || []); e.target.value = '';
    if (!list.length) return;
    setBusy(true);
    try { for (const file of list) await uploadDeskFile({ jobId: b.job.id, roomId: room.id, category, file }); } catch (err: any) { alert(err.message); }
    setBusy(false); reload();
  }

  return (
    <div>
      <section style={card} aria-label="Room">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <h2 style={{ ...h2, marginBottom: 0 }}>{room.unit_label ? `${room.unit_label} · ` : ''}{room.name} <span style={{ ...small, fontFamily: 'inherit' }}>[{room.package_kind}]</span></h2>
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <Pill s={room.status} />
            {room.status === 'delivered' && !draft && <Btn kind="ghost" onClick={() => setRoomStatus('approved')}>Approve this room</Btn>}
            {room.status === 'approved' && <Btn kind="quiet" onClick={() => setRoomStatus('delivered')}>Reopen</Btn>}
          </div>
        </div>
      </section>

      <SpecSheet b={b} room={room} reload={reload} locked={room.status === 'approved'} />

      <section style={card} aria-label="Dealer drawings">
        <h2 style={h2}>Your drawings and appliance specs</h2>
        {!dealerFiles.length && <p style={small}>Nothing uploaded yet. Kitchen Finder needs a plan or elevation before the first request.</p>}
        {dealerFiles.map((f) => <FileRow key={f.id} f={f} />)}
        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.7rem', flexWrap: 'wrap' }}>
          <UploadBtn text="Add plan or elevation" busy={busy} onChange={(e) => onUpload(e, 'dealer_drawing')} />
          <UploadBtn text="Add appliance spec" busy={busy} onChange={(e) => onUpload(e, 'appliance_spec')} />
        </div>
      </section>

      {draft && <DraftEditor b={b} room={room} draft={draft} lastSent={latest} dealer={dealer} reload={reload} />}

      {!draft && room.status !== 'approved' && (
        <section style={card} aria-label="Next step">
          {latest?.status === 'sent'
            ? <p style={small}>Kitchen Finder has {revLabel(room, latest.rev_no)}. If something changed, tell them in the thread below rather than starting another request on top of this one.</p>
            : <Btn onClick={startRevision} disabled={busy}>{latest ? `Request changes (${revLabel(room, latest.rev_no + 1)})` : 'Start the first request'}</Btn>}
        </section>
      )}

      {sent.map((v, i) => <RevisionCard key={v.id} b={b} room={room} v={v} prev={sent[i + 1]} isAdmin={isAdmin} reload={reload} />)}

      <Thread b={b} room={room} reload={reload} />
    </div>
  );
}

function FileRow({ f }: { f: any }) {
  return (
    <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', padding: '0.35rem 0', borderTop: `1px solid ${C.line}`, flexWrap: 'wrap' }}>
      <button type="button" onClick={() => openDeskFile(f.file_path, f.file_name)} style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: C.copper, fontWeight: 600, cursor: 'pointer', textAlign: 'left', overflowWrap: 'anywhere' }}>{f.file_name}</button>
      <span style={small}>{f.category.replace(/_/g, ' ')} · {fmtSize(f.file_size)} · {f.uploaded_by_name || f.uploaded_by_role} · {fmtDate(f.uploaded_at)}</span>
    </div>
  );
}

function UploadBtn({ text, busy, onChange, multiple = true }: { text: string; busy?: boolean; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; multiple?: boolean }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', padding: '0.55rem 1rem', minHeight: 38, fontSize: '0.72rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', border: '1px solid #cfc7bd', borderRadius: 3, cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.5 : 1 }}>
      {busy ? 'Uploading…' : text}
      <input type="file" multiple={multiple} disabled={busy} onChange={onChange} accept=".pdf,.jpg,.jpeg,.png,.dwg,.dxf,.zip,.xlsx,.xls,.docx" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
    </label>
  );
}

function SpecSheet({ b, room, reload, locked }: { b: Bundle; room: any; reload: () => void; locked: boolean }) {
  const [edit, setEdit] = useState(!Object.keys(room.spec || {}).some((k) => !['catalogue_year', 'output_units'].includes(k) && room.spec[k]));
  const [f, setF] = useState<Record<string, string>>({ ...(room.spec || {}) });
  const [saving, setSaving] = useState(false);
  const others = b.rooms.filter((r) => r.id !== room.id && r.status !== 'approved');

  async function save() {
    setSaving(true);
    const clean: Record<string, string> = {};
    SPEC_FIELDS.forEach((s: any) => { const v = String(f[s.key] ?? '').trim(); if (v) clean[s.key] = v; });
    const { error } = await db.from('dd_rooms').update({ spec: clean }).eq('id', room.id);
    setSaving(false);
    if (error) alert(error.message); else { setEdit(false); reload(); }
  }
  async function copyToAll() {
    if (!confirm(`Copy this spec sheet to the other ${others.length} open room${others.length === 1 ? '' : 's'} on this job? Their current spec sheets are replaced.`)) return;
    const { error } = await db.from('dd_rooms').update({ spec: room.spec }).in('id', others.map((r) => r.id));
    if (error) alert(error.message); else reload();
  }

  return (
    <section style={card} aria-label="Spec sheet">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <h2 style={{ ...h2, marginBottom: 0 }}>Spec sheet <span style={{ ...small, fontFamily: 'inherit' }}>v{room.spec_version} · {fmtDate(room.spec_updated_at)}</span></h2>
        {!locked && !edit && <div style={{ display: 'flex', gap: '0.3rem' }}>{others.length > 0 && <Btn kind="quiet" onClick={copyToAll}>Copy to other rooms</Btn>}<Btn kind="ghost" onClick={() => { setF({ ...(room.spec || {}) }); setEdit(true); }}>Edit</Btn></div>}
      </div>
      <p style={{ ...small, margin: '0.3rem 0 0.8rem' }}>The one record Kitchen Finder draws and prices from. Every change is versioned and flagged in the next brief.</p>
      {edit && !locked ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0 1rem' }}>
            {SPEC_FIELDS.map((s: any) => (
              <div key={s.key} style={s.type === 'textarea' ? { gridColumn: '1 / -1' } : undefined}>
                <Field name={s.label + (s.required ? ' *' : '')}>
                  {s.type === 'select' ? (
                    <select style={input} value={f[s.key] || ''} onChange={(e) => setF({ ...f, [s.key]: e.target.value })}><option value="">Choose</option>{s.options.map((o: string) => <option key={o}>{o}</option>)}</select>
                  ) : s.type === 'textarea' ? (
                    <textarea style={{ ...input, minHeight: 84, lineHeight: 1.5 }} value={f[s.key] || ''} placeholder={s.placeholder} onChange={(e) => setF({ ...f, [s.key]: e.target.value })} />
                  ) : (
                    <input style={input} value={f[s.key] || ''} placeholder={s.placeholder} onChange={(e) => setF({ ...f, [s.key]: e.target.value })} />
                  )}
                </Field>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}><Btn onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save spec sheet'}</Btn><Btn kind="ghost" onClick={() => setEdit(false)}>Cancel</Btn></div>
        </>
      ) : (
        <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.55rem 1.25rem' }}>
          {SPEC_FIELDS.filter((s: any) => String(room.spec?.[s.key] ?? '').trim() || s.required).map((s: any) => (
            <div key={s.key} style={s.type === 'textarea' ? { gridColumn: '1 / -1' } : undefined}>
              <dt style={label}>{s.label}</dt>
              <dd style={{ fontSize: '0.92rem', color: room.spec?.[s.key] ? C.ink : C.red, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{room.spec?.[s.key] || 'Not set'}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function DraftEditor({ b, room, draft, lastSent, dealer, reload }: { b: Bundle; room: any; draft: any; lastSent?: any; dealer: Dealer; reload: () => void }) {
  const items = b.items.filter((it) => it.revision_id === draft.id);
  const blank = { elevation: '', position_no: '', action: 'other', instruction: '' };
  const [n, setN] = useState<any>(blank);
  const [markup, setMarkup] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const effective = { ...draft, kind: draft.kind === 'initial' ? 'initial' : draft.layout_changed ? 'new_package' : 'revision' };
  const cost = revisionCost(room, effective, b.settings);
  const findings = useMemo(() => preflight({ job: b.job, room, revision: effective, items, files: b.files, settings: b.settings, lastSentSpec: lastSent?.spec_snapshot || null }), [b, room, draft, items.length]);
  const errors = findings.filter((x: any) => x.level === 'error');

  async function patch(p: any) { const { error } = await db.from('dd_revisions').update(p).eq('id', draft.id); if (error) alert(error.message); else reload(); }
  async function addItem() {
    if (!n.instruction.trim()) return alert('Write what should change.');
    setBusy(true);
    try {
      let markupId = null;
      if (markup) markupId = (await uploadDeskFile({ jobId: b.job.id, roomId: room.id, revisionId: draft.id, category: 'markup', file: markup })).id;
      const { error } = await db.from('dd_change_items').insert({ revision_id: draft.id, seq: items.length + 1, elevation: n.elevation.trim(), position_no: n.position_no.trim(), action: n.action, instruction: n.instruction.trim(), markup_file_id: markupId });
      if (error) throw new Error(error.message);
      setN(blank); setMarkup(null);
    } catch (e: any) { alert(e.message); }
    setBusy(false); reload();
  }
  async function removeItem(id: string) { const { error } = await db.from('dd_change_items').delete().eq('id', id); if (error) alert(error.message); else reload(); }
  async function discard() { if (!confirm('Discard this draft and its change items?')) return; const { error } = await db.from('dd_revisions').delete().eq('id', draft.id); if (error) alert(error.message); else reload(); }
  async function send() {
    setBusy(true);
    try {
      const { data: { session } } = await db.auth.getSession();
      const res = await fetch('/.netlify/functions/dd-send-brief', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ revision_id: draft.id }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { alert(data.error || 'Could not send. Nothing was sent to Kitchen Finder.'); setBusy(false); reload(); return; }
      setResult(data);
    } catch { alert('Could not reach the server. Nothing was sent to Kitchen Finder.'); }
    setBusy(false);
  }

  if (result) return (
    <section style={{ ...card, borderLeft: `3px solid ${C.green}` }} aria-label="Sent">
      <h2 style={h2}>{revLabel(room, draft.rev_no)} is with Kitchen Finder</h2>
      <p style={{ fontSize: '0.92rem', marginBottom: '0.6rem' }}>{result.emailed ? 'The brief was emailed to Kitchen Finder with you copied.' : result.emailNote}</p>
      {!result.emailed && <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.6rem' }}>
        <Btn kind="ghost" onClick={() => navigator.clipboard.writeText(result.brief)}>Copy brief</Btn>
        <Btn kind="ghost" onClick={() => navigator.clipboard.writeText(result.link)}>Copy Kitchen Finder link</Btn>
      </div>}
      <pre style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 4, padding: '0.8rem', fontSize: '0.78rem', lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 320, overflow: 'auto' }}>{result.brief}</pre>
      <Btn onClick={() => { setResult(null); reload(); }} style={{ marginTop: '0.7rem' }}>Done</Btn>
    </section>
  );

  return (
    <section style={{ ...card, borderLeft: `3px solid ${C.copper}` }} aria-label="Draft request">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <h2 style={{ ...h2, marginBottom: 0 }}>{draft.kind === 'initial' ? 'First request' : 'Change request'} · {revLabel(room, draft.rev_no)}</h2>
        <Btn kind="quiet" onClick={discard}>Discard draft</Btn>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0 1rem', marginTop: '0.8rem' }}>
        <Field name="What Kitchen Finder should deliver">
          <select style={input} value={draft.deliverables} onChange={(e) => patch({ deliverables: e.target.value })}>{Object.entries(DELIVERABLES).map(([k, v]) => <option key={k} value={k}>{v as string}</option>)}</select>
        </Field>
        <Field name="One-line summary (optional)"><input style={input} defaultValue={draft.summary} placeholder="e.g. Peninsula replaces island" onBlur={(e) => { if (e.target.value !== draft.summary) patch({ summary: e.target.value.trim() }); }} /></Field>
      </div>

      {draft.kind !== 'initial' && (
        <>
          <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', fontSize: '0.9rem', margin: '0.2rem 0 0.9rem' }}>
            <input type="checkbox" checked={!!draft.layout_changed} onChange={(e) => patch({ layout_changed: e.target.checked, cost_approved_at: null, cost_approved_by: null })} style={{ marginTop: 3 }} />
            <span>The room itself changed (walls, openings, ceiling height or a new layout). <span style={small}>Kitchen Finder bills this as a new package.</span></span>
          </label>
          <span style={label}>Changes, one item each</span>
          {!items.length && <p style={{ ...small, marginBottom: '0.5rem' }}>No items yet. Use the elevation and position numbers printed on Kitchen Finder's last drawing.</p>}
          {items.map((it, i) => (
            <div key={it.id} style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0,1fr) auto', gap: '0.6rem', padding: '0.5rem 0', borderTop: `1px solid ${C.line}`, alignItems: 'start' }}>
              <span style={{ fontWeight: 700, color: C.copper }}>{i + 1}</span>
              <span>
                <span style={{ ...small, display: 'block' }}>{[it.elevation && `Elevation ${it.elevation}`, it.position_no && `Pos ${it.position_no}`, it.markup_file_id && 'markup attached'].filter(Boolean).join(' · ') || 'No location yet'} · {it.action}</span>
                <span style={{ fontSize: '0.92rem', overflowWrap: 'anywhere' }}>{it.instruction}</span>
              </span>
              <Btn kind="quiet" onClick={() => removeItem(it.id)} aria-label={`Remove change ${i + 1}`}>Remove</Btn>
            </div>
          ))}
          <div style={{ background: C.bg, borderRadius: 4, padding: '0.75rem', marginTop: '0.5rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0 0.6rem' }}>
              <Field name="Elevation"><input style={input} value={n.elevation} onChange={(e) => setN({ ...n, elevation: e.target.value })} placeholder="e.g. 1" /></Field>
              <Field name="Position no."><input style={input} value={n.position_no} onChange={(e) => setN({ ...n, position_no: e.target.value })} placeholder="e.g. 38" /></Field>
              <Field name="Type"><select style={input} value={n.action} onChange={(e) => setN({ ...n, action: e.target.value })}>{ACTIONS.map((a: string) => <option key={a}>{a}</option>)}</select></Field>
            </div>
            <Field name="What should change"><textarea style={{ ...input, minHeight: 64, lineHeight: 1.5 }} value={n.instruction} onChange={(e) => setN({ ...n, instruction: e.target.value })} placeholder="One change only. Say the unit, the size and the result you want." /></Field>
            <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ fontSize: '0.82rem', color: C.text }}>Marked-up drawing (optional) <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setMarkup(e.target.files?.[0] || null)} /></label>
              <Btn kind="ghost" onClick={addItem} disabled={busy}>Add change</Btn>
            </div>
          </div>
        </>
      )}

      <div style={{ marginTop: '1rem' }}>
        <span style={label}>Pre-flight check</span>
        <p style={{ ...small, marginBottom: '0.3rem' }}>Not sure Pronorm makes it? <a href={`/dealer-portal/expert?room=${room.id}`} target="_blank" rel="noopener" style={{ color: C.copper }}>Ask the Kitchen Expert</a> before you send. It opens in a new tab, so your draft stays here.</p>
        {!findings.length && <p style={{ ...small, color: C.green }}>Clear. Nothing to fix.</p>}
        {findings.map((x: any, i: number) => (
          <div key={i} style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start', padding: '0.3rem 0' }}><Pill s={x.level} /><span style={{ fontSize: '0.88rem', lineHeight: 1.45 }}>{x.message}</span></div>
        ))}
      </div>

      <div style={{ marginTop: '0.9rem', padding: '0.75rem', border: `1px solid ${cost.billable ? '#e6c98a' : C.line}`, borderRadius: 4, background: cost.billable ? '#fffaf0' : 'transparent' }}>
        <span style={label}>Kitchen Finder cost</span>
        <p style={{ fontSize: '0.92rem' }}><strong>{cost.unit}.</strong> {cost.why}.</p>
        {cost.billable && (
          <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', fontSize: '0.9rem', marginTop: '0.5rem' }}>
            <input type="checkbox" checked={!!draft.cost_approved_at} onChange={(e) => patch(e.target.checked ? { cost_approved_at: new Date().toISOString(), cost_approved_by: dealer.id } : { cost_approved_at: null, cost_approved_by: null })} style={{ marginTop: 3 }} />
            <span>I approve this charge, billed by Kitchen Finder to {b.dealerRow?.company_name || 'the dealer'}.</span>
          </label>
        )}
      </div>

      <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '1rem' }}>
        <Btn onClick={send} disabled={busy || errors.length > 0}>{busy ? 'Sending…' : 'Send to Kitchen Finder'}</Btn>
        {errors.length > 0 && <span style={{ ...small, color: C.red }}>{errors.length} thing{errors.length === 1 ? '' : 's'} to fix first.</span>}
      </div>
    </section>
  );
}

function RevisionCard({ b, room, v, prev, isAdmin, reload }: { b: Bundle; room: any; v: any; prev?: any; isAdmin: boolean; reload: () => void }) {
  const items = b.items.filter((it) => it.revision_id === v.id);
  const kfFiles = b.files.filter((f) => f.revision_id === v.id && f.uploaded_by_role !== 'dealer');
  const markups = b.files.filter((f) => f.revision_id === v.id && f.category === 'markup');
  const showList = isAdmin || b.settings.show_list_to_dealer;
  const delta = v.list_total != null && prev?.list_total > 0 && prev.list_currency === v.list_currency ? ((v.list_total - prev.list_total) / prev.list_total) * 100 : null;
  const [open, setOpen] = useState(v.status !== 'superseded');
  const [d, setD] = useState({ total: '', currency: 'GBP', year: String(b.settings.default_catalogue_year || 2027), notes: '', pkg: room.kf_package_no || '' });
  const [busy, setBusy] = useState(false);

  async function confirmItem(id: string, ok: boolean) { const { error } = await db.from('dd_change_items').update({ dealer_confirmed: ok }).eq('id', id); if (error) alert(error.message); else reload(); }
  async function adminUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const list = Array.from(e.target.files || []); e.target.value = ''; if (!list.length) return;
    setBusy(true);
    try { for (const file of list) await uploadDeskFile({ jobId: b.job.id, roomId: room.id, revisionId: v.id, category: /\.pdf$/i.test(file.name) ? 'kf_elevations' : 'kf_package', file }); } catch (err: any) { alert(err.message); }
    setBusy(false); reload();
  }
  async function adminDeliver() {
    const year = parseInt(d.year, 10);
    if (!year) return alert('Give the catalogue year Kitchen Finder priced from.');
    if (d.total !== '' && !/^[A-Za-z]{3}$/.test(d.currency)) return alert('Give the currency of the list total.');
    setBusy(true);
    if (d.pkg.trim() && d.pkg.trim() !== room.kf_package_no) await db.from('dd_rooms').update({ kf_package_no: d.pkg.trim() }).eq('id', room.id);
    const { error } = await db.from('dd_revisions').update({ status: 'delivered', delivered_at: new Date().toISOString(), list_total: d.total === '' ? null : Number(d.total), list_currency: d.total === '' ? '' : d.currency.toUpperCase(), catalogue_year: year, kf_notes: d.notes.trim() }).eq('id', v.id);
    setBusy(false);
    if (error) alert(error.message); else reload();
  }

  return (
    <section style={{ ...card, opacity: v.status === 'superseded' ? 0.85 : 1 }} aria-label={`Revision ${revLabel(room, v.rev_no)}`}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: 'inherit', textAlign: 'left' }}>
        <span style={{ ...h2, marginBottom: 0 }}>{revLabel(room, v.rev_no)} <span style={{ ...small, fontFamily: 'inherit' }}>{v.kind === 'initial' ? 'first package' : v.kind === 'new_package' ? 'new package' : 'revision'} · sent {fmtDateTime(v.sent_at)}{v.requested_by_name ? ` by ${v.requested_by_name}` : ''}</span></span>
        <Pill s={v.status} />
      </button>
      {open && (
        <div style={{ marginTop: '0.8rem' }}>
          {v.summary && <p style={{ fontSize: '0.92rem', marginBottom: '0.6rem' }}>{v.summary}</p>}
          {items.map((it, i) => (
            <div key={it.id} style={{ padding: '0.55rem 0', borderTop: `1px solid ${C.line}` }}>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <strong style={{ color: C.copper }}>{i + 1}</strong>
                <span style={small}>{[it.elevation && `Elevation ${it.elevation}`, it.position_no && `Pos ${it.position_no}`].filter(Boolean).join(' · ') || 'see markup'} · {it.action}</span>
                {it.kf_status !== 'open' ? <Pill s={it.kf_status} /> : <span style={small}>awaiting Kitchen Finder</span>}
              </div>
              <p style={{ fontSize: '0.92rem', margin: '0.2rem 0', overflowWrap: 'anywhere' }}>{it.instruction}</p>
              {it.kf_reply && <p style={{ fontSize: '0.88rem', background: C.bg, padding: '0.45rem 0.6rem', borderRadius: 4, overflowWrap: 'anywhere' }}><strong>Kitchen Finder:</strong> {it.kf_reply}</p>}
              {v.status === 'delivered' && it.kf_status === 'done' && (
                <label style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center', fontSize: '0.84rem', marginTop: '0.25rem' }}><input type="checkbox" checked={it.dealer_confirmed} onChange={(e) => confirmItem(it.id, e.target.checked)} /> Drawn the way I asked</label>
              )}
            </div>
          ))}
          {markups.length > 0 && <div style={{ marginTop: '0.4rem' }}>{markups.map((f) => <FileRow key={f.id} f={f} />)}</div>}

          {v.status !== 'sent' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.6rem 1rem', marginTop: '0.8rem', paddingTop: '0.8rem', borderTop: `1px solid ${C.line}` }}>
              {showList && v.list_total != null && (
                <div><span style={label}>Pronorm list total (not your price)</span><span style={{ fontSize: '1.05rem', color: C.ink }}>{money(v.list_total, v.list_currency)}</span>{delta !== null && Math.abs(delta) >= 0.05 && <span style={{ marginLeft: '0.45rem', fontSize: '0.84rem', fontWeight: 700, color: delta > 0 ? C.red : C.green }}>{delta > 0 ? '+' : ''}{delta.toFixed(1)}% vs {revLabel(room, prev.rev_no)}</span>}</div>
              )}
              <div><span style={label}>Catalogue priced from</span><span style={{ fontSize: '1.05rem', color: prev?.catalogue_year && prev.catalogue_year !== v.catalogue_year ? C.red : C.ink }}>{v.catalogue_year || 'Not stated'}{prev?.catalogue_year && prev.catalogue_year !== v.catalogue_year ? ` (was ${prev.catalogue_year})` : ''}</span></div>
              <div><span style={label}>Delivered</span><span style={{ fontSize: '0.95rem' }}>{fmtDateTime(v.delivered_at)}</span></div>
            </div>
          )}
          {v.kf_notes && <p style={{ fontSize: '0.9rem', marginTop: '0.7rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><strong>Kitchen Finder's notes:</strong> {v.kf_notes}</p>}
          {kfFiles.length > 0 && <div style={{ marginTop: '0.6rem' }}><span style={label}>Package files</span>{kfFiles.map((f) => <FileRow key={f.id} f={f} />)}</div>}

          {isAdmin && v.status === 'sent' && (
            <div style={{ marginTop: '0.9rem', padding: '0.75rem', background: C.bg, borderRadius: 4 }}>
              <span style={label}>Kitchen Finder replied by email? Record it here</span>
              <div style={{ margin: '0.4rem 0 0.7rem' }}><UploadBtn text="Upload their package" busy={busy} onChange={adminUpload} /></div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0 0.6rem' }}>
                <Field name="Package no."><input style={input} value={d.pkg} onChange={(e) => setD({ ...d, pkg: e.target.value })} placeholder="e.g. 11407" /></Field>
                <Field name="List total"><input style={input} inputMode="decimal" value={d.total} onChange={(e) => setD({ ...d, total: e.target.value })} /></Field>
                <Field name="Currency"><input style={input} value={d.currency} maxLength={3} onChange={(e) => setD({ ...d, currency: e.target.value })} /></Field>
                <Field name="Catalogue year"><input style={input} inputMode="numeric" value={d.year} onChange={(e) => setD({ ...d, year: e.target.value })} /></Field>
              </div>
              <Field name="Their notes"><textarea style={{ ...input, minHeight: 64 }} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} /></Field>
              <Btn onClick={adminDeliver} disabled={busy}>Mark delivered</Btn>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Thread({ b, room, reload }: { b: Bundle; room: any; reload: () => void }) {
  const msgs = b.messages.filter((m) => !m.room_id || m.room_id === room.id);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const who: Record<string, string> = { dealer: C.ink, kf: '#5b3d8f', admin: C.copper, system: C.mute };
  async function post() {
    if (!text.trim()) return;
    setBusy(true);
    const { error } = await db.from('dd_messages').insert({ job_id: b.job.id, room_id: room.id, body: text.trim() });
    setBusy(false);
    if (error) alert(error.message); else { setText(''); reload(); }
  }
  return (
    <section style={card} aria-label="Thread">
      <h2 style={h2}>Thread</h2>
      <p style={{ ...small, marginBottom: '0.6rem' }}>The dealer, Kitchen Finder and Pronorm USA all read this. Questions here, changes as itemized requests above.</p>
      {!msgs.length && <p style={small}>No messages yet.</p>}
      {msgs.map((m) => (
        <div key={m.id} style={{ padding: '0.55rem 0', borderTop: `1px solid ${C.line}` }}>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '0.86rem', color: who[m.author_role] || C.ink }}>{m.author_role === 'kf' ? `${m.author_name} · Kitchen Finder` : m.author_name || m.author_role}</strong>
            <span style={small}>{fmtDateTime(m.created_at)}{m.via === 'email' ? ' · by email' : ''}</span>
          </div>
          <p style={{ fontSize: m.author_role === 'system' ? '0.8rem' : '0.92rem', color: m.author_role === 'system' ? C.text : C.ink, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', marginTop: '0.15rem', maxHeight: m.author_role === 'system' ? 180 : undefined, overflow: m.author_role === 'system' ? 'auto' : undefined, fontFamily: m.author_role === 'system' ? 'ui-monospace, Menlo, Consolas, monospace' : 'inherit' }}>{m.body}</p>
        </div>
      ))}
      <div style={{ marginTop: '0.7rem' }}>
        <textarea aria-label="Message" style={{ ...input, minHeight: 70, lineHeight: 1.5 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={`Message about ${room.name}`} />
        <Btn onClick={post} disabled={busy || !text.trim()} style={{ marginTop: '0.4rem' }}>{busy ? 'Posting…' : 'Post'}</Btn>
      </div>
    </section>
  );
}
