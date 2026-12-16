import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemSaveErrorText } from './inventory.ts';

test('a duplicate item name explains itself; other errors keep the generic text', () => {
  assert.equal(itemSaveErrorText({ code: '23505', message: 'duplicate key … items_name_norm_idx' }), '已有同名物品，請直接選那個物品');
  assert.equal(itemSaveErrorText({ code: '42501', message: 'rls' }), '新增物品失敗，請稍後再試');
  assert.equal(itemSaveErrorText(new Error('x')), '新增物品失敗，請稍後再試');
});
