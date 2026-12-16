// 畫面暫存：上次載到的資料先顯示，背景再抓新的（stale-while-revalidate）。
// 只存在這台裝置的 localStorage，登出時 clearViewCache() 清掉。
const PREFIX = 'bhleg:view:';

export const readView = <T>(key: string): T | undefined => {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch { return undefined; }
};

export const writeView = (key: string, value: unknown) => {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* 滿了或私密模式：略過 */ }
};

export const clearViewCache = () => {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  } catch { /* 略過 */ }
};
