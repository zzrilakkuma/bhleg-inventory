import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_DEFS, runTool } from './tools.ts';
import type { ToolCtx } from './tools.ts';
import type { Draft } from './draft.ts';
import type { Refs } from '../fund-v2/api.ts';

const refs = {
  accounts: [
    { id: 1, name: '不凍結零用金', kind: 'main', default_storage_id: 10, active: true, sort_order: 1 },
    { id: 5, name: '廚房', kind: 'group', default_storage_id: 11, active: true, sort_order: 5 },
  ],
  storages: [{ id: 10, name: '郵局', active: true, sort_order: 1 }, { id: 11, name: '現金', active: true, sort_order: 2 }],
  members: [{ id: 7, nickname: '小明', real_name: null, role: '巢穴人', default_last5: '', active: true, sort_order: 1, joined_at: '2026-01-01', left_at: null, exit_note: null, user_id: null }],
  handlers: [], advancers: [{ id: 3, name: '阿傑', active: true, sort_order: 1, member_id: null }],
  tags: [], templates: [], settings: {},
} as unknown as Refs;

// 假 client：任何鏈式呼叫都回自己，await 時回該表的固定資料。
const fakeClient = (tables: Record<string, unknown[]>, error?: string, log?: string[]) => ({
  from(table: string) {
    let win: [number, number] | null = null;
    const calls: string[] = [];
    const q: any = new Proxy({}, {
      get: (_t, prop) => {
        if (prop === 'then') return (f: (v: unknown) => unknown) => {
          log?.push(`${table}:${calls.join('.')}`);
          const all = tables[table] ?? [];
          return Promise.resolve(error ? { data: null, error: { message: error } } : { data: win ? all.slice(win[0], win[1] + 1) : all, error: null }).then(f);
        };
        if (prop === 'range') return (a: number, b: number) => { win = [a, b]; return q; };
        return (...args: unknown[]) => { calls.push(`${String(prop)}(${JSON.stringify(args)})`); return q; };
      },
    });
    return q;
  },
});
const ctx = (tables: Record<string, unknown[]> = {}, error?: string): ToolCtx =>
  ({ supabase: fakeClient(tables, error) as never, refs, today: '2026-12-09', drafts: new Map<string, Draft>(), closedIds: new Set<string>() });

const expRow = (id: number, amount: number, vendor: string, accountId = 1) => ({
  transaction_id: id, vendor, tags: [], voucher_no: '', description: '',
  fund_transactions: { occurred_on: '2026-12-01', title: vendor, amount: -amount, fund_lines: [{ account_id: accountId, storage_id: 10 }] },
});

const validExpense = (o: Record<string, unknown> = {}) => ({
  kind: 'expense', id: 'e1', date: '2026-12-01', amount: 649, vendor: '全聯', description: '清潔用品',
  storageId: 10, advancerId: null, accountId: 1, tags: ['日用'], voucher: null, note: null, payableId: null,
  source: null, memberId: null, payerId: null, method: null, last5: null, handlerId: null,
  allocations: null, months: null, message: null, from: null, to: null, decisionRef: null, guessed: null, notes: null, ...o,
});

const checkStrict = (s: any, path: string) => {
  if (s && typeof s === 'object') {
    for (const k of ['anyOf', 'oneOf', 'allOf', 'minimum', 'maximum', 'minLength', 'pattern', 'format']) assert.ok(!(k in s), `${path} uses ${k}`);
    if (s.type === 'object' || (Array.isArray(s.type) && s.type.includes('object'))) {
      assert.equal(s.additionalProperties, false, `${path} additionalProperties`);
      assert.deepEqual([...(s.required ?? [])].sort(), Object.keys(s.properties ?? {}).sort(), `${path} required`);
    }
    for (const [k, v] of Object.entries(s)) checkStrict(v, `${path}.${k}`);
  }
};

