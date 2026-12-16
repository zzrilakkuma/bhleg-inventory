import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSubscription } from './subscription.ts';

const keys = { p256dh: 'P', auth: 'A' };
const sub = (endpoint: unknown) => ({ endpoint, keys });

test('接受各家推播服務', () => {
  for (const e of [
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-par02p.notify.windows.com/w/?token=x',
  ]) assert.deepEqual(parseSubscription(sub(e)), { endpoint: e, p256dh: 'P', auth: 'A' }, e);
});

test('拒絕不在名單、同尾綴偽裝、非 https、帶帳密或 port 的網址', () => {
  for (const e of [
    'https://evilpush.apple.com/x',
    'https://push.apple.com.evil.com/x',
    'https://evil.com/fcm.googleapis.com',
    'https://xfcm.googleapis.com/x',
    'http://fcm.googleapis.com/x',
    'https://user@fcm.googleapis.com/x',
    'https://fcm.googleapis.com:8443/x',
    'https://push.apple.com/x',
    'https://localhost/x',
    'not a url',
    '',
  ]) assert.equal(parseSubscription(sub(e)), null, e);
});

test('欄位缺漏或型別錯誤回 null', () => {
  const e = 'https://fcm.googleapis.com/x';
  for (const v of [null, undefined, 'x', 5, [], {}, { endpoint: e }, { endpoint: e, keys: {} }, { endpoint: e, keys: { p256dh: 'P' } },
    { endpoint: e, keys: { p256dh: 1, auth: 2 } }, { endpoint: 5, keys }, { endpoint: e, keys: null }]) {
    assert.equal(parseSubscription(v), null);
  }
});
