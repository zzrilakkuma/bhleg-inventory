import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftToWrite, validateDraft } from './draft.ts';
import type { ExpenseDraft, IncomeDraft, TransferDraft, Draft } from './draft.ts';
import { buildIncomeWrite } from '../fund-v2/income.ts';
import { buildTransferWrite, slotsFrom } from '../fund-v2/transfer.ts';
import type { Refs, Snapshot } from '../fund-v2/api.ts';

const refs = {
  accounts: [
    { id: 1, name: '不凍結零用金', kind: 'main', default_storage_id: 10, active: true, sort_order: 1 },
    { id: 5, name: '廚房', kind: 'group', default_storage_id: 11, active: true, sort_order: 5 },
    { id: 6, name: '緊急應變', kind: 'reserve', default_storage_id: 10, active: true, sort_order: 6 },
  ],
  storages: [
    { id: 10, name: '郵局', active: true, sort_order: 1 },
    { id: 11, name: '現金', active: true, sort_order: 2 },
    { id: 12, name: '舊戶', active: false, sort_order: 3 },
    { id: 13, name: '現金（廚房）', active: true, sort_order: 4 },
  ],
  members: [{ id: 7, nickname: '小明', real_name: null, role: '巢穴人', default_last5: '12345', active: true, sort_order: 1, joined_at: null, left_at: null, exit_note: null, user_id: null }],
  handlers: [{ id: 2, name: '阿美', active: true, sort_order: 1 }],
  advancers: [{ id: 3, name: '阿傑', active: true, sort_order: 1, member_id: null }],
  tags: [], templates: [], settings: {},
} as unknown as Refs;
const today = '2026-12-09';
const snap = { transaction_id: 1, ord: 1, occurred_on: '2026-12-01', total: 0, main: 1000, accounts: { 6: 300 }, storages: { 10: 9999, 11: 100 } } as Snapshot;

const exp = (o: Partial<ExpenseDraft> = {}): ExpenseDraft => ({
  kind: 'expense', id: 'e1', date: '2026-12-01', amount: 649, vendor: '全聯', description: '清潔用品',
  storageId: 10, advancerId: null, accountId: 1, tags: [], voucher: '', note: '', payableId: null, guessed: [], notes: '', ...o,
});
const inc = (o: Partial<IncomeDraft> = {}): IncomeDraft => ({
  kind: 'income', id: 'i1', date: '2026-12-01', amount: 800, source: 'salon', memberId: null, payerId: null,
  method: 'transfer', last5: '', handlerId: null, storageId: 10, allocations: [], months: [], description: '十月沙龍',
  message: '', guessed: [], notes: '', ...o,
});
const trf = (o: Partial<TransferDraft> = {}): TransferDraft => ({
  kind: 'transfer', id: 't1', date: '2026-12-01', amount: 500, from: { kind: 'storage', id: 10 },
  to: { kind: 'storage', id: 11 }, decisionRef: '', guessed: [], notes: '', ...o,
});

