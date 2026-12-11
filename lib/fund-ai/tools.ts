// AI 助理 — 工具定義與執行。除 propose_entries（只寫記憶體草稿）外全為唯讀查詢，使用會計 session 的 client（RLS 生效）。
import type Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getAdvancesOwed, getDonationsForMonths, getLatestSnapshot, getOpenPayables, getOutstandingLoans,
  getUnclaimedExpenses, toSnapshot,
} from '../fund-v2/api.ts';
import type { Refs, Snapshot } from '../fund-v2/api.ts';
import { membersInMonth } from '../fund-v2/membership.ts';
import { INCOME_SOURCES, validateDraft } from './draft.ts';
import type { Draft, ExpenseDraft } from './draft.ts';
import { findDuplicates, matchPayable } from './duplicates.ts';
import type { PastExpense } from './duplicates.ts';

export interface ToolCtx { supabase: SupabaseClient; refs: Refs; today: string; drafts: Map<string, Draft>; closedIds: Set<string> }

export const ERR_CLOSED_ID = '此 id 已寫入或略過，請換新的 id；已寫入的帳只能在帳本修改';
type Result = { content: string; isError: boolean };

const MAX_ROWS = 30;
const FKEY = 'fund_transactions!fund_expenses_transaction_id_fkey!inner';

// ---- 工具定義（strict：每個物件 additionalProperties:false、required 列全部欄位、可選值用 nullable）----
const S = (nullable = false) => ({ type: nullable ? ['string', 'null'] : 'string' });
const I = (nullable = false) => ({ type: nullable ? ['integer', 'null'] : 'integer' });
const obj = (properties: Record<string, unknown>) =>
  ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
// 可為 null 的列舉：Anthropic 的 strict 驗證不接受 type:['string','null'] 搭配 enum（400 invalid schema），
// 所以只宣告可為 null 的字串、在 description 列出可用值；validateDraft 會擋掉清單外的值。
const E = (values: readonly string[], description = '') =>
  ({ type: ['string', 'null'], description: `${description}${description ? '；' : ''}只能是 ${values.join(' / ')} 或 null` });
const ref = obj({ kind: { type: 'string', enum: ['storage', 'account'] }, id: I() });

const entryProps: Record<string, unknown> = {
  kind: { type: 'string', enum: ['expense', 'income', 'transfer'] },
  id: { type: 'string', description: '草稿代號；同代號再次提交＝修改該草稿' },
  date: { type: 'string', description: 'YYYY-MM-DD，不可晚於今天' },
  amount: { type: 'integer', description: '正整數（元）' },
  vendor: S(true), description: S(true), storageId: I(true), advancerId: I(true), accountId: I(true),
  tags: { type: ['array', 'null'], items: { type: 'string' } },
  voucher: S(true), note: S(true), payableId: I(true),
  source: E(INCOME_SOURCES, '僅 income 用'),
  memberId: I(true), payerId: I(true),
  method: E(['transfer', 'cash']),
  last5: S(true), handlerId: I(true),
  allocations: { type: ['array', 'null'], items: obj({ accountId: I(), amount: I() }) },
  months: { type: ['array', 'null'], items: { type: 'string' }, description: 'YYYY-MM' },
  message: S(true),
  from: { ...ref, type: ['object', 'null'] }, to: { ...ref, type: ['object', 'null'] },
  decisionRef: S(true),
  guessed: { type: ['array', 'null'], items: { type: 'string' }, description: '猜測而非使用者明說的欄位名' },
  notes: S(true),
};

const tool = (name: string, description: string, props: Record<string, unknown>, strict = true): Anthropic.Beta.BetaTool =>
  ({ name, description, strict, input_schema: obj(props) as Anthropic.Beta.BetaTool.InputSchema });

