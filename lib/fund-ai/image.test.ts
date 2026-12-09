import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize } from './image.ts';

test('fitSize：長邊縮到 1568，比例不變', () => {
  assert.deepEqual(fitSize(4032, 3024), { w: 1568, h: 1176 });
  assert.deepEqual(fitSize(3024, 4032), { w: 1176, h: 1568 });
});

test('fitSize：小圖不放大', () => {
  assert.deepEqual(fitSize(800, 600), { w: 800, h: 600 });
  assert.deepEqual(fitSize(1568, 1000), { w: 1568, h: 1000 });
});

test('fitSize：自訂長邊上限', () => {
  assert.deepEqual(fitSize(2000, 1000, 1000), { w: 1000, h: 500 });
});
