// 實際用 web-push 送出。VAPID 沒設齊就回 null（略過推播，不影響其他功能）。
import { sendNotification } from 'web-push';
import type { PushSender } from './notify.ts';

export const vapidReady = (): boolean =>
  !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);

export function webPushSender(): PushSender | null {
  if (!vapidReady()) return null;
  const options = {
    vapidDetails: {
      subject: process.env.VAPID_SUBJECT!,
      publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
      privateKey: process.env.VAPID_PRIVATE_KEY!,
    },
    TTL: 60 * 60 * 24,
    timeout: 10_000,
  };
  return (sub, payload) =>
    sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, options);
}