export const TOOL_DEFS: Anthropic.Beta.BetaTool[] = [
  tool('find_similar', '找過去相似的支出（依店家／關鍵字），回傳日期、店家、金額、科目、存放、代墊人、標籤與對應 id，用來參考分類習慣。',
    { vendor: S(), keyword: S(), memberId: I(true), limit: I() }),
  tool('check_duplicates', '檢查已提案的支出草稿是否與過去的帳重複，並比對可能對應的未付應付。回傳 duplicates 與 payable。',
    { draftId: S() }),
  tool('query_balances', '查某日（null＝最新）最後一筆之後的各科目、各存放位置餘額（名稱＋金額）。', { date: S(true) }),
  tool('query_totals', '加總一段期間的收入（奉納、其他收入、退款／回注）或支出，可依標籤、店家、科目篩選；小組彙整（group_summary）不計入支出。回傳 total、count 與金額最大的幾筆 top。',
    { from: S(), to: S(), kind: { type: 'string', enum: ['expense', 'income', 'all'] }, tag: S(true), vendor: S(true), accountId: I(true) }),
  tool('query_donations', '查某月（YYYY-MM）已繳奉納名單（成員、金額、該筆涵蓋月份）與該月尚未奉納的成員（不論是否過截止日）。', { month: S() }),
  tool('query_obligations', '查未付應付、借款餘額、代墊未請款（合計與明細）。', {}),
  tool('propose_entries', '提出一筆或多筆記帳草稿（支出／收入／轉帳）。只做檢查並暫存，不會寫入帳本。回傳 accepted 與 rejected（含錯誤，請修正後重新提交）。',
    // 不開 strict：Anthropic strict 最多 16 個可為 null／union 的參數，草稿有 28 個（400 too many parameters with union types）。
    // 送進來的每筆都經 toDraft／validateDraft 檢查，格式不對只會被列進 rejected。
    { entries: { type: 'array', items: obj(entryProps) } }, false),
];

// ---- helpers ----
const num = (v: unknown) => Number(v);
const first = <T>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);
const ok = (v: unknown): Result => ({ content: JSON.stringify(v), isError: false });
const bad = (msg: string): Result => ({ content: JSON.stringify({ error: msg }), isError: true });
const rows = async (q: PromiseLike<{ data: unknown; error: { message?: string } | null }>): Promise<any[]> => {
  const { data, error } = await q;
  if (error) throw new Error(error.message ?? String(error));
  return (data ?? []) as any[];
};
const PAGE = 1000;
/** 逐頁取回全部列（PostgREST 單次上限 1000）；build 需回傳新的 query，依穩定欄位排序。 */
const paged = async (build: () => any, orderCol: string): Promise<any[]> => {
  const out: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = await rows(build().order(orderCol).range(from, from + PAGE - 1));
    out.push(...page);
    if (page.length < PAGE) return out;
  }
};
const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const needDate = (s: unknown, f: string) => { if (typeof s !== 'string' || !DATE.test(s)) throw new Error(`${f} 須為 YYYY-MM-DD`); return s; };
const nameOf = (list: { id: number; name: string }[], id: number | null | undefined) => (id == null ? null : list.find((x) => x.id === id)?.name ?? null);
const esc = (s: string) => s.replace(/[,()%*\\]/g, ' ').trim(); // PostgREST or() 過濾字串中的保留字元
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const EXP_SELECT = `transaction_id, vendor, description, voucher_no, tags, advancer_id, ${FKEY}(occurred_on, title, amount, fund_lines(account_id, storage_id))`;
const flatten = (r: any) => {
  const t = first<any>(r.fund_transactions) ?? {};
  const line = first<any>(t.fund_lines);
  return {
    transactionId: num(r.transaction_id), date: String(t.occurred_on ?? ''), vendor: r.vendor ?? '', title: t.title ?? '',
    description: r.description ?? '', amount: Math.abs(num(t.amount ?? 0)), tags: (r.tags ?? []) as string[],
    voucher: r.voucher_no ?? '', advancerId: r.advancer_id == null ? null : num(r.advancer_id),
    accountId: line?.account_id == null ? null : num(line.account_id), storageId: line?.storage_id == null ? null : num(line.storage_id),
    lines: (Array.isArray(t.fund_lines) ? t.fund_lines : []) as any[],
  };
};

