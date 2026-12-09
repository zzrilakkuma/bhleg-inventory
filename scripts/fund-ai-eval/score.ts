// 品質樣本的比對與計分（純函式，無 I/O）。草稿的參照 id 透過 refs 轉回名稱，再與 cases.json 的期望值比對。
import type { Draft } from '../../lib/fund-ai/draft.ts'
import type { TurnUsage } from '../../lib/fund-ai/agent.ts'

type Named = { id: number; name: string }
export interface NameRefs {
  accounts: Named[]; storages: Named[]; advancers: Named[]; handlers: Named[]
  members: { id: number; nickname: string; real_name: string | null }[]
}

/** 期望欄位。只比對有列出的欄位；advancer: null 表示「不應有代墊人」。 */
export interface Expected {
  kind: 'expense' | 'income' | 'transfer'; date: string; amount: number
  vendor?: string; account?: string; storage?: string; advancer?: string | null
  source?: string; member?: string[]; method?: 'transfer' | 'cash'; last5?: string; handler?: string; months?: string[]
  from?: string; to?: string // 'storage:郵局' / 'account:不凍結零用金'
}
export type Category = 'expense' | 'advance' | 'donation' | 'donation-multi-month' | 'income' | 'transfer' | 'multi' | 'photo'
export interface EvalCase { id: string; category: Category; rows: number[]; today: string; text: string; expected: Expected[]; photo?: string }

export type Field = keyof Expected
export interface FieldResult { entry: number; field: Field; expected: unknown; actual: unknown; ok: boolean; guessed: boolean }
export interface CaseResult { id: string; fields: FieldResult[]; missing: number[]; extra: string[] }

/** 期望欄位 → 草稿上的欄位名（AI 在 guessed 裡用的是草稿欄位名）。 */
const DRAFT_KEY: Record<Field, string> = {
  kind: 'kind', date: 'date', amount: 'amount', vendor: 'vendor', account: 'accountId', storage: 'storageId', advancer: 'advancerId',
  source: 'source', member: 'memberId', method: 'method', last5: 'last5', handler: 'handlerId', months: 'months', from: 'from', to: 'to',
}
const guessKeys = (field: Field, kind: Expected['kind']): string[] =>
  field === 'account' && kind === 'income' ? ['allocations', 'account', 'accountId'] : [DRAFT_KEY[field], field]

const nameOf = (xs: Named[], id: number | null | undefined) => (id == null ? null : xs.find((x) => x.id === id)?.name ?? `#${id}`)

/** 草稿 → 以名稱表示的欄位值（與 Expected 同鍵）。 */
export function draftView(d: Draft, refs: NameRefs): Record<string, unknown> {
  if (d.kind === 'expense') {
    return { kind: d.kind, date: d.date, amount: d.amount, vendor: d.vendor, account: nameOf(refs.accounts, d.accountId),
      storage: nameOf(refs.storages, d.storageId), advancer: nameOf(refs.advancers, d.advancerId) }
  }
  if (d.kind === 'income') {
    const m = d.memberId == null ? null : refs.members.find((x) => x.id === d.memberId)
    return { kind: d.kind, date: d.date, amount: d.amount, source: d.source,
      member: m ? [m.nickname, m.real_name].filter(Boolean) : d.memberId == null ? null : [`#${d.memberId}`],
      method: d.method, last5: d.last5 || null, handler: nameOf(refs.handlers, d.handlerId), storage: nameOf(refs.storages, d.storageId),
      account: (d.allocations ?? []).map((a) => nameOf(refs.accounts, a.accountId)).sort().join('+') || null, months: d.months ?? [] }
  }
  const slot = (s: { kind: 'storage' | 'account'; id: number }) =>
    `${s.kind}:${nameOf(s.kind === 'storage' ? refs.storages : refs.accounts, s.id)}`
  return { kind: d.kind, date: d.date, amount: d.amount, from: d.from ? slot(d.from) : null, to: d.to ? slot(d.to) : null }
}

const norm = (s: string) => s.normalize('NFKC').replace(/[\s【】「」()（）\-]/g, '').toLowerCase()

export function fieldOk(field: Field, expected: unknown, actual: unknown): boolean {
  if (field === 'vendor') {
    if (typeof actual !== 'string' || !actual.trim()) return false
    const a = norm(actual), e = norm(String(expected))
    return a.includes(e) || e.includes(a)
  }
  if (field === 'member') return Array.isArray(actual) && (expected as string[]).some((n) => actual.includes(n))
  if (field === 'months') return Array.isArray(actual) && [...actual].sort().join() === [...(expected as string[])].sort().join()
  return (expected ?? null) === (actual ?? null)
}

