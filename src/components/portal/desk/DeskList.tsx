import React, { useEffect, useMemo, useState } from 'react';
import type { Dealer } from '../../../lib/types';
import { ALERT_LABELS, ROOM_TYPES, hoursUntil } from '../../../lib/design-desk-core.js';
import { db, C, card, h1, h2, input, small, Btn, Field, Pill, fmtDate, fmtDateTime, fromLocalInput, deskPath } from './deskUi';

interface Props { dealer: Dealer; isAdmin: boolean; onNavigate: (p: string) => void; showNew?: boolean }

const guessType = (name: string) => {
  const n = name.toLowerCase();
  if (n.includes('kitchen')) return 'kitchen';
  if (n.includes('bath') || n.includes('powder')) return 'bath';
  for (const t of ROOM_TYPES) if (n.includes(t)) return t;
  if (n.includes('wet bar')) return 'bar';
  return 'other';
};

export default function DeskList({ dealer, isAdmin, onNavigate, showNew }: Props) {
  const [jobs, setJobs] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [dealers, setDealers] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showSettings, setShowSettings] = useState(false);

  async function load() {
    setLoading(true); setError('');
    const [j, r, a, s, d] = await Promise.all([
      db.from('dd_jobs').select('*').order('updated_at', { ascending: false }),
      db.from('dd_rooms').select('id, job_id, name, unit_label, status'),
      db.from('dd_events').select('*').eq('severity', 'alert').is('acknowledged_at', null).order('created_at', { ascending: false }).limit(100),
      db.from('dd_settings').select('*').limit(1).maybeSingle(),
      isAdmin ? db.from('dealers').select('id, company_name, contact_name, role, parent_dealer_id') : Promise.resolve({ data: [] }),
    ]);
    if (j.error) setError(j.error.message);
    setJobs(j.data || []); setRooms(r.data || []); setAlerts(a.data || []); setSettings(s.data || null); setDealers(d.data || []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  const dealerName = (id: string) => dealers.find((x) => x.id === id)?.company_name || (id === dealer.id ? dealer.company_name : '');
  const roomsByJob = useMemo(() => rooms.reduce((m: Record<string, any[]>, r) => { (m[r.job_id] ||= []).push(r); return m; }, {}), [rooms]);
  const alertsByJob = useMemo(() => alerts.reduce((m: Record<string, number>, a) => { m[a.job_id] = (m[a.job_id] || 0) + 1; return m; }, {}), [alerts]);

  async function ack(id: string) {
    const { error: e } = await db.from('dd_events').update({ acknowledged_at: new Date().toISOString(), acknowledged_by: dealer.id }).eq('id', id);
    if (e) alert(e.message); else setAlerts((x) => x.filter((a) => a.id !== id));
  }

  const describe = (a: any) => {
    const d = a.detail || {};
    if (a.type === 'price_change') return `${d.pct > 0 ? '+' : ''}${d.pct}% (${d.currency} ${Number(d.from).toLocaleString()} to ${Number(d.to).toLocaleString()})`;
    if (a.type === 'catalogue_change' || a.type === 'currency_change') return `${d.from} to ${d.to}`;
    if (a.type === 'kf_cannot' || a.type === 'kf_question') return `Item ${d.seq}${d.position_no ? `, pos ${d.position_no}` : ''}: ${d.reply || ''}`;
    if (a.type === 'third_revision' || a.type === 'new_package') return `Revision .${String(d.rev_no ?? '').padStart(2, '0')}`;
    return '';
  };

  if (showNew) return <NewJob dealer={dealer} isAdmin={isAdmin} dealers={dealers} settings={settings} onNavigate={onNavigate} />;

  return (
    <div style={{ maxWidth: 1100 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
        <div>
          <h1 style={h1}>Design Desk</h1>
          <p style={{ ...small, marginTop: '0.3rem' }}>{isAdmin ? 'Dealers and Kitchen Finder work here directly. You watch, and step in on alerts.' : 'Work with Kitchen Finder directly. Pronorm USA sees everything and locks your quote.'}</p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {isAdmin && <Btn kind="ghost" onClick={() => setShowSettings((v) => !v)}>{showSettings ? 'Close settings' : 'Settings'}</Btn>}
          <Btn onClick={() => onNavigate(deskPath({ new: '1' }))}>New job</Btn>
        </div>
      </div>

      {error && <div style={{ ...card, borderColor: C.red, color: C.red }}>{error}</div>}
      {isAdmin && showSettings && settings && <Settings settings={settings} onSaved={(s) => { setSettings(s); setShowSettings(false); }} />}

      {isAdmin && (
        <section style={card} aria-label="Open alerts">
          <h2 style={h2}>Needs your eye {alerts.length ? `(${alerts.length})` : ''}</h2>
          {!alerts.length && <p style={small}>Nothing. Alerts appear for a price change over {settings?.price_jump_pct ?? 5}%, a catalogue or currency change, a third revision, a new billable package, an item Kitchen Finder cannot do, or a quote request.</p>}
          {alerts.map((a) => {
            const job = jobs.find((j) => j.id === a.job_id); const room = rooms.find((r) => r.id === a.room_id);
            return (
              <div key={a.id} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', padding: '0.55rem 0', borderTop: `1px solid ${C.line}`, flexWrap: 'wrap' }}>
                <Pill s="warning" text={(ALERT_LABELS as any)[a.type] || a.type} />
                <button type="button" onClick={() => onNavigate(deskPath({ job: a.job_id, room: a.room_id || undefined }))} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: 'inherit', color: C.ink, fontWeight: 600, textAlign: 'left' }}>
                  {job?.name || 'Job'}{room ? ` · ${room.unit_label ? room.unit_label + ' ' : ''}${room.name}` : ''}
                </button>
                <span style={{ ...small, flex: 1, minWidth: 160 }}>{describe(a)}</span>
                <span style={small}>{fmtDateTime(a.created_at)}</span>
                <Btn kind="quiet" onClick={() => ack(a.id)}>Seen</Btn>
              </div>
            );
          })}
        </section>
      )}

      <section style={card} aria-label="Jobs">
        <h2 style={h2}>Jobs</h2>
        {loading && <p style={small}>Loading…</p>}
        {!loading && !jobs.length && <p style={small}>No jobs yet. Start one with “New job”: one job per project, one room per Kitchen Finder package.</p>}
        {jobs.map((j) => {
          const rs = roomsByJob[j.id] || []; const h = hoursUntil(j.deadline_at);
          const withKf = rs.filter((r) => r.status === 'with_kf').length; const toReview = rs.filter((r) => r.status === 'delivered').length;
          return (
            <button key={j.id} type="button" onClick={() => onNavigate(deskPath({ job: j.id }))}
              style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: '0.75rem', width: '100%', textAlign: 'left', padding: '0.8rem 0', background: 'none', border: 'none', borderTop: `1px solid ${C.line}`, cursor: 'pointer', font: 'inherit' }}>
              <span>
                <span style={{ display: 'block', fontWeight: 600, color: C.ink }}>{j.name}</span>
                <span style={small}>{[isAdmin && dealerName(j.dealer_id), j.client_name, j.site_city, `${rs.length} room${rs.length === 1 ? '' : 's'}`, withKf && `${withKf} with Kitchen Finder`, toReview && `${toReview} to review`].filter(Boolean).join(' · ')}</span>
              </span>
              <span style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {alertsByJob[j.id] ? <Pill s="warning" text={`${alertsByJob[j.id]} alert${alertsByJob[j.id] === 1 ? '' : 's'}`} /> : null}
                {h !== null && h < 48 && j.status === 'open' ? <Pill s="error" text={h < 0 ? 'Deadline passed' : `Due in ${Math.max(1, Math.round(h))}h`} /> : j.deadline_at ? <span style={small}>Due {fmtDate(j.deadline_at)}</span> : null}
                <Pill s={j.status} />
              </span>
            </button>
          );
        })}
      </section>
    </div>
  );
}