// ---- 各工具 ----
// 有列數上限的查詢一律先依 transaction_id 由新到舊排序，超過上限時保留最新的帳。
async function findSimilar(i: any, c: ToolCtx): Promise<Result> {
  const vendor = esc(String(i.vendor ?? '')), keyword = esc(String(i.keyword ?? ''));
  if (!vendor && !keyword) return bad('vendor 與 keyword 至少填一個');
  const limit = Math.min(10, Math.max(1, Math.trunc(Number(i.limit)) || 5));
  const conds = [vendor && `vendor.ilike.%${vendor}%`, keyword && `description.ilike.%${keyword}%`, keyword && `vendor.ilike.%${keyword}%`].filter(Boolean);
  const data = (await rows(c.supabase.from('fund_expenses').select(EXP_SELECT).or(conds.join(',')).order('transaction_id', { ascending: false }).limit(PAGE))).map(flatten);
  const memberAdv = i.memberId == null ? [] : c.refs.advancers.filter((a) => a.member_id === i.memberId).map((a) => a.id);
  const rank = (r: ReturnType<typeof flatten>) => (r.advancerId != null && memberAdv.includes(r.advancerId) ? 0 : 1);
  data.sort((a, b) => rank(a) - rank(b) || b.date.localeCompare(a.date) || b.transactionId - a.transactionId);
  return ok(data.slice(0, limit).map((r) => ({
    transactionId: r.transactionId, date: r.date, vendor: r.vendor, description: r.description, amount: r.amount,
    accountId: r.accountId, account: nameOf(c.refs.accounts, r.accountId), storageId: r.storageId, storage: nameOf(c.refs.storages, r.storageId),
    advancerId: r.advancerId, advancer: nameOf(c.refs.advancers, r.advancerId), tags: r.tags,
  })));
}

async function checkDuplicates(i: any, c: ToolCtx): Promise<Result> {
  const d = c.drafts.get(String(i.draftId));
  if (!d) return bad(`找不到草稿 ${i.draftId}`);
  if (d.kind !== 'expense') return ok({ duplicates: [], payable: null });
  const byDate = await rows(c.supabase.from('fund_expenses').select(EXP_SELECT)
    .gte('fund_transactions.occurred_on', shiftDay(d.date, -3)).lte('fund_transactions.occurred_on', shiftDay(d.date, 3))
    .order('transaction_id', { ascending: false }).limit(PAGE));
  const byVoucher = d.voucher.trim() ? await rows(c.supabase.from('fund_expenses').select(EXP_SELECT).eq('voucher_no', d.voucher.trim()).order('transaction_id', { ascending: false }).limit(MAX_ROWS)) : [];
  const seen = new Set<number>();
  const past: PastExpense[] = [];
  for (const r of [...byDate, ...byVoucher].map(flatten)) {
    if (seen.has(r.transactionId)) continue;
    seen.add(r.transactionId);
    past.push({ transaction_id: r.transactionId, occurred_on: r.date, vendor: r.vendor, amount: r.amount, voucher_no: r.voucher });
  }
  const open = (await getOpenPayables(c.supabase)).map((p: any) => ({
    id: p.id, title: p.title, amount: p.amount, template_id: p.template_id ?? null, vendor: p.vendor ?? null,
  }));
  const p = matchPayable(d, open, c.refs.templates);
  return ok({ duplicates: findDuplicates(d, past).slice(0, MAX_ROWS), payable: p && { id: p.id, title: p.title, amount: p.amount } });
}

async function queryBalances(i: any, c: ToolCtx): Promise<Result> {
  let snap: Snapshot | null;
  if (i.date == null) snap = await getLatestSnapshot(c.supabase);
  else {
    const date = needDate(i.date, 'date');
    const r = await rows(c.supabase.from('fund_tx_snapshots').select('*').lte('occurred_on', date).order('ord', { ascending: false }).limit(1));
    snap = r[0] ? toSnapshot(r[0]) : null;
  }
  return ok({
    asOf: snap?.occurred_on ?? null, total: snap?.total ?? 0, main: snap?.main ?? 0,
    accounts: c.refs.accounts.map((a) => ({ name: a.name, amount: snap?.accounts[a.id] ?? 0 })),
    storages: c.refs.storages.map((s) => ({ name: s.name, amount: snap?.storages[s.id] ?? 0 })),
  });
}

