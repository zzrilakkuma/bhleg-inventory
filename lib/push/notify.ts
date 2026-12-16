// 伺服器端推播：只能在 route / after() 裡用（用 service role 讀寫 push_subscriptions）。
// 不 import next/* 或 web-push，實際送出的函式由呼叫端注入，才能直接用 node 測試。
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PushSub } from './subscription.ts';

export interface PushMessage { title: string; body: string; url: string; tag: string }
export type PushSender = (sub: PushSub, payload: string) => Promise<unknown>;

const GONE = new Set([404, 410]);

/** 送給一個訂閱。推播服務回 404／410 代表這個訂閱已失效，順手刪掉。永不丟例外。 */
export async function sendToSubscription(admin: SupabaseClient, sub: PushSub, msg: PushMessage, send: PushSender): Promise<void> {
  try {
    await send(sub, JSON.stringify(msg));
  } catch (e) {
    const status = (e as { statusCode?: unknown })?.statusCode;
    if (typeof status === 'number' && GONE.has(status)) {
      try { await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); }
      catch { console.error('[push] 清除失效訂閱失敗'); }
      return;
    }
    // 不記 endpoint 與金鑰
    console.error('[push] 送出失敗', typeof status === 'number' ? status : (e as Error)?.name ?? 'error');
  }
}

/** 同時送給這些使用者的所有裝置。永不丟例外。 */
export async function sendToUsers(admin: SupabaseClient, userIds: string[], msg: PushMessage, send: PushSender): Promise<void> {
  if (userIds.length === 0) return;
  try {
    const { data, error } = await admin.from('push_subscriptions').select('endpoint,p256dh,auth').in('user_id', userIds);
    if (error) { console.error('[push] 讀取訂閱失敗'); return; }
    await Promise.all((data ?? []).map((s) => sendToSubscription(admin, s as PushSub, msg, send)));
  } catch {
    console.error('[push] 推播失敗');
  }
}

/** 送出當下才查會計（被降級的人就收不到），排除指定的使用者。失敗回空陣列。 */
export async function accountantIds(admin: SupabaseClient, excludeUserId: string): Promise<string[]> {
  try {
    const { data, error } = await admin.from('fund_roles').select('user_id').eq('role', 'accountant').neq('user_id', excludeUserId);
    if (error) return [];
    return (data ?? []).map((r) => r.user_id as string);
  } catch { return []; }
}
