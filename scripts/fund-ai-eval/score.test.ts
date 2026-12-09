import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { Draft, ExpenseDraft, IncomeDraft, TransferDraft } from '../../lib/fund-ai/draft.ts'
import { compareCase, costUSD, draftView, matchDrafts, summarize, type EvalCase, type NameRefs } from './score.ts'

const refs: NameRefs = {
  accounts: [{ id: 1, name: '不凍結零用金' }, { id: 4, name: '小組專款（沙龍）' }],
  storages: [{ id: 10, name: '郵局' }, { id: 11, name: '現金' }],
  advancers: [{ id: 3, name: '中央蘭室' }],
  handlers: [{ id: 2, name: '艾摩爾' }],
  members: [{ id: 7, nickname: 'Ruby', real_name: '洪瑞綺' }],
}

const expense = (o: Partial<ExpenseDraft> = {}): ExpenseDraft => ({
  kind: 'expense', id: 'e1', date: '2026-09-11', amount: 187, vendor: '家樂福', description: '金紙', storageId: 11, advancerId: null,
  accountId: 4, tags: [], voucher: '', note: '', payableId: null, guessed: [], notes: '', ...o,
})
const income = (o: Partial<IncomeDraft> = {}): IncomeDraft => ({
  kind: 'income', id: 'i1', date: '2026-09-15', amount: 600, source: 'donation', memberId: 7, payerId: null, method: 'transfer', last5: '73465',
  handlerId: null, storageId: 10, allocations: [{ accountId: 1, amount: 600 }], months: ['2026-09'], description: '', message: '', guessed: [], notes: '', ...o,
})
const transfer = (o: Partial<TransferDraft> = {}): TransferDraft => ({
  kind: 'transfer', id: 't1', date: '2026-11-02', amount: 1500, from: { kind: 'storage', id: 10 }, to: { kind: 'storage', id: 11 }, decisionRef: '', guessed: [], notes: '', ...o,
})

const expExpense = { kind: 'expense', date: '2026-09-11', amount: 187, vendor: '家樂福', account: '小組專款（沙龍）', storage: '現金', advancer: null } as const
const expDonation = { kind: 'income', source: 'donation', date: '2026-09-15', amount: 600, member: ['Ruby', '洪瑞綺'], months: ['2026-09'], account: '不凍結零用金', method: 'transfer', last5: '73465', storage: '郵局' } as const

test('draftView maps ids to names for every draft kind', () => {
  assert.deepEqual(draftView(expense({ advancerId: 3 }), refs), { kind: 'expense', date: '2026-09-11', amount: 187, vendor: '家樂福', account: '小組專款（沙龍）', storage: '現金', advancer: '中央蘭室' })
  const v = draftView(income({ handlerId: 2 }), refs)
  assert.deepEqual([v.member, v.handler, v.storage, v.account, v.months], [['Ruby', '洪瑞綺'], '艾摩爾', '郵局', '不凍結零用金', ['2026-09']])
  assert.deepEqual(draftView(transfer({ to: { kind: 'account', id: 4 } }), refs), { kind: 'transfer', date: '2026-11-02', amount: 1500, from: 'storage:郵局', to: 'account:小組專款（沙龍）' })
  assert.equal(draftView(expense({ storageId: 99 }), refs).storage, '#99')
})

test('compareCase: all fields agree; vendor is loose, member accepts nickname or real name, months ignore order', () => {
  const r = compareCase({ id: 'c', expected: [expExpense, { ...expDonation, months: ['2026-09'] }] as never },
    [income({ months: ['2026-09'] }), expense({ vendor: '【家樂福】新店店' })], refs)
  assert.deepEqual(r.fields.filter((f) => !f.ok), [])
  assert.equal(r.fields.length, 7 + 10)
  assert.deepEqual([r.missing, r.extra], [[], []])
  const multi = compareCase({ id: 'm', expected: [{ ...expDonation, months: ['2026-01', '2025-12'], member: ['洪瑞綺'] }] as never }, [income({ months: ['2025-12', '2026-01'] })], refs)
  assert.equal(multi.fields.every((f) => f.ok), true)
})