async function queryTotals(i: any, c: ToolCtx): Promise<Result> {
  const from = needDate(i.from, 'from'), to = needDate(i.to, 'to');
  if (!['expense', 'income', 'all'].includes(i.kind)) return bad('kind 須為 expense/income/all');
  const tag = i.tag ? String(i.tag) : null, vendor = i.vendor ? String(i.vendor).trim() : null;
  const accountId = i.accountId == null ? null : Number(i.accountId);
  type Item = { date: string; title: string; vendor: string; amount: number; kind: 'expense' | 'income'; account: string | null };
  const items: Item[] = [];
  const accOk = (lines: any[]) => accountId == null || lines.some((l) => num(l.account_id) === accountId);
  const acctName = (lines: any[]) => nameOf(c.refs.accounts, lines[0]?.account_id == null ? null : num(lines[0].account_id));
  if (i.kind !== 'income') {
    const r = await paged(() => c.supabase.from('fund_expenses').select(EXP_SELECT)
      .gte('fund_transactions.occurred_on', from).lte('fund_transactions.occurred_on', to), 'transaction_id');
    for (const x of r.map(flatten)) {
      if (x.date < from || x.date > to) continue;
      if (tag && !x.tags.includes(tag)) continue;
      if (vendor && x.vendor.trim() !== vendor) continue;
      if (!accOk(x.lines)) continue;
      items.push({ date: x.date, title: x.title, vendor: x.vendor, amount: x.amount, kind: 'expense', account: acctName(x.lines) });
    }
  }
  if (i.kind !== 'expense' && !tag && !vendor) { // 收入沒有標籤與店家
    const r = await paged(() => c.supabase.from('fund_transactions').select('id, type, occurred_on, title, amount, fund_lines(account_id, storage_id, amount)')
      .in('type', ['donation', 'income', 'refund']).gte('occurred_on', from).lte('occurred_on', to), 'id');
    for (const t of r) {
      const lines = Array.isArray(t.fund_lines) ? t.fund_lines : [];
      if (t.occurred_on < from || t.occurred_on > to || !accOk(lines)) continue;
      items.push({ date: t.occurred_on, title: t.title ?? '', vendor: '', amount: Math.abs(num(t.amount)), kind: 'income', account: acctName(lines) });
    }
  }
  const sum = (k: Item['kind']) => items.filter((x) => x.kind === k).reduce((s, x) => s + x.amount, 0);
  const top = [...items].sort((a, b) => b.amount - a.amount).slice(0, 10);
  const out: Record<string, unknown> = {
    total: i.kind === 'all' ? sum('income') - sum('expense') : items.reduce((s, x) => s + x.amount, 0), count: items.length, top,
  };
  if (i.kind === 'all' && (tag || vendor)) out.note = '已排除收入（收入沒有標籤與店家）';
  if (i.kind === 'all') { out.income = sum('income'); out.expense = sum('expense'); }
  return ok(out);
}

async function queryDonations(i: any, c: ToolCtx): Promise<Result> {
  const month = String(i.month ?? '');
  if (!/^\d{4}-\d{2}$/.test(month)) return bad('month 須為 YYYY-MM');
  const don = await getDonationsForMonths(c.supabase, [month]);
  const name = (id: number | null) => c.refs.members.find((m) => m.id === id)?.nickname ?? null;
  const covering = don.filter((d) => d.months.includes(month));
  const paid = covering.slice(0, MAX_ROWS)
    .map((d) => ({ memberId: d.member_id, member: name(d.member_id), amount: d.amount, months: d.months, paidOn: d.paid_on }));
  const paidIds = new Set(covering.map((d) => d.member_id));
  const unpaid = membersInMonth(c.refs.members, month).filter((m) => !paidIds.has(m.id))
    .slice(0, MAX_ROWS).map((x) => ({ id: x.id, name: x.nickname }));
  return ok({ month, paid, unpaid });
}

async function queryObligations(_i: unknown, c: ToolCtx): Promise<Result> {
  const [payables, loans, owed, unclaimed] = await Promise.all([
    getOpenPayables(c.supabase), getOutstandingLoans(c.supabase), getAdvancesOwed(c.supabase), getUnclaimedExpenses(c.supabase),
  ]);
  return ok({
    payables: payables.slice(0, MAX_ROWS).map((p: any) => ({ id: p.id, title: p.title, amount: p.amount, dueOn: p.due_on ?? null })),
    loans: loans.filter((l) => l.remaining > 0).slice(0, MAX_ROWS).map((l) => ({ id: l.loan_id, lender: l.lender_name, principal: l.principal, remaining: l.remaining })),
    advancesOwed: owed.slice(0, MAX_ROWS).map((a) => ({ advancerId: a.advancer_id, advancer: a.advancer_name, amount: a.amount })),
    unclaimed: {
      count: unclaimed.length, total: unclaimed.reduce((s, u) => s + u.amount, 0),
      items: unclaimed.slice(0, MAX_ROWS).map((u) => ({
        transactionId: u.transaction_id, date: u.occurred_on, vendor: u.vendor, title: u.title, amount: Math.abs(u.amount),
        advancer: nameOf(c.refs.advancers, u.advancer_id),
      })),
    },
  });
}

