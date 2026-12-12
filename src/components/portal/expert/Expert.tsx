import React, { useCallback, useEffect, useRef, useState } from 'react';
import FileLink from '../FileLink';
import type { Dealer } from '../../../lib/types';
import { db, C, card, h1, h2, input, label, small, Btn, fmtDate, fmtDateTime } from '../desk/deskUi';
import ExpertAdmin from './ExpertAdmin';

interface Props { dealer: Dealer; isAdmin: boolean; onNavigate: (p: string) => void; roomId?: string | null; focusId?: string | null }

export interface Citation { ref: string; kind: string; label: string; url?: string | null; year?: number | null; pending?: boolean }
export interface Question {
  id: string; thread_id: string; asked_by: string; asker_name: string; asker_company: string; question: string;
  status: 'working' | 'answered' | 'failed'; answer: string | null; citations: Citation[]; grounded: boolean | null; needs_expert: boolean;
  missing: string | null; feedback: number | null; feedback_note: string | null; escalation: 'none' | 'requested' | 'answered' | 'dismissed';
  escalated_at: string | null; escalation_note: string | null; escalation_emailed: boolean; expert_answer: string | null;
  expert_answered_at: string | null; error: string | null; created_at: string; context: any;
}
export const QCOLS = 'id, thread_id, asked_by, asker_name, asker_company, question, status, answer, citations, grounded, needs_expert, missing, feedback, feedback_note, escalation, escalated_at, escalation_note, escalation_emailed, expert_answer, expert_answered_at, error, created_at, context';
export const LINES: [string, string][] = [['proline', 'Proline'], ['classicline', 'Classicline'], ['y-line', 'Y-line'], ['x-line', 'X-line'], ['living', 'Living']];
const EXAMPLES = [
  'Can I get a 36 inch wide tall unit in Y-line?',
  'What carcase heights are standard for wall units?',
  'Can a wall unit be made narrower than standard?',
  'How do I clean matt lacquer fronts?',
];

