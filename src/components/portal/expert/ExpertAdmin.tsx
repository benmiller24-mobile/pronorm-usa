import React, { useCallback, useEffect, useMemo, useState } from 'react';
import FileLink from '../FileLink';
import { db, C, card, h2, input, label, small, Btn, Field, fmtDate } from '../desk/deskUi';
import { AnswerText, Sources, Tag, callExpert, LINES, QCOLS, type Question } from './Expert';

interface Answer {
  id: string; question: string; answer: string; product_lines: string[]; source_label: string; confirmed_on: string | null;
  origin: string; status: 'pending' | 'approved' | 'retired'; admin_note: string | null; updated_at: string;
}
interface Settings { expert_email: string; reply_to_email: string; expert_label: string; model: string; dealers_enabled: boolean; daily_limit: number }
interface Knowledge { built: string; counts: { passages: number; catalog_items: number; special_constructions: number }; sources: { key: string; title: string; year: number | null; pages: number; passages: number; url: string | null; applies_to?: string; retired?: boolean }[];
  item_list?: { base_year: number | null; checked_against?: number; changes?: Record<string, { kept: number; gone: number; new: number; unchecked: number }> } }

const ACOLS = 'id, question, answer, product_lines, source_label, confirmed_on, origin, status, admin_note, updated_at';
const MODEL_NAMES: [string, string][] = [['claude-haiku-5-5', 'Fastest, lowest cost'], ['claude-sonnet-5-5', 'Balanced (recommended)'], ['claude-opus-5-5', 'Most careful, highest cost']];

function LinePicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.6rem' }}>
      {LINES.map(([v, n]) => (
        <label key={v} style={{ fontSize: '0.85rem', color: C.text, display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }}>
          <input type="checkbox" checked={value.includes(v)} onChange={(e) => onChange(e.target.checked ? [...value, v] : value.filter((x) => x !== v))} />{n}
        </label>
      ))}
    </div>
  );
}

/** Record Pronorm's reply to one question and (by default) save it as a confirmed answer. */
function ReplyForm({ q, onDone }: { q: Question; onDone: () => void }) {
  const [answer, setAnswer] = useState('');
  const [question, setQuestion] = useState(q.question.replace(/\s+/g, ' ').slice(0, 500));
  const [lines, setLines] = useState<string[]>(q.context?.line ? [q.context.line] : []);
  const [save, setSave] = useState(true);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const submit = async () => {
    setBusy(true); setMsg('');
    try {
      const res = await callExpert('kx-action', { action: 'expert_answer', id: q.id, answer, question, product_lines: lines, save, notify });
      if (notify && !res.emailed && res.note) { setMsg(`Saved. The dealer was not emailed: ${res.note}`); setTimeout(onDone, 2500); } else onDone();
    } catch (e: any) { setMsg(e.message || 'That did not work.'); } finally { setBusy(false); }
  };
  return (
    <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: `1px solid ${C.line}` }}>
      <Field name="Pronorm's answer" hint="Paste or write the confirmed answer. Sizes in mm and inches. No prices.">
        <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} rows={4} maxLength={4000} style={{ ...input, resize: 'vertical' }} />
      </Field>
      <label style={{ fontSize: '0.88rem', color: C.text, display: 'flex', gap: '0.4rem', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
        <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} style={{ marginTop: 3 }} />
        <span>Save as a confirmed answer, so the Expert answers this itself next time</span>
      </label>
      {save && (
        <>
          <Field name="Question as it should be saved" hint="Take out client and job names. Keep the product line and unit type in.">
            <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} style={input} />
          </Field>
          <span style={label}>Applies to</span>
          <LinePicker value={lines} onChange={setLines} />
        </>
      )}
      <label style={{ fontSize: '0.88rem', color: C.text, display: 'flex', gap: '0.4rem', alignItems: 'flex-start', marginBottom: '0.6rem' }}>
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} style={{ marginTop: 3 }} />
        <span>Email the answer to {q.asker_name || 'the person who asked'}{q.asker_company ? ` at ${q.asker_company}` : ''}</span>
      </label>
      <Btn disabled={busy || answer.trim().length < 5} onClick={submit}>{busy ? 'Saving…' : notify ? 'Save and email the dealer' : 'Save answer'}</Btn>
      {msg && <p role="alert" style={{ ...small, color: C.red, marginTop: '0.4rem' }}>{msg}</p>}
    </div>
  );
}

