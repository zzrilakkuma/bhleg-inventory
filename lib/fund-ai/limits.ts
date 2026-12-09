// AI 助理 API 的請求限制與小工具（純函式，不 import next/*）。
export const LIMITS = { maxImages: 3, maxImageBytes: 400_000, maxBodyBytes: 3_500_000, perMinute: 10 };

export const ERR_TOO_LONG = '對話太長，請開新對話';
export const ERR_TOO_MANY_IMAGES = '最多 3 張圖片';
export const ERR_IMAGE_TOO_BIG = '圖片太大';
export const ERR_EMPTY = '請輸入文字或附上圖片';
/** 這些錯誤對應 HTTP 413，其餘 400。 */
export const SIZE_ERRORS: readonly string[] = [ERR_TOO_LONG, ERR_TOO_MANY_IMAGES, ERR_IMAGE_TOO_BIG];

export function checkBody(body: unknown, rawLength: number): string | null {
  if (rawLength > LIMITS.maxBodyBytes) return ERR_TOO_LONG;
  const b = (body ?? {}) as { text?: unknown; images?: unknown };
  const images = Array.isArray(b.images) ? (b.images as { data?: unknown }[]) : [];
  if (images.length > LIMITS.maxImages) return ERR_TOO_MANY_IMAGES;
  for (const im of images) {
    const len = typeof im?.data === 'string' ? im.data.length : 0;
    if ((len * 3) / 4 > LIMITS.maxImageBytes) return ERR_IMAGE_TOO_BIG;
  }
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text && images.length === 0) return ERR_EMPTY;
  return null;
}

/** 固定 60 秒視窗；以記憶體計數（每個 server instance 各自計算）。 */
export function createRateLimiter(perMinute: number, now: () => number = Date.now): (userId: string) => boolean {
  const hits = new Map<string, number[]>();
  return (userId) => {
    const t = now();
    const recent = (hits.get(userId) ?? []).filter((x) => t - x < 60_000);
    if (recent.length >= perMinute) { hits.set(userId, recent); return false; }
    recent.push(t);
    hits.set(userId, recent);
    return true;
  };
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
export function taipeiNow(d: Date): { today: string; weekday: string } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const idx = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { today: `${get('year')}-${get('month')}-${get('day')}`, weekday: `星期${WEEKDAYS[idx]}` };
}

export const ERR_TIMEOUT = 'AI 回覆逾時，請再試一次或把問題拆小一點';
export const ERR_NETWORK = '連線失敗，請再試一次';

/** 對話 API 非 2xx 的錯誤文字：伺服器給的 JSON error 優先；平台逾時的非 JSON 504 → 逾時提示。 */
export function responseErrorText(status: number, body: { error?: unknown } | null): string {
  if (body && typeof body.error === 'string' && body.error) return body.error;
  if (status === 504) return ERR_TIMEOUT;
  return `伺服器錯誤（${status}）`;
}

/** fetch 例外的錯誤文字：網路失敗（TypeError）→ 連線失敗。 */
export function fetchErrorText(e: unknown): string {
  if (e instanceof TypeError || !(e instanceof Error) || !e.message) return ERR_NETWORK;
  return e.message;
}
