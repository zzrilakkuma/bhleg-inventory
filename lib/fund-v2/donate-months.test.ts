import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickMonths } from './donate-months.ts';

test('pickMonths: 沒給月份就用日期所在月份', () => {
  assert.deepEqual(pickMonths(undefined, '2026-12-10'), ['2026-12']);
});
test('pickMonths: 合法月份排序後回傳', () => {
  assert.deepEqual(pickMonths(['2026-12', '2026-11'], '2026-12-10'), ['2026-11', '2026-12']);
});
test('pickMonths: 空陣列、重複、格式錯、超過 12 個都拒絕', () => {
  assert.equal(pickMonths([], '2026-12-10'), null);
  assert.equal(pickMonths(['2026-12', '2026-12'], '2026-12-10'), null);
  assert.equal(pickMonths(['2026-13'], '2026-12-10'), null);
  assert.equal(pickMonths(['12月'], '2026-12-10'), null);
  assert.equal(pickMonths(Array.from({ length: 13 }, (_, i) => `2025-${String((i % 12) + 1).padStart(2, '0')}`), '2026-12-10'), null);
  assert.equal(pickMonths('2026-12', '2026-12-10'), null);
});