test('expense draft with advancer becomes off-ledger unclaimed', () => {
  const w = draftToWrite(exp({ storageId: null, advancerId: 3 }), refs, null);
  assert.equal((w.tx as { off_ledger?: boolean }).off_ledger, true);
  assert.equal(w.lines.length, 0);
  assert.equal(w.sub?.row.claim_status, 'unclaimed');
});
test('expense draft with storage writes one negative line', () => {
  const w = draftToWrite(exp(), refs, null);
  assert.deepEqual(w.lines, [{ account_id: 1, storage_id: 10, amount: -649 }]);
});
test('donation draft covering two months', () => {
  const w = draftToWrite(inc({ source: 'donation', memberId: 7, last5: '12345', months: ['2026-12', '2027-01'], amount: 3000 }), refs, null);
  assert.equal(w.sub?.table, 'fund_donations');
  assert.deepEqual(w.sub?.row.months, ['2026-12', '2027-01']);
});
test('salon income draft allocates remainder to main', () => {
  const d = inc({ seq: undefined } as Partial<IncomeDraft>);
  const w = draftToWrite(d, refs, null, 4);
  const e = buildIncomeWrite({
    source: 'salon', amount: 800, date: '2026-12-01', method: 'transfer', last5: '', storage: refs.storages[0],
    allocations: [], months: [], message: '', description: '十月沙龍', refs, seq: 4,
  });
  assert.deepEqual(w, e);
  assert.deepEqual(w.lines, [{ account_id: 1, storage_id: 10, amount: 800 }]);
});
test('transfer draft matches buildTransferWrite', () => {
  const snap = { transaction_id: 1, ord: 1, occurred_on: '2026-12-01', total: 0, main: 0, accounts: {}, storages: { 10: 9999 } } as Snapshot;
  const w = draftToWrite(trf({ decisionRef: '第3次會議' }), refs, snap, 2);
  const slots = slotsFrom(snap, refs);
  const e = buildTransferWrite(slots.find((s) => s.kind === 'storage' && s.id === 10)!, slots.find((s) => s.kind === 'storage' && s.id === 11)!, 500, '2026-12-01', refs, '第3次會議', 2);
  assert.deepEqual(w, e);
});
test('validateDraft accepts a good draft', () => {
  assert.deepEqual(validateDraft(exp(), refs, today), []);
  assert.deepEqual(validateDraft(inc(), refs, today), []);
  assert.deepEqual(validateDraft(trf(), refs, today, snap), []);
});
test('validateDraft rejects unknown or inactive ids', () => {
  const a = validateDraft(inc({ source: 'donation', memberId: 99, months: ['2026-12'] }), refs, today);
  assert.ok(a.some((e) => e.includes('memberId')));
  const b = validateDraft(exp({ storageId: 12 }), refs, today);
  assert.ok(b.some((e) => e.includes('storageId')));
});
test('validateDraft rejects future dates and non-positive amounts', () => {
  assert.ok(validateDraft(exp({ date: '2026-12-10' }), refs, today).some((e) => e.includes('date')));
  assert.ok(validateDraft(exp({ amount: 0 }), refs, today).some((e) => e.includes('amount')));
  assert.ok(validateDraft(exp({ amount: 1.5 }), refs, today).some((e) => e.includes('amount')));
});
test('validateDraft：其他收入要寫是什麼錢（同表單）', () => {
  assert.ok(validateDraft(inc({ source: 'other', description: ' ' }), refs, today).some((x) => x.includes('是什麼錢')));
  assert.ok(!validateDraft(inc({ source: 'other', description: '二手義賣' }), refs, today).some((x) => x.includes('是什麼錢')));
});
test('validateDraft rejects loan income', () => {
  const e = validateDraft(inc({ source: 'loan' as unknown as 'salon' }), refs, today);
  assert.ok(e.some((x) => x.includes('不支援借款')));
});
test('expense without storage and advancer is invalid', () => {
  assert.ok(validateDraft(exp({ storageId: null, advancerId: null }), refs, today).includes('缺少存放或代墊人'));
});
test('donation needs member and months; transfer needs distinct ends', () => {
  const e = validateDraft(inc({ source: 'donation' }), refs, today);
  assert.ok(e.some((x) => x.includes('memberId')) && e.some((x) => x.includes('months')));
  const t = validateDraft(trf({ to: { kind: 'storage', id: 10 } }), refs, today, snap);
  assert.ok(t.some((x) => x.includes('to')));
});
test('draftToWrite throws on invalid draft', () => {
  assert.throws(() => draftToWrite(exp({ amount: 0 }) as Draft, refs, null));
});

test('transfer: insufficient balance, reserve without ref, main shortfall', () => {
  assert.ok(validateDraft(trf({ from: { kind: 'storage', id: 11 }, to: { kind: 'storage', id: 10 }, amount: 500 }), refs, today, snap).includes('來源餘額不足'));
  const r = validateDraft(trf({ from: { kind: 'account', id: 6 }, to: { kind: 'storage', id: 10 }, amount: 100 }), refs, today, snap);
  assert.ok(r.some((e) => e.includes('依據')));
  assert.deepEqual(validateDraft(trf({ from: { kind: 'account', id: 6 }, to: { kind: 'storage', id: 10 }, amount: 100, decisionRef: '第3次會議' }), refs, today, snap), []);
  assert.ok(validateDraft(trf({ to: { kind: 'account', id: 5 }, amount: 2000 }), refs, today, snap).includes('不凍結零用金不足'));
});
test('transfer: main account endpoint and missing snapshot rejected', () => {
  const m = validateDraft(trf({ to: { kind: 'account', id: 1 } }), refs, today, snap);
  assert.ok(m.some((e) => e.startsWith('to：')));
  assert.ok(validateDraft(trf(), refs, today).includes('缺少餘額資料，無法驗證轉帳'));
  assert.ok(validateDraft(trf(), refs, today, null).includes('缺少餘額資料，無法驗證轉帳'));
  assert.throws(() => draftToWrite(trf({ to: { kind: 'account', id: 1 } }), refs, snap));
});
test('validateDraft never throws on malformed drafts', () => {
  const bad = [
    { kind: 'income', id: 'x', date: '2026-12-01', amount: 5, source: 'donation' },
    { kind: 'transfer', date: '2026-12-01', amount: 5 },
    { kind: 'bogus' }, null, {},
  ];
  for (const b of bad) {
    let r: string[] = [];
    assert.doesNotThrow(() => { r = validateDraft(b as unknown as Draft, refs, today, snap); });
    assert.ok(r.length > 0);
  }
  assert.deepEqual(validateDraft({ kind: 'bogus' } as unknown as Draft, refs, today), ['未知的種類']);
});