test('TOOL_DEFS: fixed order, strict, additionalProperties false everywhere', () => {
  assert.deepEqual(TOOL_DEFS.map((t) => t.name),
    ['find_similar', 'check_duplicates', 'query_balances', 'query_totals', 'query_donations', 'query_obligations', 'propose_entries']);
  for (const t of TOOL_DEFS) {
    assert.equal(t.strict, t.name !== 'propose_entries', t.name);
    assert.equal((t.input_schema as any).additionalProperties, false, t.name);
    assert.ok(t.description);
    checkStrict(t.input_schema, t.name);
  }
});

test('strict tools stay under Anthropic\'s 16 union-typed parameter limit', () => {
  let unions = 0;
  const walk = (n: any): void => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n.type) || 'anyOf' in n) unions++;
    Object.values(n).forEach(walk);
  };
  TOOL_DEFS.filter((t) => t.strict).forEach((t) => walk(t.input_schema));
  assert.ok(unions <= 16, `${unions} union-typed parameters in strict tools`);
});

test('query_totals sums 3 fake expenses', async () => {
  const c = ctx({ fund_expenses: [expRow(1, 100, '全聯'), expRow(2, 250, '全聯'), expRow(3, 50, '好市多')] });
  const r = await runTool('query_totals', { from: '2026-12-01', to: '2026-12-31', kind: 'expense', tag: null, vendor: null, accountId: null }, c);
  assert.equal(r.isError, false);
  const j = JSON.parse(r.content);
  assert.equal(j.total, 400);
  assert.equal(j.count, 3);
  assert.ok(j.top.length <= 30);
  const v = await runTool('query_totals', { from: '2026-12-01', to: '2026-12-31', kind: 'expense', tag: null, vendor: '全聯', accountId: null }, c);
  assert.equal(JSON.parse(v.content).total, 350);
});

test('propose_entries accepts a valid draft and rejects loan', async () => {
  const c = ctx();
  const loan = validExpense({ kind: 'income', id: 'i1', source: 'loan', method: 'transfer', storageId: 10, allocations: [], months: [], accountId: null, vendor: null, tags: null });
  const r = await runTool('propose_entries', { entries: [validExpense(), loan] }, c);
  assert.equal(r.isError, false);
  const j = JSON.parse(r.content);
  assert.deepEqual(j.accepted, ['e1']);
  assert.equal(j.rejected.length, 1);
  assert.equal(j.rejected[0].id, 'i1');
  assert.ok(c.drafts.has('e1') && !c.drafts.has('i1'));
});

test('propose_entries: same id overwrites', async () => {
  const c = ctx();
  await runTool('propose_entries', { entries: [validExpense({ amount: 100 })] }, c);
  await runTool('propose_entries', { entries: [validExpense({ amount: 200 })] }, c);
  assert.equal(c.drafts.size, 1);
  assert.equal(c.drafts.get('e1')!.amount, 200);
});

test('propose_entries: transfer validated against latest snapshot', async () => {
  const snap = [{ transaction_id: 1, ord: 1, occurred_on: '2026-12-01', total: 500, main: 500, accounts: { 1: 500 }, storages: { 10: 400, 11: 100 } }];
  const c = ctx({ fund_tx_snapshots: snap });
  const t = validExpense({ kind: 'transfer', id: 't1', amount: 50, from: { kind: 'storage', id: 10 }, to: { kind: 'storage', id: 11 }, accountId: null, vendor: null, tags: null, storageId: null });
  const r = await runTool('propose_entries', { entries: [t] }, c);
  assert.deepEqual(JSON.parse(r.content), { accepted: ['t1'], rejected: [] });
});

test('propose_entries: malformed input never throws', async () => {
  const r = await runTool('propose_entries', { entries: 'x' }, ctx());
  assert.equal(r.isError, true);
  const r2 = await runTool('propose_entries', { entries: [null, 5, { kind: 'bogus', id: 'z' }] }, ctx());
  assert.equal(r2.isError, false);
  assert.equal(JSON.parse(r2.content).accepted.length, 0);
});

test('unknown tool -> isError', async () => {
  const r = await runTool('nope', {}, ctx());
  assert.equal(r.isError, true);
});

