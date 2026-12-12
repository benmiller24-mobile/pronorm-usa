// In-memory stand-in for @supabase/supabase-js, used only by scripts/kx-functions-test.mjs.
export const state = { tables: {}, users: {}, rpcCalls: [] };
class Query {
  constructor(table) { this.t = table; this.filters = []; this.op = 'select'; this.opts = {}; }
  select(cols, opts) { if (this.op === 'select') this.opts = opts || {}; this.returning = true; return this; }
  insert(row) { this.op = 'insert'; this.payload = row; return this; }
  update(row) { this.op = 'update'; this.payload = row; return this; }
  eq(c, v) { this.filters.push((r) => r[c] === v); return this; }
  lt(c, v) { this.filters.push((r) => r[c] < v); return this; }
  gte(c, v) { this.filters.push((r) => r[c] >= v); return this; }
  is(c, v) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  order(c, o) { this.sort = [c, o?.ascending !== false]; return this; }
  limit(n) { this.max = n; return this; }
  maybeSingle() { this.single = true; return this; }
  run() {
    const rows = (state.tables[this.t] ||= []);
    if (this.op === 'insert') { const row = { created_at: new Date().toISOString(), status: this.t === 'kx_questions' ? 'working' : undefined, escalation: this.t === 'kx_questions' ? 'none' : undefined, ...this.payload }; if (!row.id) row.id = crypto.randomUUID(); rows.push(row); return { data: [row], error: null }; }
    let hit = rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update') { hit.forEach((r) => Object.assign(r, this.payload)); return { data: hit, error: null }; }
    if (this.sort) hit = [...hit].sort((a, b) => (a[this.sort[0]] < b[this.sort[0]] ? -1 : 1) * (this.sort[1] ? 1 : -1));
    if (this.opts.head) return { count: hit.length, data: null, error: null };
    if (this.max) hit = hit.slice(0, this.max);
    return this.single ? { data: hit[0] || null, error: null } : { data: hit, error: null };
  }
  then(res, rej) { try { res(this.run()); } catch (e) { rej(e); } }
}
export function createClient() {
  return {
    from: (t) => new Query(t),
    rpc: async (name, args) => { state.rpcCalls.push([name, args]); return { data: (state.tables.kx_answers || []).filter((a) => a.status === 'approved' || (args.include_pending && a.status === 'pending')), error: null }; },
    auth: {
      getUser: async (token) => (state.users[token] ? { data: { user: state.users[token] }, error: null } : { data: { user: null }, error: new Error('bad token') }),
      admin: { getUserById: async (id) => ({ data: { user: Object.values(state.users).find((u) => u.id === id) || null } }) },
    },
  };
}
