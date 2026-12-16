// 瀏覽器回傳的推播訂閱驗證。伺服器之後會對 endpoint 發 POST，所以只收已知推播服務的網址。

export interface PushSub { endpoint: string; p256dh: string; auth: string }

const EXACT_HOSTS = ['fcm.googleapis.com'];
const SUFFIX_HOSTS = ['push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];

/** host 必須剛好是允許的網域，或是它底下的子網域（要有「.」隔開，evilpush.apple.com 不算）。 */
export const isPushHost = (host: string): boolean => {
  const h = host.toLowerCase();
  return EXACT_HOSTS.includes(h) || SUFFIX_HOSTS.some((s) => h.endsWith('.' + s));
};

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 2048 ? v : null);

export function parseSubscription(input: unknown): PushSub | null {
  if (!input || typeof input !== 'object') return null;
  const o = input as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } | null };
  const endpoint = str(o.endpoint);
  const p256dh = str(o.keys?.p256dh);
  const auth = str(o.keys?.auth);
  if (!endpoint || !p256dh || !auth) return null;
  let url: URL;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (!isPushHost(url.hostname)) return null;
  return { endpoint, p256dh, auth };
}