function QuestionCard({ q, onDone, onOpenThread }: { q: Question; onDone: () => void; onOpenThread: (t: string) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const dismiss = async () => { setBusy(true); try { await callExpert('kx-action', { action: 'dismiss', id: q.id }); onDone(); } finally { setBusy(false); } };
  return (
    <div style={card}>
      <p style={{ ...small, marginBottom: '0.3rem' }}>{[q.asker_name, q.asker_company].filter(Boolean).join(', ') || 'Pronorm USA'} · {fmtDate(q.escalated_at || q.created_at)}{q.context?.line ? ` · ${q.context.line}` : ''}</p>
      <p style={{ fontSize: '0.98rem', color: C.ink, margin: '0 0 0.5rem', overflowWrap: 'anywhere' }}>{q.question}</p>
      {q.escalation_note && <p style={{ fontSize: '0.86rem', color: C.text, margin: '0 0 0.5rem' }}><strong>Dealer's note:</strong> {q.escalation_note}</p>}
      {q.feedback === -1 && <p style={{ fontSize: '0.86rem', color: C.red, margin: '0 0 0.5rem' }}><strong>Marked wrong.</strong> {q.feedback_note || ''}</p>}
      <details style={{ marginBottom: '0.5rem' }}>
        <summary style={{ cursor: 'pointer', fontSize: '0.82rem', color: C.copper }}>What the Expert answered</summary>
        <div style={{ marginTop: '0.5rem' }}>
          <AnswerText text={q.answer || q.error || 'No answer.'} />
          {q.missing && <p style={{ fontSize: '0.86rem', color: C.amber }}>Still to confirm: {q.missing}</p>}
          <Sources items={q.citations} />
        </div>
      </details>
      {q.escalation === 'requested' && <p style={{ ...small, marginBottom: '0.5rem' }}>{q.escalation_emailed ? 'Emailed to your Pronorm contact.' : 'Not emailed to anyone: no Pronorm address is set in Settings. Forward it yourself, then record the reply here.'}</p>}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <Btn onClick={() => setOpen(!open)}>{open ? 'Close' : 'Record the answer'}</Btn>
        <Btn kind="ghost" onClick={() => onOpenThread(q.thread_id)}>Open conversation</Btn>
        <Btn kind="quiet" disabled={busy} onClick={dismiss}>No answer needed</Btn>
      </div>
      {open && <ReplyForm q={q} onDone={onDone} />}
    </div>
  );
}

function AnswerEditor({ a, onSaved, onCancel }: { a: Partial<Answer>; onSaved: () => void; onCancel?: () => void }) {
  const [question, setQuestion] = useState(a.question || '');
  const [answer, setAnswer] = useState(a.answer || '');
  const [lines, setLines] = useState<string[]>(a.product_lines || []);
  const [source, setSource] = useState(a.source_label || 'Pronorm export team');
  const [date, setDate] = useState(a.confirmed_on || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const save = async (status: Answer['status']) => {
    if (question.trim().length < 5 || answer.trim().length < 5) { setMsg('Both the question and the answer need at least a few words.'); return; }
    setBusy(true); setMsg('');
    const row = { question, answer, product_lines: lines, source_label: source.trim() || 'Pronorm export team', confirmed_on: date || null, status };
    const res = a.id ? await db.from('kx_answers').update(row).eq('id', a.id) : await db.from('kx_answers').insert({ ...row, origin: 'manual' });
    setBusy(false);
    if (res.error) { setMsg('Not saved. Check the fields and try again.'); return; }
    onSaved();
  };
  return (
    <div>
      <Field name="Question"><input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} style={input} /></Field>
      <Field name="Confirmed answer" hint="No prices, no client names."><textarea value={answer} onChange={(e) => setAnswer(e.target.value)} rows={4} maxLength={4000} style={{ ...input, resize: 'vertical' }} /></Field>
      <span style={label}>Applies to</span>
      <LinePicker value={lines} onChange={setLines} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0 0.75rem' }}>
        <Field name="Confirmed by"><input value={source} onChange={(e) => setSource(e.target.value)} maxLength={80} style={input} /></Field>
        <Field name="Confirmed on"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={input} /></Field>
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <Btn disabled={busy} onClick={() => save('approved')}>{a.status === 'approved' ? 'Save' : 'Approve for dealers'}</Btn>
        {a.id && a.status !== 'retired' && <Btn kind="danger" disabled={busy} onClick={() => save('retired')}>{a.status === 'pending' ? 'Reject' : 'Retire'}</Btn>}
        {!a.id && <Btn kind="ghost" disabled={busy} onClick={() => save('pending')}>Save for later</Btn>}
        {onCancel && <Btn kind="quiet" disabled={busy} onClick={onCancel}>Cancel</Btn>}
      </div>
      {msg && <p role="alert" style={{ ...small, color: C.red, marginTop: '0.4rem' }}>{msg}</p>}
    </div>
  );
}

export default function ExpertAdmin({ onChanged, onOpenThread }: { onChanged: () => void; onOpenThread: (threadId: string) => void }) {
  const [waiting, setWaiting] = useState<Question[]>([]);
  const [wrong, setWrong] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [knowledge, setKnowledge] = useState<Knowledge | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState('');
  const [note, setNote] = useState('');
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const [w, x, a, s] = await Promise.all([
      db.from('kx_questions').select(QCOLS).eq('escalation', 'requested').order('escalated_at', { ascending: true }),
      db.from('kx_questions').select(QCOLS).eq('feedback', -1).eq('escalation', 'none').order('created_at', { ascending: false }).limit(30),
      db.from('kx_answers').select(ACOLS).order('updated_at', { ascending: false }).limit(500),
      db.from('kx_settings').select('expert_email, reply_to_email, expert_label, model, dealers_enabled, daily_limit').maybeSingle(),
    ]);
    setWaiting((w.data as Question[]) || []);
    setWrong((x.data as Question[]) || []);
    setAnswers((a.data as Answer[]) || []);
    if (s.data) setSettings(s.data as Settings);
    setLoaded(true);
    onChanged();
  }, [onChanged]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    fetch('/.netlify/functions/kx-ask?health=1').then((r) => r.json()).then((d) => { setKnowledge(d.knowledge || null); setConnected(Boolean(d.connected)); }).catch(() => setConnected(false));
  }, []);

  const pending = useMemo(() => answers.filter((a) => a.status === 'pending'), [answers]);
  const approved = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return answers.filter((a) => a.status === 'approved' && (!f || `${a.question} ${a.answer}`.toLowerCase().includes(f)));
  }, [answers, filter]);
  const done = () => { setEditing(null); setAdding(false); load(); };

  const saveSettings = async () => {
    if (!settings) return;
    setNote('');
    if (settings.expert_email.trim() && !settings.reply_to_email.trim()) { setNote('Enter a reply-to address too, so Pronorm\'s reply comes back to you.'); return; }
    const { error } = await db.from('kx_settings').update({ ...settings, daily_limit: Math.max(1, Math.min(500, Number(settings.daily_limit) || 40)) }).eq('id', true);
    setNote(error ? 'Not saved. Check the email addresses.' : 'Saved.');
    if (!error) load();
  };

  if (!loaded) return <p style={small}>Loading…</p>;
  const empty = <p style={{ ...small, margin: 0 }}>Nothing waiting.</p>;

  return (
    <div>
      <h2 style={h2}>Waiting for Pronorm ({waiting.length})</h2>
      {waiting.length === 0 ? <div style={card}>{empty}</div> : waiting.map((q) => <QuestionCard key={q.id} q={q} onDone={done} onOpenThread={onOpenThread} />)}

      <h2 style={{ ...h2, marginTop: '1.5rem' }}>Answers marked wrong ({wrong.length})</h2>
      {wrong.length === 0 ? <div style={card}>{empty}</div> : wrong.map((q) => <QuestionCard key={q.id} q={q} onDone={done} onOpenThread={onOpenThread} />)}

      <h2 style={{ ...h2, marginTop: '1.5rem' }}>Answers awaiting your approval ({pending.length})</h2>
      <p style={{ ...small, marginBottom: '0.6rem' }}>Taken from emails. The spec book stays the primary source: these only fill in what it does not cover, and when one disagrees with the book the Expert gives the book's answer and flags the conflict to you. Dealers do not see any of these until you approve them. When you ask a question yourself, the Expert may use them and marks them.</p>
      {pending.length === 0 ? <div style={card}>{empty}</div> : pending.map((a) => (
        <div key={a.id} style={card}>
          {editing === a.id ? <AnswerEditor a={a} onSaved={done} onCancel={() => setEditing(null)} /> : (
            <>
              <p style={{ fontSize: '0.95rem', color: C.ink, margin: '0 0 0.35rem', fontWeight: 600 }}>{a.question}</p>
              <AnswerText text={a.answer} />
              <p style={{ ...small, margin: '0.3rem 0 0.6rem' }}>{a.source_label}{a.confirmed_on ? `, ${fmtDate(a.confirmed_on)}` : ''}{a.product_lines.length ? ` · ${a.product_lines.join(', ')}` : ''}{a.admin_note ? ` · ${a.admin_note}` : ''}</p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <Btn onClick={async () => { await db.from('kx_answers').update({ status: 'approved' }).eq('id', a.id); load(); }}>Approve</Btn>
                <Btn kind="ghost" onClick={() => setEditing(a.id)}>Edit</Btn>
                <Btn kind="danger" onClick={async () => { await db.from('kx_answers').update({ status: 'retired' }).eq('id', a.id); load(); }}>Reject</Btn>
              </div>
            </>
          )}
        </div>
      ))}

      <h2 style={{ ...h2, marginTop: '1.5rem' }}>Confirmed answers ({answers.filter((a) => a.status === 'approved').length})</h2>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.6rem' }}>
        <input aria-label="Search confirmed answers" placeholder="Search" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ ...input, maxWidth: 280 }} />
        <Btn kind="ghost" onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'Add an answer'}</Btn>
      </div>
      {adding && <div style={card}><AnswerEditor a={{}} onSaved={done} onCancel={() => setAdding(false)} /></div>}
      {approved.length === 0 && !adding && <div style={card}><p style={{ ...small, margin: 0 }}>{filter ? 'No match.' : 'None yet. Approve the ones above, or add one.'}</p></div>}
      {approved.map((a) => (
        <div key={a.id} style={card}>
          {editing === a.id ? <AnswerEditor a={a} onSaved={done} onCancel={() => setEditing(null)} /> : (
            <>
              <p style={{ fontSize: '0.95rem', color: C.ink, margin: '0 0 0.35rem', fontWeight: 600 }}>{a.question}</p>
              <AnswerText text={a.answer} />
              <p style={{ ...small, margin: '0.3rem 0 0.5rem' }}>{a.source_label}{a.confirmed_on ? `, ${fmtDate(a.confirmed_on)}` : ''}{a.product_lines.length ? ` · ${a.product_lines.join(', ')}` : ''}</p>
              <Btn kind="ghost" onClick={() => setEditing(a.id)}>Edit or retire</Btn>
            </>
          )}
        </div>
      ))}

      <h2 style={{ ...h2, marginTop: '1.5rem' }}>Settings</h2>
      {settings && (
        <div style={card}>
          <div style={{ marginBottom: '0.75rem' }}>{connected === null ? null : connected ? <Tag tone="good">Connected</Tag> : <Tag tone="bad">Not connected: the server has no API key</Tag>}</div>
          <label style={{ fontSize: '0.9rem', color: C.text, display: 'flex', gap: '0.4rem', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
            <input type="checkbox" checked={settings.dealers_enabled} onChange={(e) => setSettings({ ...settings, dealers_enabled: e.target.checked })} style={{ marginTop: 3 }} />
            <span>Dealers and their designers can use the Expert (switch off to keep it to Pronorm USA while you test)</span>
          </label>
          <Field name="Pronorm contact for unanswered questions" hint={'When a dealer taps "Ask Pronorm", the question is emailed here. Leave blank and nothing is emailed: questions wait in this queue for you.'}>
            <input type="email" autoCapitalize="none" value={settings.expert_email} onChange={(e) => setSettings({ ...settings, expert_email: e.target.value })} placeholder="blank = nothing is emailed" style={input} />
          </Field>
          <Field name="Replies go to" hint="Your address. Pronorm's reply lands with you, and you record it above so it is saved.">
            <input type="email" autoCapitalize="none" value={settings.reply_to_email} onChange={(e) => setSettings({ ...settings, reply_to_email: e.target.value })} style={input} />
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0 0.75rem' }}>
            <Field name="Shown as confirmed by"><input value={settings.expert_label} maxLength={80} onChange={(e) => setSettings({ ...settings, expert_label: e.target.value })} style={input} /></Field>
            <Field name="Questions per person per day"><input type="number" min={1} max={500} value={settings.daily_limit} onChange={(e) => setSettings({ ...settings, daily_limit: Number(e.target.value) })} style={input} /></Field>
            <Field name="Model">
              <select value={settings.model} onChange={(e) => setSettings({ ...settings, model: e.target.value })} style={input}>
                {MODEL_NAMES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
              </select>
            </Field>
          </div>
          <Btn onClick={saveSettings}>Save settings</Btn>
          {note && <p role="status" style={{ ...small, marginTop: '0.4rem' }}>{note}</p>}
        </div>
      )}

      <h2 style={{ ...h2, marginTop: '1.5rem' }}>What it knows</h2>
      <div style={card}>
        {!knowledge ? <p style={{ ...small, margin: 0 }}>The knowledge files could not be read.</p> : (
          <>
            <p style={{ fontSize: '0.9rem', color: C.text, margin: '0 0 0.5rem' }}>
              {knowledge.counts.passages.toLocaleString()} passages from the spec books and brochures, {knowledge.counts.catalog_items.toLocaleString()} orderable items, {knowledge.counts.special_constructions} special constructions, and {answers.filter((a) => a.status === 'approved').length} confirmed answers. Prices are left out. Built {fmtDate(knowledge.built)}.
            </p>
            <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.86rem', color: C.text, lineHeight: 1.6 }}>
              {knowledge.sources.map((s) => <li key={s.key}>{s.url ? <FileLink url={s.url} style={{ color: C.copper }}>{s.title}</FileLink> : s.title}{s.year ? `, ${s.year} edition` : ''} · {s.pages} pages{s.retired ? ' · no longer used (a newer edition is in force)' : s.applies_to ? ` · ${s.applies_to}` : ''}</li>)}
            </ul>
            {knowledge.item_list?.checked_against && knowledge.item_list.changes && (() => {
              const t = Object.values(knowledge.item_list!.changes!).reduce((a, c) => ({ kept: a.kept + c.kept, gone: a.gone + c.gone, added: a.added + c.new }), { kept: 0, gone: 0, added: 0 });
              return <p style={{ ...small, margin: '0.5rem 0 0' }}>Item list: the {knowledge.item_list!.base_year} book's order numbers, each checked against the {knowledge.item_list!.checked_against} book. {t.kept.toLocaleString()} are in both, {t.gone.toLocaleString()} are not in the {knowledge.item_list!.checked_against} book, and {t.added.toLocaleString()} are new in it. The older books stop being used on 1 January {knowledge.item_list!.checked_against}.</p>;
            })()}
          </>
        )}
      </div>
    </div>
  );
}
