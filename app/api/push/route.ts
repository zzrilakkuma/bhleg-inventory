import { NextResponse, type NextRequest } from 'next/server';
import { adminClient, signedInUserId } from '@/lib/server-auth';
import { parseSubscription } from '@/lib/push/subscription';
import { sendToSubscription } from '@/lib/push/notify';
import { webPushSender } from '@/lib/push/webpush';

export const runtime = 'nodejs';

// 登記這台裝置收奉納通知：只有會計能訂閱。middleware 不攔這裡，所以自己回 JSON 401。
export async function POST(req: NextRequest) {
  const userId = await signedInUserId();
  if (!userId) return NextResponse.json({ error: '請先登入' }, { status: 401 });

  const admin = adminClient();
  const send = webPushSender();
  if (!admin) return NextResponse.json({ error: '伺服器尚未設定 SUPABASE_SERVICE_ROLE_KEY' }, { status: 500 });
  if (!send) return NextResponse.json({ error: '伺服器尚未設定推播金鑰（VAPID）' }, { status: 500 });

  const { data: role, error: roleErr } = await admin.from('fund_roles').select('role').eq('user_id', userId).maybeSingle();
  if (roleErr) return NextResponse.json({ error: '無法確認角色' }, { status: 500 });
  if (role?.role !== 'accountant') return NextResponse.json({ error: '只有會計可以開啟通知' }, { status: 403 });

  let raw: unknown;
  try { raw = await req.json(); } catch { return NextResponse.json({ error: '格式錯誤' }, { status: 400 }); }
  const sub = parseSubscription(raw);
  if (!sub) return NextResponse.json({ error: '訂閱資料不正確' }, { status: 400 });

  // 同一台裝置換人登入：endpoint 相同就改掛到目前的使用者
  const { error } = await admin.from('push_subscriptions')
    .upsert({ user_id: userId, endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth }, { onConflict: 'endpoint' });
  if (error) return NextResponse.json({ error: '儲存失敗' }, { status: 500 });

  await sendToSubscription(admin, sub, { title: '巢穴', body: '通知已開啟', url: '/fund-v2/settings', tag: 'push-enabled' }, send);
  return NextResponse.json({ ok: true });
}