test('compareCase: mismatches record guessed by draft key; advancer null expected; missing and extra drafts', () => {
  const r = compareCase({ id: 'c', expected: [expExpense] as never }, [expense({ storageId: 10, accountId: 1, advancerId: 3, guessed: ['storageId', 'account'] })], refs)
  const bad = r.fields.filter((f) => !f.ok).map((f) => [f.field, f.actual, f.guessed])
  assert.deepEqual(bad, [['account', '不凍結零用金', true], ['storage', '郵局', true], ['advancer', '中央蘭室', false]])

  const inc = compareCase({ id: 'i', expected: [expDonation] as never }, [income({ allocations: [{ accountId: 4, amount: 600 }], guessed: ['allocations'] })], refs)
  assert.deepEqual(inc.fields.filter((f) => !f.ok).map((f) => [f.field, f.guessed]), [['account', true]])

  const none = compareCase({ id: 'n', expected: [expExpense, expDonation] as never }, [expense(), transfer()], refs)
  assert.deepEqual(none.missing, [1])
  assert.equal(none.fields.filter((f) => f.entry === 1).every((f) => !f.ok && !f.guessed && f.actual === undefined), true)
  assert.deepEqual(none.extra, ['transfer 2026-11-02 1500'])
})

test('matchDrafts pairs by kind+amount before order', () => {
  const drafts: Draft[] = [expense({ id: 'a', amount: 237 }), expense({ id: 'b', amount: 250 })]
  assert.deepEqual(matchDrafts([{ kind: 'expense', date: '2026-10-11', amount: 250 }, { kind: 'expense', date: '2026-10-11', amount: 237 }], drafts), [1, 0])
  assert.deepEqual(matchDrafts([{ kind: 'income', date: '2026-10-11', amount: 1 }], drafts), [null])
  assert.deepEqual(matchDrafts([{ kind: 'expense', date: '2026-09-11', amount: 1 }], drafts), [0])
})

test('summarize: agreement percent and mismatches not flagged as guessed', () => {
  const a = compareCase({ id: 'a', expected: [expExpense] as never }, [expense()], refs)
  const b = compareCase({ id: 'b', expected: [expExpense] as never }, [expense({ storageId: 10, accountId: 1, guessed: ['storageId'] })], refs)
  assert.deepEqual(summarize([a, b]), { fields: 14, ok: 12, pct: 85.7, mismatches: 2, unflagged: 1, missingEntries: 0, extraDrafts: 0 })
  assert.equal(summarize([]).pct, 0)
})

test('costUSD prices Sonnet 5.5 tokens per million', () => {
  assert.equal(costUSD({ input_tokens: 1e6, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, calls: 1 }), 2)
  assert.equal(costUSD({ input_tokens: 0, output_tokens: 1e6, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, calls: 1 }), 10)
  assert.ok(Math.abs(costUSD({ input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 4000, cache_read_input_tokens: 20000, calls: 2 }) - 0.019) < 1e-9) // 2000+5000+2000+10000 µ$
})

test('cases.json: 30 cases in the brief mix, dates never after today', () => {
  const { cases } = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8')) as { cases: EvalCase[] }
  assert.equal(cases.length, 30)
  assert.equal(new Set(cases.map((c) => c.id)).size, 30)
  const n = (cat: string) => cases.filter((c) => c.category === cat).length
  assert.deepEqual({ expense: n('expense') + n('advance'), advance: n('advance'), donation: n('donation') + n('donation-multi-month'), multiMonth: n('donation-multi-month'), income: n('income'), transfer: n('transfer'), multi: n('multi') },
    { expense: 15, advance: 4, donation: 6, multiMonth: 2, income: 4, transfer: 2, multi: 3 })
  for (const c of cases) {
    assert.ok(c.text && c.rows.length && c.expected.length, c.id)
    assert.equal(c.expected.length, c.category === 'multi' ? c.rows.length : 1, c.id)
    for (const e of c.expected) assert.ok(e.date <= c.today && /^\d{4}-\d{2}-\d{2}$/.test(e.date), c.id)
  }
  for (const c of cases.filter((x) => x.category === 'multi')) assert.ok(c.expected.length >= 2 && c.expected.length <= 3, c.id)
  for (const c of cases.filter((x) => x.category === 'advance')) assert.equal(c.expected[0].advancer, '中央蘭室', c.id)
  for (const c of cases.filter((x) => x.category === 'donation-multi-month')) assert.ok(c.expected[0].months!.length >= 2, c.id)
})
