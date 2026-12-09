import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voucherPhotoPath } from './voucher-photo.ts';

test('voucherPhotoPath：依記帳月份分資料夾', () => {
  assert.equal(voucherPhotoPath('2026-12-09', 'abc'), '2026-12/abc.jpg');
});
