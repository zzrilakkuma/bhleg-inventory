import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staggerDelay, STAGGER_MAX_ITEMS } from './motion.ts';

test('staggerDelay grows by STAGGER_STEP', () => {
  assert.equal(staggerDelay(0), 0);
  assert.equal(staggerDelay(1), 0.03);
});

test('staggerDelay caps at STAGGER_MAX_ITEMS', () => {
  assert.equal(staggerDelay(50), staggerDelay(STAGGER_MAX_ITEMS));
});

test('staggerDelay clamps negatives to 0', () => {
  assert.equal(staggerDelay(-3), 0);
});
