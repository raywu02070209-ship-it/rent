// 推播通知用的背景程式（不快取任何網頁，更新照舊由「系統有新版本」處理）
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", e => {
  let j = {};
  try { j = e.data ? e.data.json() : {}; } catch (_) { j = { body: e.data ? e.data.text() : "" }; }
  const d = Object.assign({}, j.notification || {}, j.data || {}, j.title ? j : {});
  const scope = self.registration.scope;
  e.waitUntil(self.registration.showNotification(d.title || "套房管理系統", {
    body: d.body || "",
    icon: scope + "icon-192.png",
    badge: scope + "icon-192.png",
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || scope }
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || self.registration.scope;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const same = list.find(c => c.url.split("#")[0].split("?")[0] === url.split("#")[0].split("?")[0]);
    if (same) { await same.focus(); if (url.includes("#")) try { await same.navigate(url); } catch (_) {} return; }
    await self.clients.openWindow(url);
  })());
});
