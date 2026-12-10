import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, checkBody, createRateLimiter, taipeiNow, responseErrorText, fetchErrorText } from './limits.ts';

const img = (len = 100) => ({ mediaType: 'image/jpeg', data: 'A'.repeat(len) });

test('checkBody: 4 張圖片', () => {
  assert.equal(checkBody({ text: 'x', images: [img(), img(), img(), img()] }, 1000), '最多 3 張圖片');
});
test('checkBody: 單張超過 400KB（base64 長度 × 3/4）', () => {
  const big = Math.ceil((LIMITS.maxImageBytes + 1) * 4 / 3);
  assert.equal(checkBody({ text: 'x', images: [img(big)] }, 1000), '圖片太大');
  assert.equal(checkBody({ text: 'x', images: [img(100)] }, 1000), null);
});
test('checkBody: body 超過 3.5MB', () => {
  assert.equal(checkBody({ text: 'x', images: [] }, LIMITS.maxBodyBytes + 1), '對話太長，請開新對話');
});
test('checkBody: 缺文字且無圖', () => {
  assert.equal(checkBody({ text: '  ', images: [] }, 100), '請輸入文字或附上圖片');
  assert.equal(checkBody({ text: '', images: [img()] }, 100), null);
});

test('rate limiter: 第 11 次 false，61 秒後恢復', () => {
  let t = 1_000_000;
  const ok = createRateLimiter(10, () => t);
  for (let i = 0; i < 10; i++) assert.equal(ok('u1'), true);
  assert.equal(ok('u1'), false);
  assert.equal(ok('u2'), true);
  t += 61_000;
  assert.equal(ok('u1'), true);
});

test('taipeiNow: 台北時間日期與星期', () => {
  // 2026-12-09 17:00 UTC = 2026-12-10 01:00 台北（星期四）
  assert.deepEqual(taipeiNow(new Date('2026-12-09T17:00:00Z')), { today: '2026-12-10', weekday: '星期四' });
  assert.deepEqual(taipeiNow(new Date('2026-12-09T04:00:00Z')), { today: '2026-12-09', weekday: '星期三' });
});

test('responseErrorText: JSON 錯誤優先；非 JSON 504 → 逾時；其他 → 伺服器錯誤', () => {
  assert.equal(responseErrorText(502, { error: 'AI 暫時無法回應，請稍後再試' }), 'AI 暫時無法回應，請稍後再試');
  assert.equal(responseErrorText(504, null), 'AI 回覆逾時，請再試一次或把問題拆小一點');
  assert.equal(responseErrorText(500, null), '伺服器錯誤（500）');
});
test('fetchErrorText: 網路 TypeError → 連線失敗', () => {
  assert.equal(fetchErrorText(new TypeError('Failed to fetch')), '連線失敗，請再試一次');
  assert.equal(fetchErrorText(new Error('x')), 'x');
  assert.equal(fetchErrorText('?'), '連線失敗，請再試一次');
});
