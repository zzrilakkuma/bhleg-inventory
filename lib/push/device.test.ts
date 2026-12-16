import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decidePushState, isIos, type PushFacts } from './device.ts';

const base: PushFacts = { supported: true, ios: false, standalone: false, permission: 'default', hasBrowserSub: false, rowVisible: false };
const d = (o: Partial<PushFacts>) => decidePushState({ ...base, ...o });

test('不支援：非 iOS 沒有 PushManager', () => assert.equal(d({ supported: false }), 'unsupported'));
test('iPhone Safari 沒裝到主畫面是 needs-install，不是 unsupported', () => {
  assert.equal(d({ supported: false, ios: true }), 'needs-install');
});
test('iOS 已從主畫面打開但仍不支援（舊版系統）是 unsupported', () => {
  assert.equal(d({ supported: false, ios: true, standalone: true }), 'unsupported');
});
test('iOS 主畫面且支援：照一般流程', () => {
  assert.equal(d({ ios: true, standalone: true }), 'off');
  assert.equal(d({ ios: true, standalone: true, permission: 'granted', hasBrowserSub: true, rowVisible: true }), 'on');
});
test('權限被拒絕是 blocked，即使留有訂閱', () => {
  assert.equal(d({ permission: 'denied' }), 'blocked');
  assert.equal(d({ permission: 'denied', hasBrowserSub: true, rowVisible: true }), 'blocked');
});
test('on 需要瀏覽器有訂閱而且目前使用者讀得到那一列', () => {
  assert.equal(d({ permission: 'granted', hasBrowserSub: true, rowVisible: true }), 'on');
  assert.equal(d({ permission: 'granted', hasBrowserSub: true, rowVisible: false }), 'off');
  assert.equal(d({ permission: 'granted', hasBrowserSub: false, rowVisible: true }), 'off');
  assert.equal(d({}), 'off');
});
test('isIos：iPhone、iPad、會自稱 Macintosh 的 iPad；一般 Mac 不是', () => {
  assert.equal(isIos('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5), true);
  assert.equal(isIos('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)', 5), true);
  assert.equal(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), true);
  assert.equal(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), false);
  assert.equal(isIos('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0), false);
});