/** 依序替每個期望項目找草稿：同種類同金額 → 同種類同日期 → 同種類，各草稿只用一次。 */
export function matchDrafts(expected: Expected[], drafts: Draft[]): (number | null)[] {
  const used = new Set<number>()
  const pick = (pred: (d: Draft) => boolean) => {
    const i = drafts.findIndex((d, j) => !used.has(j) && pred(d))
    if (i >= 0) used.add(i)
    return i >= 0 ? i : null
  }
  return expected.map((e) =>
    pick((d) => d.kind === e.kind && d.amount === e.amount) ?? pick((d) => d.kind === e.kind && d.date === e.date) ?? pick((d) => d.kind === e.kind))
}

export function compareCase(c: Pick<EvalCase, 'id' | 'expected'>, drafts: Draft[], refs: NameRefs): CaseResult {
  const match = matchDrafts(c.expected, drafts)
  const fields: FieldResult[] = []
  const missing: number[] = []
  c.expected.forEach((e, entry) => {
    const di = match[entry]
    const d = di == null ? null : drafts[di]
    if (!d) missing.push(entry)
    const view = d ? draftView(d, refs) : {}
    const guessed = d?.guessed ?? []
    for (const field of Object.keys(e) as Field[]) {
      const actual = view[field]
      const ok = d ? fieldOk(field, e[field], actual) : false
      fields.push({ entry, field, expected: e[field], actual: d ? actual : undefined, ok, guessed: !!d && guessKeys(field, e.kind).some((k) => guessed.includes(k)) })
    }
  })
  const usedIdx = new Set(match.filter((x): x is number => x != null))
  const extra = drafts.filter((_, i) => !usedIdx.has(i)).map((d) => `${d.kind} ${d.date} ${d.amount}`)
  return { id: c.id, fields, missing, extra }
}

export interface Summary { fields: number; ok: number; pct: number; mismatches: number; unflagged: number; missingEntries: number; extraDrafts: number }

/** 一致率＝相符欄位／全部期望欄位。unflagged＝不相符且未列在 guessed 的欄位數（目標 0）。 */
export function summarize(results: CaseResult[]): Summary {
  const all = results.flatMap((r) => r.fields)
  const ok = all.filter((f) => f.ok).length
  const bad = all.filter((f) => !f.ok)
  return {
    fields: all.length, ok, pct: all.length ? Math.round((ok / all.length) * 1000) / 10 : 0,
    mismatches: bad.length, unflagged: bad.filter((f) => !f.guessed).length,
    missingEntries: results.reduce((n, r) => n + r.missing.length, 0), extraDrafts: results.reduce((n, r) => n + r.extra.length, 0),
  }
}

/**
 * Claude Sonnet 5.5 每百萬 token 美元價（取自 claude-api skill 的 shared/models.md 與 prompt-caching.md，
 * 2026-12 讀取，未向線上價目表驗證）：輸入 $2、輸出 $10、快取讀取 $0.10、5 分鐘快取寫入 1.25× = $2.50。
 * runTurn 開了 server-side fallback；若改由其他模型回應，實際價格可能不同，以 Anthropic 後台為準。
 */
export const PRICES_PER_MTOK = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 }

export function costUSD(u: TurnUsage): number {
  const p = PRICES_PER_MTOK
  return (u.input_tokens * p.input + u.output_tokens * p.output + u.cache_read_input_tokens * p.cacheRead + u.cache_creation_input_tokens * p.cacheWrite) / 1e6
}

export const COST_CAP_USD = 2

export function formatCase(c: Pick<EvalCase, 'id' | 'text'>, r: CaseResult): string {
  const lines = [`${c.id} ${r.fields.filter((f) => f.ok).length}/${r.fields.length}  ${c.text}`]
  for (const i of r.missing) lines.push(`  ✗ 第 ${i + 1} 筆沒有對應的草稿`)
  for (const f of r.fields.filter((x) => !x.ok)) {
    lines.push(`  ✗ [${f.entry + 1}] ${f.field}: 期望 ${JSON.stringify(f.expected)} 實際 ${JSON.stringify(f.actual)}${f.guessed ? '（有標 guessed）' : '（未標 guessed）'}`)
  }
  for (const x of r.extra) lines.push(`  + 多出的草稿 ${x}`)
  return lines.join('\n')
}
