import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicates, matchPayable } from './duplicates.ts';
import type { PastExpense, OpenPayable } from './duplicates.ts';
import type { ExpenseDraft } from './draft.ts';
import type { FundTemplate } from '../fund.ts';

const draft = (o: Partial<ExpenseDraft> = {}): ExpenseDraft => ({
  kind: 'expense', id: 'd1', date: '2026-12-10', amount: 1000, vendor: '全聯',
  description: '', storageId: null, advancerId: null, accountId: 1, tags: [], voucher: '',
  note: '', payableId: null, guessed: [], notes: '', ...o,
});
const past = (o: Partial<PastExpense> = {}): PastExpense => ({
  transaction_id: 1, occurred_on: '2026-11-01', vendor: '其他', amount: 1, voucher_no: '', ...o,
});
const payable = (o: Partial<OpenPayable> = {}): OpenPayable => ({
  id: 1, title: 't', amount: 1000, template_id: null, vendor: '全聯', ...o,
});
const tpl = (o: Partial<FundTemplate> = {}): FundTemplate => ({
  id: 10, name: 'n', kind: 'expense', vendor: '台電', description: null, tags: [],
  storage_name: null, advancer_name: null, default_amount: null, active: true,
  sort_order: 0, recurring: false, due_day: null, ...o,
});

test('voucher match ignores whitespace and case', () => {
  const r = findDuplicates(draft({ voucher: 'ab 12345 678' }), [past({ transaction_id: 5, voucher_no: 'AB12345678' })]);
  assert.deepEqual(r, [{ transactionId: 5, reason: 'voucher' }]);
});
test('empty voucher never matches', () => {
  assert.deepEqual(findDuplicates(draft({ voucher: '  ' }), [past({ voucher_no: ' ' })]), []);
});
test('vendor-amount within 3 days', () => {
  const r = findDuplicates(draft(), [past({ transaction_id: 2, vendor: ' 全聯 ', amount: 1000, occurred_on: '2026-12-07' })]);
  assert.deepEqual(r, [{ transactionId: 2, reason: 'vendor-amount' }]);
});
test('4 days apart is not a duplicate', () => {
  assert.deepEqual(findDuplicates(draft(), [past({ vendor: '全聯', amount: 1000, occurred_on: '2026-12-06' })]), []);
});
test('different amount or vendor is not a duplicate', () => {
  assert.deepEqual(findDuplicates(draft(), [
    past({ vendor: '全聯', amount: 999, occurred_on: '2026-12-10' }),
    past({ transaction_id: 3, vendor: '好市多', amount: 1000, occurred_on: '2026-12-10' }),
  ]), []);
});
test('voucher match reported once', () => {
  const r = findDuplicates(draft({ voucher: 'X1' }), [past({ transaction_id: 7, voucher_no: 'x1', vendor: '全聯', amount: 1000, occurred_on: '2026-12-10' })]);
  assert.deepEqual(r, [{ transactionId: 7, reason: 'voucher' }]);
});
test('matchPayable by payable vendor and exact amount', () => {
  assert.equal(matchPayable(draft(), [payable()], [])?.id, 1);
});
test('matchPayable falls back to template vendor', () => {
  const p = payable({ id: 2, vendor: null, template_id: 10, amount: 1000 });
  assert.equal(matchPayable(draft({ vendor: '台電' }), [p], [tpl()])?.id, 2);
  assert.equal(matchPayable(draft({ vendor: '全聯' }), [p], [tpl()]), null);
});
test('matchPayable amount within 5%', () => {
  assert.equal(matchPayable(draft({ amount: 1050 }), [payable()], [])?.id, 1);
  assert.equal(matchPayable(draft({ amount: 1051 }), [payable()], []), null);
});
test('matchPayable picks smallest id; null when none', () => {
  const r = matchPayable(draft(), [payable({ id: 9 }), payable({ id: 3 }), payable({ id: 5 })], []);
  assert.equal(r?.id, 3);
  assert.equal(matchPayable(draft(), [], []), null);
});