test('validateDraft: income source enum membership', () => {
  assert.deepEqual(validateDraft(inc({ source: 'event' }), refs, today), []);
  assert.ok(validateDraft(inc({ source: 'income' as never }), refs, today).includes('source：不支援的收入來源'));
  assert.ok(validateDraft(inc({ source: 'loan' as never }), refs, today).includes('source 不支援借款'));
});

test('validateDraft: donation method must be transfer or cash', () => {
  const don = (method: unknown) => validateDraft(inc({ source: 'donation', memberId: 7, last5: '12345', months: ['2026-12'], method: method as never }), refs, today);
  assert.ok(!don('transfer').some((e) => e.startsWith('method')));
  assert.ok(don('card').includes('method 奉納須為 transfer 或 cash'));
  assert.ok(don(null).includes('method 奉納須為 transfer 或 cash'));
});

// I-1：草稿驗證與表單一致
test('expense: reserve account, storage outside the account, blank vendor are rejected', () => {
  assert.ok(validateDraft(exp({ accountId: 6 }), refs, today).some((e) => e.startsWith('accountId')));
  assert.ok(validateDraft(exp({ storageId: 13 }), refs, today).some((e) => e.startsWith('storageId')));
  assert.deepEqual(validateDraft(exp({ accountId: 5, storageId: 13 }), refs, today), []);
  assert.ok(validateDraft(exp({ vendor: '  ' }), refs, today).some((e) => e.startsWith('vendor')));
});
test('expense advance: accountId not required, written to main', () => {
  const d = exp({ storageId: null, advancerId: 3, accountId: 999 });
  assert.deepEqual(validateDraft(d, refs, today), []);
  assert.doesNotThrow(() => draftToWrite(d, refs, null));
  assert.deepEqual(validateDraft(exp({ storageId: null, advancerId: 3, accountId: 6 }), refs, today), []);
});
test('income: non-donation storage must be 郵局／現金', () => {
  assert.ok(validateDraft(inc({ storageId: 13 }), refs, today).some((e) => e.startsWith('storageId')));
  assert.deepEqual(validateDraft(inc({ storageId: 11 }), refs, today), []);
});
test('donation: storage derived from method; cash needs handler', () => {
  const base = { source: 'donation' as const, memberId: 7, months: ['2026-12'], amount: 1000 };
  const t = draftToWrite(inc({ ...base, method: 'transfer', storageId: 11 }), refs, null);
  assert.deepEqual(t.lines.map((l) => l.storage_id), [10]);
  const c = draftToWrite(inc({ ...base, method: 'cash', handlerId: 2, storageId: 999 }), refs, null);
  assert.deepEqual(c.lines.map((l) => l.storage_id), [11]);
  assert.ok(validateDraft(inc({ ...base, method: 'cash', handlerId: null }), refs, today).some((e) => e.startsWith('handlerId')));
});
test('income allocations: group/special only, positive, within amount', () => {
  assert.deepEqual(validateDraft(inc({ allocations: [{ accountId: 5, amount: 300 }] }), refs, today), []);
  assert.ok(validateDraft(inc({ allocations: [{ accountId: 1, amount: 300 }] }), refs, today).some((e) => e.startsWith('allocations[0].accountId')));
  assert.ok(validateDraft(inc({ allocations: [{ accountId: 6, amount: 300 }] }), refs, today).some((e) => e.startsWith('allocations[0].accountId')));
  assert.ok(validateDraft(inc({ allocations: [{ accountId: 5, amount: 0 }] }), refs, today).some((e) => e.startsWith('allocations[0].amount')));
  assert.ok(validateDraft(inc({ allocations: [{ accountId: 5, amount: -5 }] }), refs, today).some((e) => e.startsWith('allocations[0].amount')));
  assert.ok(validateDraft(inc({ allocations: [{ accountId: 5, amount: 900 }] }), refs, today).some((e) => e.startsWith('allocations')));
});
test('months entries must be YYYY-MM', () => {
  const d = inc({ source: 'donation', memberId: 7, months: ['2026-1'] });
  assert.ok(validateDraft(d, refs, today).some((e) => e.startsWith('months')));
  assert.ok(validateDraft(inc({ source: 'donation', memberId: 7, months: [202612 as unknown as string] }), refs, today).some((e) => e.startsWith('months')));
});
