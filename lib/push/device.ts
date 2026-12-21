// 這台裝置的推播狀態與開關。判斷是純函式（可測試）；瀏覽器動作放在下面，Supabase client 由呼叫端傳入。
import type { SupabaseClient } from '@supabase/supabase-js';

export type PushState = 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on';

export interface PushFacts {
  /** 有 serviceWorker、PushManager、Notification 三者 */
  supported: boolean;
  ios: boolean;
  /** 從主畫面打開（獨立視窗） */
  standalone: boolean;
  permission: 'default' | 'granted' | 'denied';
  hasBrowserSub: boolean;
  /** 目前登入者讀得到這個訂閱的列 */
  rowVisible: boolean;
}

export function decidePushState(f: PushFacts): PushState {
  // iPhone/iPad 的 Safari 要加入主畫面後才有 PushManager，這不是不支援
  if (!f.supported) return f.ios && !f.standalone ? 'needs-install' : 'unsupported';
  if (f.permission === 'denied') return 'blocked';
  return f.hasBrowserSub && f.rowVisible ? 'on' : 'off';
}

/** iPadOS 的 Safari 會自稱 Macintosh，用觸控點數分辨。 */
export function isIos(ua: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
}

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function readPushState(supabase: SupabaseClient): Promise<PushState> {
  const standalone = window.matchMedia('(display-mode: standalone)').matches
    || (navigator as { standalone?: boolean }).standalone === true;
  const base = { supported: supported(), ios: isIos(navigator.userAgent, navigator.maxTouchPoints), standalone };
  if (!base.supported) return decidePushState({ ...base, permission: 'default', hasBrowserSub: false, rowVisible: false });
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = await reg?.pushManager.getSubscription();
  let rowVisible = false;
  if (sub) {
    const { data } = await supabase.from('push_subscriptions').select('id').eq('endpoint', sub.endpoint).limit(1);
    rowVisible = (data?.length ?? 0) > 0;
  }
  return decidePushState({ ...base, permission: Notification.permission, hasBrowserSub: !!sub, rowVisible });
}

const keyBytes = (b64: string) => {
  const raw = atob(b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '='));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export class PushError extends Error {}

export async function enablePush(supabase: SupabaseClient, vapidPublicKey: string): Promise<void> {
  // iOS 要求在點擊當下詢問，所以前面不能有其他 await
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new PushError(permission === 'denied' ? '通知被封鎖了，請到系統設定允許' : '沒有允許通知');
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  // 舊的訂閱可能用舊金鑰，先丟掉重訂（舊的列順手清掉，清不掉也會在推播失效時被清）
  const old = await reg.pushManager.getSubscription();
  if (old) {
    await old.unsubscribe();
    await supabase.from('push_subscriptions').delete().eq('endpoint', old.endpoint);
  }
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidPublicKey) });
  try {
    const res = await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      throw new PushError(j?.error ?? `開啟失敗（${res.status}）`);
    }
  } catch (e) {
    await sub.unsubscribe().catch(() => {});
    throw e instanceof PushError ? e : new PushError('連不上伺服器，請稍後再試');
  }
}

export async function disablePush(supabase: SupabaseClient): Promise<void> {
  if (!supported()) return;
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  if (error) throw new PushError('關閉失敗，請稍後再試');
  await sub.unsubscribe();
}

/** 登出前用：盡力關掉、最多等 ms 毫秒，絕不丟例外也不卡住登出。 */
export async function disablePushQuietly(supabase: SupabaseClient, ms = 2000): Promise<void> {
  await Promise.race([disablePush(supabase).catch(() => {}), new Promise<void>((r) => setTimeout(r, ms))]);
}

// 首頁的詢問：按過「先不要」或自己關掉通知後就不再問，登出時重設，下次登入再問一次。
const DISMISSED = 'push-prompt-dismissed';
export const promptDismissed = (): boolean => { try { return localStorage.getItem(DISMISSED) === '1'; } catch { return false; } };
export const dismissPrompt = (): void => { try { localStorage.setItem(DISMISSED, '1'); } catch { /* 無痕模式等 */ } };
export const resetPrompt = (): void => { try { localStorage.removeItem(DISMISSED); } catch { /* 同上 */ } };