export async function callExpert(fn: 'kx-ask' | 'kx-action', body: unknown) {
  const { data: { session } } = await db.auth.getSession();
  if (!session) throw new Error('Your session has expired. Please sign in again.');
  const res = await fetch(`/.netlify/functions/${fn}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'That did not work. Please try again.');
  return data;
}

/** Answer text to React: short paragraphs, "- " bullets and **bold**. Nothing is injected as HTML. */
export function AnswerText({ text }: { text: string }) {
  const bold = (s: string, key: number) => s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong> : <React.Fragment key={`${key}-${i}`}>{part}</React.Fragment>);
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) {
      blocks.push(<ul key={`u${blocks.length}`} style={{ margin: '0.35rem 0 0.5rem 1.1rem', padding: 0 }}>{bullets.map((b, i) => <li key={i} style={{ marginBottom: '0.2rem' }}>{bold(b, i)}</li>)}</ul>);
      bullets = [];
    }
  };
  text.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line) { flush(); return; }
    const m = line.match(/^[-•*]\s+(.*)$/);
    if (m) { bullets.push(m[1]); return; }
    flush();
    blocks.push(<p key={`p${i}`} style={{ margin: '0 0 0.45rem' }}>{bold(line, i)}</p>);
  });
  flush();
  return <div style={{ fontSize: '0.95rem', lineHeight: 1.55, color: C.ink, overflowWrap: 'anywhere' }}>{blocks}</div>;
}

export function Tag({ tone, children }: { tone: 'good' | 'warn' | 'bad' | 'plain'; children: React.ReactNode }) {
  const tones = { good: ['#d4edda', C.green], warn: ['#fff3cd', C.amber], bad: ['#f8d7da', C.red], plain: ['#ececec', '#555'] } as const;
  const [bg, fg] = tones[tone];
  return <span style={{ display: 'inline-block', padding: '0.18rem 0.5rem', borderRadius: 3, background: bg, color: fg, fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{children}</span>;
}

export function Sources({ items }: { items: Citation[] }) {
  if (!items?.length) return null;
  const years = [...new Set(items.map((c) => c.year).filter((y): y is number => typeof y === 'number'))].sort();
  return (
    <div style={{ marginTop: '0.6rem', paddingTop: '0.55rem', borderTop: `1px solid ${C.line}` }}>
      <span style={label}>Sources</span>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {items.map((c) => (
          <li key={c.ref} style={{ fontSize: '0.82rem', lineHeight: 1.5, color: C.text, overflowWrap: 'anywhere' }}>
            {c.url ? <FileLink url={c.url} style={{ color: C.copper }}>{c.label}</FileLink> : c.label}
            {c.pending && <em style={{ color: C.amber }}> (awaiting your approval; dealers do not see this one)</em>}
          </li>
        ))}
      </ul>
      {years.length > 0 && <p style={{ ...small, marginTop: '0.35rem' }}>Book edition used: {years.join(', ')}. Confirm order-critical details against the current catalogue.</p>}
    </div>
  );
}

export default function Expert({ dealer, isAdmin, onNavigate, roomId, focusId }: Props) {
  const [tab, setTab] = useState<'ask' | 'history' | 'admin'>('ask');
  const [thread, setThread] = useState<Question[]>([]);
  const [text, setText] = useState('');
  const [line, setLine] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<Question[] | null>(null);
  const [roomName, setRoomName] = useState('');
  const [openCount, setOpenCount] = useState(0);
  const alive = useRef(true);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => () => { alive.current = false; }, []);

  const upsert = useCallback((q: Question) => setThread((t) => (t.some((x) => x.id === q.id) ? t.map((x) => (x.id === q.id ? q : x)) : [...t, q])), []);

  const poll = useCallback(async (id: string) => {
    const started = Date.now();
    while (alive.current && Date.now() - started < 110000) {
      await new Promise((r) => setTimeout(r, 1500));
      const { data } = await db.from('kx_questions').select(QCOLS).eq('id', id).maybeSingle();
      if (data) { upsert(data as Question); if (data.status !== 'working') return; }
    }
    if (alive.current) setError('That is taking longer than it should. Ask again, or check "Past questions" in a minute.');
  }, [upsert]);

  const openThread = useCallback(async (threadId: string) => {
    const { data } = await db.from('kx_questions').select(QCOLS).eq('thread_id', threadId).order('created_at', { ascending: true });
    setThread((data as Question[]) || []);
    setTab('ask');
    const working = (data as Question[] | null)?.find((q) => q.status === 'working');
    if (working) poll(working.id);
  }, [poll]);

  useEffect(() => {
    if (!focusId) return;
    db.from('kx_questions').select('thread_id').eq('id', focusId).maybeSingle().then(({ data }: any) => { if (data?.thread_id) openThread(data.thread_id); });
  }, [focusId, openThread]);

  useEffect(() => {
    if (!roomId) return;
    db.from('dd_rooms').select('name, spec').eq('id', roomId).maybeSingle().then(({ data }: any) => {
      if (!data) return;
      setRoomName(data.name || '');
      const l = String(data.spec?.product_line || '').toLowerCase().replace(/\s+/g, '-');
      if (LINES.some(([v]) => v === l)) setLine(l);
    });
  }, [roomId]);

  const loadHistory = useCallback(async () => {
    const { data } = await db.from('kx_questions').select(QCOLS).order('created_at', { ascending: false }).limit(60);
    setHistory((data as Question[]) || []);
  }, []);
  useEffect(() => { if (tab === 'history') loadHistory(); }, [tab, loadHistory]);

  const refreshOpen = useCallback(async () => {
    if (!isAdmin) return;
    const [a, b] = await Promise.all([
      db.from('kx_questions').select('id', { count: 'exact', head: true }).eq('escalation', 'requested'),
      db.from('kx_answers').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    ]);
    setOpenCount((a.count || 0) + (b.count || 0));
  }, [isAdmin]);
  useEffect(() => { refreshOpen(); }, [refreshOpen]);

  useEffect(() => { endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }); }, [thread.length]);

  const ask = async (question: string) => {
    const q = question.trim();
    if (q.length < 3 || busy) return;
    setBusy(true); setError('');
    try {
      const res = await callExpert('kx-ask', { question: q, thread_id: thread[0]?.thread_id, line: line || undefined, room_id: roomId || undefined });
      setText('');
      upsert({ id: res.id, thread_id: res.thread_id, asked_by: '', asker_name: '', asker_company: '', question: q, status: 'working', answer: null, citations: [], grounded: null,
        needs_expert: false, missing: null, feedback: null, feedback_note: null, escalation: 'none', escalated_at: null, escalation_note: null, escalation_emailed: false,
        expert_answer: null, expert_answered_at: null, error: null, created_at: new Date().toISOString(), context: {} });
      await poll(res.id);
    } catch (e: any) {
      setError(e.message || 'That did not work. Please try again.');
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const tabBtn = (id: typeof tab, name: string) => (
    <button type="button" onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}
      style={{ background: 'none', border: 'none', borderBottom: `2px solid ${tab === id ? C.copper : 'transparent'}`, padding: '0.5rem 0.1rem', marginRight: '1.25rem', fontFamily: 'inherit',
        fontSize: '0.78rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: tab === id ? C.ink : C.mute, cursor: 'pointer' }}>{name}</button>
  );

  return (
    <div style={{ maxWidth: 860 }}>
      <h1 style={h1}>Pronorm European Kitchen Expert</h1>
      <p style={{ ...small, margin: '0.4rem 0 1rem', maxWidth: 640 }}>
        Answers come from the Pronorm spec book first, with the page shown. Where the book is silent, it uses answers Pronorm has confirmed. It does not quote prices or lead times. When the book does not settle a question, pass it to Pronorm with one tap.
      </p>
      <div style={{ borderBottom: `1px solid ${C.line}`, marginBottom: '1rem', display: 'flex', flexWrap: 'wrap' }}>
        {tabBtn('ask', 'Ask')}
        {tabBtn('history', isAdmin ? 'All questions' : 'Past questions')}
        {isAdmin && tabBtn('admin', openCount ? `Review (${openCount})` : 'Review and settings')}
      </div>

      {tab === 'ask' && (
        <div>
          {thread.length === 0 && (
            <div style={{ ...card, background: C.bg }}>
              <span style={label}>Try one</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                {EXAMPLES.map((e) => <Btn key={e} kind="ghost" disabled={busy} onClick={() => ask(e)} style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500, fontSize: '0.82rem', textAlign: 'left' }}>{e}</Btn>)}
              </div>
            </div>
          )}
          {thread.map((q) => <Turn key={q.id} q={q} isAdmin={isAdmin} onChange={upsert} />)}
          <div ref={endRef} />
          {error && <p role="alert" style={{ color: C.red, fontSize: '0.88rem', margin: '0 0 0.6rem' }}>{error}</p>}
          <form onSubmit={(e) => { e.preventDefault(); ask(text); }} style={card}>
            {roomName && <p style={{ ...small, marginBottom: '0.4rem' }}>Asking about: <strong>{roomName}</strong> (its spec sheet is taken into account)</p>}
            <label htmlFor="kx-q" style={label}>{thread.length ? 'Follow-up question' : 'Your question'}</label>
            <textarea id="kx-q" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1500} disabled={busy}
              placeholder="For example: Can I get a 30 inch single-door pantry in Y-line with roll-outs?"
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); ask(text); } }}
              style={{ ...input, resize: 'vertical', minHeight: 72, fontSize: '1rem' }} />
            <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.6rem' }}>
              <select aria-label="Product line" value={line} onChange={(e) => setLine(e.target.value)} disabled={busy} style={{ ...input, width: 'auto', minWidth: 150 }}>
                <option value="">Any product line</option>
                {LINES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
              </select>
              <Btn type="submit" disabled={busy || text.trim().length < 3}>{busy ? 'Looking it up…' : 'Ask'}</Btn>
              {thread.length > 0 && <Btn kind="quiet" disabled={busy} onClick={() => { setThread([]); setError(''); }}>New question</Btn>}
            </div>
          </form>
        </div>
      )}

      {tab === 'history' && (
        <div>
          {history === null && <p style={small}>Loading…</p>}
          {history?.length === 0 && <div style={card}><p style={small}>No questions yet.</p></div>}
          {history?.map((q) => (
            <button key={q.id} type="button" onClick={() => openThread(q.thread_id)}
              style={{ ...card, display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', marginBottom: '0.5rem' }}>
              <span style={{ display: 'block', fontSize: '0.95rem', color: C.ink, marginBottom: '0.3rem', overflowWrap: 'anywhere' }}>{q.question}</span>
              <span style={{ ...small, display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                {fmtDate(q.created_at)}{(isAdmin || q.asker_name) && ` · ${[q.asker_name, isAdmin ? q.asker_company : ''].filter(Boolean).join(', ')}`}
                <StatusTags q={q} />
              </span>
            </button>
          ))}
        </div>
      )}

      {tab === 'admin' && isAdmin && <ExpertAdmin onChanged={refreshOpen} onOpenThread={openThread} />}
    </div>
  );
}

export function StatusTags({ q }: { q: Question }) {
  return (
    <>
      {q.status === 'failed' && <Tag tone="bad">Failed</Tag>}
      {q.status === 'answered' && q.grounded && <Tag tone="good">From Pronorm sources</Tag>}
      {q.status === 'answered' && !q.grounded && q.needs_expert && <Tag tone="warn">Not confirmed</Tag>}
      {q.escalation === 'requested' && <Tag tone="warn">With Pronorm</Tag>}
      {q.expert_answer && <Tag tone="good">Pronorm answered</Tag>}
      {q.feedback === -1 && <Tag tone="bad">Marked wrong</Tag>}
    </>
  );
}

function Turn({ q, isAdmin, onChange }: { q: Question; isAdmin: boolean; onChange: (q: Question) => void }) {
  const [mode, setMode] = useState<'' | 'wrong' | 'escalate'>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const act = async (body: Record<string, unknown>, patch: Partial<Question>, done = '') => {
    setBusy(true); setMsg('');
    try {
      const res = await callExpert('kx-action', { id: q.id, ...body });
      onChange({ ...q, ...patch, ...(body.action === 'escalate' ? { escalation_emailed: Boolean(res.emailed) } : {}) });
      setMode(''); setNote('');
      if (done) setMsg(done);
    } catch (e: any) {
      setMsg(e.message || 'That did not work.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ marginBottom: '1rem' }}>
      <div style={{ ...card, background: C.bg, marginBottom: '0.4rem' }}>
        <span style={label}>Question</span>
        <p style={{ margin: 0, fontSize: '0.95rem', color: C.ink, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{q.question}</p>
      </div>
      <div style={card} aria-live="polite">
        {q.status === 'working' && <p style={{ ...small, margin: 0 }}>Looking it up in the Pronorm spec book…</p>}
        {q.status === 'failed' && <p role="alert" style={{ margin: 0, color: C.red, fontSize: '0.9rem' }}>{q.error || 'The Expert could not answer this. Please ask again.'}</p>}
        {q.status === 'answered' && (
          <>
            <div style={{ marginBottom: '0.5rem', display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              {q.grounded ? <Tag tone="good">From Pronorm sources</Tag> : q.needs_expert ? <Tag tone="warn">Not confirmed by the spec book</Tag> : null}
            </div>
            <AnswerText text={q.answer || ''} />
            {!q.grounded && q.needs_expert && (
              <p style={{ fontSize: '0.86rem', color: C.amber, margin: '0.4rem 0 0' }}>
                Do not design or order on this yet.{q.missing ? ` Still to confirm: ${q.missing}` : ''}
              </p>
            )}
            <Sources items={q.citations} />

            {q.expert_answer && (
              <div style={{ marginTop: '0.75rem', padding: '0.75rem 0.9rem', background: '#eef6ee', border: `1px solid ${C.green}`, borderRadius: 4 }}>
                <span style={{ ...label, color: C.green }}>Answer from Pronorm{q.expert_answered_at ? ` · ${fmtDate(q.expert_answered_at)}` : ''}</span>
                <AnswerText text={q.expert_answer} />
              </div>
            )}
            {q.escalation === 'requested' && (
              <p style={{ ...small, marginTop: '0.7rem' }}>
                Passed to Pronorm USA{q.escalated_at ? ` on ${fmtDateTime(q.escalated_at)}` : ''}. The answer will appear here{q.escalation_emailed ? '.' : ', and Pronorm USA will follow up with the factory.'}
              </p>
            )}

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '0.75rem' }}>
              {q.feedback === 1 ? <Tag tone="good">You marked this right</Tag> : q.feedback === -1 ? <Tag tone="bad">You marked this wrong</Tag> : (
                <>
                  <Btn kind="ghost" disabled={busy} onClick={() => act({ action: 'feedback', value: 1 }, { feedback: 1 })}>This was right</Btn>
                  <Btn kind="ghost" disabled={busy} onClick={() => setMode(mode === 'wrong' ? '' : 'wrong')}>This was wrong</Btn>
                </>
              )}
              {q.escalation === 'none' && !q.expert_answer && <Btn kind={q.needs_expert ? 'primary' : 'ghost'} disabled={busy} onClick={() => setMode(mode === 'escalate' ? '' : 'escalate')}>Ask Pronorm</Btn>}
            </div>

            {mode === 'wrong' && (
              <div style={{ marginTop: '0.6rem' }}>
                <label htmlFor={`w-${q.id}`} style={label}>What was wrong? (optional)</label>
                <textarea id={`w-${q.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} style={{ ...input, resize: 'vertical' }} />
                <Btn disabled={busy} style={{ marginTop: '0.4rem' }} onClick={() => act({ action: 'feedback', value: -1, note }, { feedback: -1, feedback_note: note || null }, 'Thank you. Pronorm USA reviews every answer marked wrong.')}>Send</Btn>
              </div>
            )}
            {mode === 'escalate' && (
              <div style={{ marginTop: '0.6rem' }}>
                <label htmlFor={`e-${q.id}`} style={label}>Anything Pronorm should know? (optional)</label>
                <textarea id={`e-${q.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1500} placeholder="For example: the client will pay a custom charge for exactly 36 in." style={{ ...input, resize: 'vertical' }} />
                <p style={{ ...small, margin: '0.3rem 0' }}>Your question, the answer above and your company name go to Pronorm USA{isAdmin ? '' : '. Leave client names out'}.</p>
                <Btn disabled={busy} onClick={() => act({ action: 'escalate', note }, { escalation: 'requested', escalated_at: new Date().toISOString(), escalation_note: note || null })}>Send to Pronorm</Btn>
              </div>
            )}
            {msg && <p role="status" style={{ ...small, marginTop: '0.5rem' }}>{msg}</p>}
          </>
        )}
      </div>
    </div>
  );
}