test('supabase error -> isError, not thrown', async () => {
  const r = await runTool('query_obligations', {}, ctx({}, 'boom'));
  assert.equal(r.isError, true);
  assert.match(r.content, /boom/);
});

test('query_balances: date before first snapshot returns all zeros', async () => {
  const r = await runTool('query_balances', { date: '2020-01-01' }, ctx({ fund_tx_snapshots: [] }));
  const j = JSON.parse(r.content);
  assert.equal(j.total, 0);
  assert.ok(j.accounts.length === 2 && j.accounts.every((a: any) => a.amount === 0));
  assert.ok(j.storages.every((a: any) => a.amount === 0));
});

test('query_balances: names + amounts from snapshot', async () => {
  const snap = [{ transaction_id: 1, ord: 1, occurred_on: '2026-12-01', total: 500, main: 500, accounts: { 1: 500 }, storages: { 10: 400, 11: 100 } }];
  const j = JSON.parse((await runTool('query_balances', { date: null }, ctx({ fund_tx_snapshots: snap }))).content);
  assert.deepEqual(j.storages, [{ name: '郵局', amount: 400 }, { name: '現金', amount: 100 }]);
  assert.equal(j.accounts[0].name, '不凍結零用金');
});

test('find_similar returns ids and names, clamps limit', async () => {
  const c = ctx({ fund_expenses: [{ ...expRow(1, 100, '全聯'), advancer_id: 3 }] });
  const j = JSON.parse((await runTool('find_similar', { vendor: '全聯', keyword: '', memberId: null, limit: 99 }, c)).content);
  assert.equal(j.length, 1);
  assert.equal(j[0].accountId, 1);
  assert.equal(j[0].storageId, 10);
  assert.equal(j[0].advancerId, 3);
  assert.equal(j[0].amount, 100);
});

test('find_similar / check_duplicates order newest first before the row limit', async () => {
  const log: string[] = [];
  const c: ToolCtx = { ...ctx(), supabase: fakeClient({ fund_expenses: [expRow(9, 649, '全聯')], fund_payables: [] }, undefined, log) as never };
  await runTool('find_similar', { vendor: '全聯', keyword: '', memberId: null, limit: 5 }, c);
  await runTool('propose_entries', { entries: [validExpense({ voucher: 'AB123' })] }, c);
  await runTool('check_duplicates', { draftId: 'e1' }, c);
  const exp = log.filter((l) => l.startsWith('fund_expenses:'));
  assert.equal(exp.length, 3);
  for (const l of exp) assert.match(l, /order\(\["transaction_id",\{"ascending":false\}\]\)\.limit/);
});

test('check_duplicates: finds vendor-amount duplicate; unknown draft errors', async () => {
  const c = ctx({ fund_expenses: [expRow(9, 649, '全聯')], fund_payables: [] });
  assert.equal((await runTool('check_duplicates', { draftId: 'zz' }, c)).isError, true);
  await runTool('propose_entries', { entries: [validExpense()] }, c);
  const j = JSON.parse((await runTool('check_duplicates', { draftId: 'e1' }, c)).content);
  assert.equal(j.duplicates[0].transactionId, 9);
  assert.equal(j.payable, null);
});

test('query_donations: paid list and unpaid', async () => {
  const c = ctx({ fund_donations: [] });
  c.today = '2026-12-20';
  const j = JSON.parse((await runTool('query_donations', { month: '2026-12' }, c)).content);
  assert.deepEqual(j.paid, []);
  assert.deepEqual(j.unpaid.map((m: any) => m.name), ['小明']);
});