// 扁平 entry → Draft：丟掉 null，字串／陣列補預設值；缺漏的必要欄位交給 validateDraft 回報。
function toDraft(e: unknown): { draft?: Draft; errors?: string[] } {
  if (!isObj(e)) return { errors: ['entry 須為物件'] };
  const v = (k: string) => (e[k] === null ? undefined : e[k]);
  const s = (k: string) => (typeof v(k) === 'string' ? (v(k) as string) : '');
  const arr = (k: string) => (Array.isArray(v(k)) ? (v(k) as unknown[]) : []);
  const base = { id: e.id, date: e.date, amount: e.amount, guessed: arr('guessed') as string[], notes: s('notes') };
  if (typeof e.id !== 'string' || !e.id.trim()) return { errors: ['id 必須是非空字串'] };
  if (e.kind === 'expense') {
    return { draft: { kind: 'expense', ...base, vendor: s('vendor'), description: s('description'), storageId: v('storageId') ?? null,
      advancerId: v('advancerId') ?? null, accountId: v('accountId'), tags: arr('tags') as string[], voucher: s('voucher'),
      note: s('note'), payableId: v('payableId') ?? null } as unknown as ExpenseDraft };
  }
  if (e.kind === 'income') {
    if (v('method') !== 'transfer' && v('method') !== 'cash') return { errors: ['method 須為 transfer 或 cash'] };
    if (![...INCOME_SOURCES, 'loan'].includes(v('source') as string)) return { errors: ['source 不正確'] };
    return { draft: { kind: 'income', ...base, source: v('source'), memberId: v('memberId') ?? null, payerId: v('payerId') ?? null,
      method: v('method'), last5: s('last5'), handlerId: v('handlerId') ?? null, storageId: v('storageId'),
      allocations: arr('allocations'), months: arr('months'), description: s('description'), message: s('message') } as unknown as Draft };
  }
  if (e.kind === 'transfer') {
    return { draft: { kind: 'transfer', ...base, from: v('from'), to: v('to'), decisionRef: s('decisionRef') } as unknown as Draft };
  }
  return { errors: ['未知的種類'] };
}

async function proposeEntries(i: any, c: ToolCtx): Promise<Result> {
  if (!isObj(i) || !Array.isArray(i.entries)) return bad('entries 須為陣列');
  if (i.entries.length > MAX_ROWS) return bad(`一次最多 ${MAX_ROWS} 筆`);
  const conv = i.entries.map(toDraft);
  const snapshot: Snapshot | null = conv.some((x: { draft?: Draft }) => x.draft?.kind === 'transfer') ? await getLatestSnapshot(c.supabase) : null;
  const accepted: string[] = [], rejected: { id: string | null; errors: string[] }[] = [];
  conv.forEach((x: { draft?: Draft; errors?: string[] }, n: number) => {
    const raw = i.entries[n];
    const id = isObj(raw) && typeof raw.id === 'string' ? raw.id : null;
    const errors = id !== null && c.closedIds.has(id) ? [ERR_CLOSED_ID]
      : x.draft ? validateDraft(x.draft, c.refs, c.today, snapshot) : x.errors!;
    if (errors.length || !x.draft) rejected.push({ id, errors });
    else { c.drafts.set(x.draft.id, x.draft); accepted.push(x.draft.id); }
  });
  return ok({ accepted, rejected });
}

const HANDLERS: Record<string, (i: any, c: ToolCtx) => Promise<Result>> = {
  find_similar: findSimilar, check_duplicates: checkDuplicates, query_balances: queryBalances, query_totals: queryTotals,
  query_donations: queryDonations, query_obligations: queryObligations, propose_entries: proposeEntries,
};

export async function runTool(name: string, input: unknown, ctx: ToolCtx): Promise<Result> {
  const h = Object.hasOwn(HANDLERS, name) ? HANDLERS[name] : null;
  if (!h) return bad(`未知的工具：${name}`);
  try {
    return await h(isObj(input) ? input : {}, ctx);
  } catch (e) {
    return bad(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
  }
}