function Settings({ settings, onSaved }: { settings: any; onSaved: (s: any) => void }) {
  const [f, setF] = useState({ ...settings, tall: (settings.tall_widths_mm || []).join(', '), base: (settings.base_widths_mm || []).join(', '), wall: (settings.wall_widths_mm || []).join(', ') });
  const [saving, setSaving] = useState(false);
  const nums = (s: string) => s.split(/[,\s]+/).map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n) && n > 0);
  async function save() {
    setSaving(true);
    const patch = {
      kf_email: f.kf_email.trim(), kf_cc: f.kf_cc.trim(), alert_emails: f.alert_emails.trim(), price_jump_pct: Number(f.price_jump_pct) || 5,
      free_revisions_per_package: Math.max(0, parseInt(f.free_revisions_per_package, 10) || 0), default_catalogue_year: parseInt(f.default_catalogue_year, 10) || 2027,
      tall_widths_mm: nums(f.tall), base_widths_mm: nums(f.base), wall_widths_mm: nums(f.wall), show_list_to_dealer: !!f.show_list_to_dealer,
    };
    const { data, error } = await db.from('dd_settings').update(patch).eq('id', true).select().single();
    setSaving(false);
    if (error) alert(error.message); else onSaved(data);
  }
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <section style={{ ...card, borderLeft: `3px solid ${C.copper}` }} aria-label="Design Desk settings">
      <h2 style={h2}>Settings</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0 1rem' }}>
        <Field name="Kitchen Finder email" hint="Blank means nothing is emailed: the brief and link are shown to pass on by hand."><input style={input} value={f.kf_email} onChange={set('kf_email')} placeholder="Leave blank until you are ready" /></Field>
        <Field name="Copy on every brief" hint="Comma-separated. The dealer and requester are always copied."><input style={input} value={f.kf_cc} onChange={set('kf_cc')} /></Field>
        <Field name="Alert a price change over (%)"><input style={input} inputMode="decimal" value={f.price_jump_pct} onChange={set('price_jump_pct')} /></Field>
        <Field name="Revisions included per package"><input style={input} inputMode="numeric" value={f.free_revisions_per_package} onChange={set('free_revisions_per_package')} /></Field>
        <Field name="Standard tall widths (mm)" hint="From Kitchen Finder's note of Nov 18. Confirm with Rob."><input style={input} value={f.tall} onChange={set('tall')} /></Field>
        <Field name="Default catalogue year"><input style={input} inputMode="numeric" value={f.default_catalogue_year} onChange={set('default_catalogue_year')} /></Field>
      </div>
      <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', margin: '0.25rem 0 0.9rem', fontSize: '0.88rem' }}>
        <input type="checkbox" checked={!!f.show_list_to_dealer} onChange={set('show_list_to_dealer')} /> Show Kitchen Finder's list total to dealers (labelled as list, not their price)
      </label>
      <Btn onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</Btn>
    </section>
  );
}

