// 推播專用：只處理 push 與點擊通知，不攔截請求、不做快取。
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const str = (v, d) => (typeof v === 'string' && v ? v : d);
  const title = str(data.title, '巢穴');
  const body = str(data.body, '有新的通知');
  const url = str(data.url, '/');
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : undefined;
  // 一定要顯示通知，否則瀏覽器可能會停掉推播權限
  event.waitUntil(self.registration.showNotification(title, { body, tag, icon: '/icon-192.png', data: { url } }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // 只開同源網址
  let target = new URL('/', self.location.origin);
  try {
    const raw = event.notification.data && event.notification.data.url;
    const u = typeof raw === 'string' ? new URL(raw, self.location.origin) : null;
    if (u && u.origin === self.location.origin) target = u;
  } catch { /* 用首頁 */ }
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin !== self.location.origin) continue;
      try {
        const focused = await w.focus();
        if (focused && 'navigate' in focused) await focused.navigate(target.href);
        return;
      } catch { /* 試下一個視窗 */ }
    }
    await self.clients.openWindow(target.href);
  })());
});
