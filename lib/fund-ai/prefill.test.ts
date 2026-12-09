import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expenseFormState, incomeFormState, transferFormState } from './prefill.ts';
import type { ExpenseDraft, IncomeDraft, TransferDraft } from './draft.ts';

const exp: ExpenseDraft = {
  kind: 'expense', id: 'e1', date: '2026-12-08', amount: 649, vendor: '全聯', description: '咖啡豆',
  storageId: 3, advancerId: null, accountId: 1, tags: ['廚房'], voucher: 'AB12345678', note: 'n',
  payableId: null, guessed: ['tags'], notes: '',
};

test('expenseFormState：存放支出 → from 為 storage id', () => {
  assert.deepEqual(expenseFormState(exp), {
    amount: '649', vendor: '全聯', description: '咖啡豆', from: 3, advancerId: null, tags: ['廚房'], tagsTouched: true,
    voucher: 'AB12345678', note: 'n', date: '2026-12-08', accountId: 1, more: true,
  });
});

test('expenseFormState：代墊 → from 為 advance、帶代墊人', () => {
  const s = expenseFormState({ ...exp, storageId: null, advancerId: 7 });
  assert.equal(s.from, 'advance');
  assert.equal(s.advancerId, 7);
});

test('expenseFormState：存放與代墊皆無 → from 為 null', () => {
  assert.equal(expenseFormState({ ...exp, storageId: null, advancerId: null }).from, null);
});

test('expenseFormState：不改動草稿的 tags 陣列', () => {
  const s = expenseFormState(exp);
  s.tags.push('x');
  assert.deepEqual(exp.tags, ['廚房']);
});

const inc: IncomeDraft = {
  kind: 'income', id: 'i1', date: '2026-12-05', amount: 3000, source: 'donation', memberId: 4, payerId: 5,
  method: 'transfer', last5: '12345', handlerId: null, storageId: 2,
  allocations: [{ accountId: 8, amount: 500 }], months: ['2026-11', '2026-12'], description: '', message: '加油',
  guessed: [], notes: '',
};

test('incomeFormState：奉納多月、代繳、專款', () => {
  assert.deepEqual(incomeFormState(inc), {
    source: 'donation', memberId: 4, amount: '3000', method: 'transfer', last5: '12345', handlerId: null,
    description: '', storageId: 2, alloc: { 8: '500' }, allocOpen: true, more: true,
    months: ['2026-11', '2026-12'], payerId: 5, message: '加油', date: '2026-12-05',
  });
});

test('incomeFormState：非奉納、無專款 → allocOpen false', () => {
  const s = incomeFormState({ ...inc, source: 'salon', memberId: null, payerId: null, months: [], allocations: [], method: 'cash', handlerId: 2, description: '沙龍' });
  assert.equal(s.source, 'salon');
  assert.deepEqual(s.alloc, {});
  assert.equal(s.allocOpen, false);
  assert.equal(s.handlerId, 2);
  assert.equal(s.description, '沙龍');
  assert.deepEqual(s.months, []);
});

const tr: TransferDraft = {
  kind: 'transfer', id: 't1', date: '2026-12-01', amount: 1000,
  from: { kind: 'account', id: 9 }, to: { kind: 'storage', id: 2 }, decisionRef: '第 3 次會議', guessed: [], notes: '',
};

test('transferFormState：from／to 轉成表單的 slot key', () => {
  assert.deepEqual(transferFormState(tr), {
    fromKey: 'account:9', toKey: 'storage:2', amount: '1000', ref: '第 3 次會議', date: '2026-12-01',
  });
});