function NewJob({ dealer, isAdmin, dealers, settings, onNavigate }: { dealer: Dealer; isAdmin: boolean; dealers: any[]; settings: any; onNavigate: (p: string) => void }) {
  const [f, setF] = useState({ name: '', client_name: '', site_city: '', deadline: '', deadline_note: '', dealer_id: isAdmin ? '' : dealer.id, rooms: 'Kitchen' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const dealerOptions = dealers.filter((d) => d.role === 'dealer').sort((a, b) => a.company_name.localeCompare(b.company_name));
  const roomLines = f.rooms.split('\n').map((l) => l.trim()).filter(Boolean);

  async function create() {
    setErr('');
    if (!f.name.trim()) return setErr('Give the job a name.');
    if (!f.dealer_id) return setErr('Choose the dealer.');
    if (!roomLines.length) return setErr('List at least one room.');
    setBusy(true);
    const job = await db.from('dd_jobs').insert({ dealer_id: f.dealer_id, created_by: dealer.id, name: f.name.trim(), client_name: f.client_name.trim(), site_city: f.site_city.trim(), deadline_at: fromLocalInput(f.deadline), deadline_note: f.deadline_note.trim() }).select().single();
    if (job.error) { setBusy(false); return setErr(job.error.message); }
    const spec = { catalogue_year: String(settings?.default_catalogue_year || 2027), output_units: 'Metric' };
    const rows = roomLines.map((line, i) => {
      const [unit, name] = line.includes('/') ? line.split('/').map((s) => s.trim()) : ['', line];
      const type = guessType(name);
      return { job_id: job.data.id, name, unit_label: unit, room_type: type, package_kind: type === 'kitchen' ? 'KD' : 'OD', spec, sort: i };
    });
    const r = await db.from('dd_rooms').insert(rows);
    setBusy(false);
    if (r.error) return setErr(`The job was created but rooms failed: ${r.error.message}`);
    onNavigate(deskPath({ job: job.data.id }));
  }

  return (
    <div style={{ maxWidth: 720 }}>
      <Btn kind="quiet" onClick={() => onNavigate(deskPath())} style={{ paddingLeft: 0 }}>← Design Desk</Btn>
      <h1 style={{ ...h1, margin: '0.4rem 0 1rem' }}>New job</h1>
      <div style={card}>
        {isAdmin && (
          <Field name="Dealer"><select style={input} value={f.dealer_id} onChange={set('dealer_id')}><option value="">Choose a dealer</option>{dealerOptions.map((d) => <option key={d.id} value={d.id}>{d.company_name} ({d.contact_name})</option>)}</select></Field>
        )}
        <Field name="Job name"><input style={input} value={f.name} onChange={set('name')} placeholder="e.g. 17th St Boulder" /></Field>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0 1rem' }}>
          <Field name="Client"><input style={input} value={f.client_name} onChange={set('client_name')} /></Field>
          <Field name="City"><input style={input} value={f.site_city} onChange={set('site_city')} /></Field>
          <Field name="Client deadline" hint="The meeting or order date you are working to."><input style={input} type="datetime-local" value={f.deadline} onChange={set('deadline')} /></Field>
          <Field name="Deadline note"><input style={input} value={f.deadline_note} onChange={set('deadline_note')} placeholder="e.g. final client meeting" /></Field>
        </div>
        <Field name="Rooms, one per line" hint={'Each room is one Kitchen Finder package. For multi-unit jobs write "Unit 1736 / Kitchen".'}>
          <textarea style={{ ...input, minHeight: 130, lineHeight: 1.5 }} value={f.rooms} onChange={set('rooms')} />
        </Field>
        <p style={{ ...small, marginBottom: '0.9rem' }}>{roomLines.length} room{roomLines.length === 1 ? '' : 's'}. You set the spec sheet once and copy it to the rest.</p>
        {err && <p role="alert" style={{ color: C.red, fontSize: '0.88rem', marginBottom: '0.75rem' }}>{err}</p>}
        <Btn onClick={create} disabled={busy}>{busy ? 'Creating…' : 'Create job'}</Btn>
      </div>
    </div>
  );
}