test('propose_entries: valid non-donation sources accepted, bogus source rejected', async () => {
  const inc = (id: string, source: string) => validExpense({ kind: 'income', id, source, method: 'cash', storageId: 10, allocations: [], months: [], accountId: null, vendor: null, tags: null });
  const c = ctx();
  const r = JSON.parse((await runTool('propose_entries', { entries: ['event', 'inkind', 'kitchen', 'reinject', 'refund', 'interest', 'salon', 'other'].map((s) => inc(s, s)).concat([inc('bad', 'income')]) }, c)).content);
  assert.equal(r.accepted.length, 8);
  assert.deepEqual(r.rejected.map((x: any) => x.id), ['bad']);
  const src: string = (TOOL_DEFS[6].input_schema as any).properties.entries.items.properties.source.description;
  assert.ok(src.includes('event') && !src.includes('loan') && !/\bincome\b/.test(src.replace('僅 income 用', '')));
  // strict 驗證：任何 enum 都不能跟 type 陣列放在一起（Anthropic 回 400 invalid schema）
  const walk = (n: any): void => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n.enum)) assert.ok(typeof n.type === 'string', `enum with type ${JSON.stringify(n.type)}`);
    Object.values(n).forEach(walk);
  };
  TOOL_DEFS.forEach((d) => walk(d.input_schema));
});

test('query_totals pages past 1000 rows and counts refund-type income', async () => {
  const many = Array.from({ length: 2500 }, (_, k) => expRow(k + 1, 2, 'v'));
  const j = JSON.parse((await runTool('query_totals', { from: '2026-12-01', to: '2026-12-31', kind: 'expense', tag: null, vendor: null, accountId: null }, ctx({ fund_expenses: many }))).content);
  assert.equal(j.count, 2500);
  assert.equal(j.total, 5000);
  const inc = JSON.parse((await runTool('query_totals', { from: '2026-12-01', to: '2026-12-31', kind: 'all', tag: null, vendor: null, accountId: null },
    ctx({ fund_expenses: [expRow(1, 100, 'x')], fund_transactions: [{ id: 5, type: 'refund', occurred_on: '2026-12-02', title: '退款', amount: 300, fund_lines: [] }] }))).content);
  assert.equal(inc.income, 300);
  assert.equal(inc.total, 200);
  const n = JSON.parse((await runTool('query_totals', { from: '2026-12-01', to: '2026-12-31', kind: 'all', tag: null, vendor: 'x', accountId: null }, ctx({ fund_expenses: [expRow(1, 100, 'x')] }))).content);
  assert.ok(n.note);
});

test('query_donations: past month unpaid computed without today', async () => {
  const don = [{ member_id: 7, months: ['2026-09', '2026-10'], fund_transactions: { amount: 3000, occurred_on: '2026-09-05', stated_on: null } }];
  const c = ctx({ fund_donations: don });
  const oct = JSON.parse((await runTool('query_donations', { month: '2026-10' }, c)).content);
  assert.deepEqual(oct.unpaid, []);
  assert.deepEqual(oct.paid[0].months, ['2026-09', '2026-10']);
  const aug = JSON.parse((await runTool('query_donations', { month: '2026-08' }, ctx({ fund_donations: [] }))).content);
  assert.deepEqual(aug.unpaid.map((m: any) => m.name), ['小明']);
});

test('query_donations: members who left are unpaid only for months up to left_at', async () => {
  const mk = (id: number, nickname: string, left_at: string) => ({ ...refs.members[0], id, nickname, active: false, left_at });
  const c = ctx({ fund_donations: [] });
  c.refs = { ...refs, members: [mk(8, '晚退', '2026-11-10'), mk(9, '早退', '2026-09-30')] } as Refs;
  const j = JSON.parse((await runTool('query_donations', { month: '2026-10' }, c)).content);
  assert.deepEqual(j.unpaid.map((m: any) => m.name), ['晚退']);
});

test('propose_entries: id 已寫入或略過 → rejected，不進草稿', async () => {
  const c = ctx();
  c.closedIds.add('e1');
  const r = await runTool('propose_entries', { entries: [validExpense()] }, c);
  const j = JSON.parse(r.content);
  assert.deepEqual(j.accepted, []);
  assert.deepEqual(j.rejected, [{ id: 'e1', errors: ['此 id 已寫入或略過，請換新的 id；已寫入的帳只能在帳本修改'] }]);
  assert.equal(c.drafts.has('e1'), false);
});
