// 加到手機桌面＋推播通知
(function(){
  if (/demo\.html/.test(location.pathname)) return;     // 示範版不用
  const ua = navigator.userAgent || "";
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/.test(ua);
  const isLine = /\bLine\//i.test(ua), inApp = isLine || /FBAN|FBAV|Instagram|MicroMessenger|Threads/i.test(ua);
  const standalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  const root = location.pathname.replace(/c\/[^/]+\/[^/]*$/, "").replace(/[^/]*$/, "");   // 例如 /rent/
  const appName = () => (window.__app && window.__app.name) || document.title || "套房管理系統";
  const E = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const LS = { get: k => { try{ return localStorage.getItem(k); }catch(_){ return null; } }, set: (k, v) => { try{ localStorage.setItem(k, v); }catch(_){} }, del: k => { try{ localStorage.removeItem(k); }catch(_){} } };
  const forceInstall = /[?&]install=1/.test(location.search);   // 網址加 ?install=1：一定顯示加到桌面提示（給房客的連結、自己測試用）
  const snoozed = k => !(forceInstall && k === "rl-inst-snooze") && +(LS.get(k) || 0) > Date.now();
  const snooze = (k, days) => LS.set(k, String(Date.now() + days * 864e5));

  // ---------- 共用：下方提示卡、說明視窗 ----------
  const sheet = document.createElement("div"); sheet.className = "pw-sheet"; sheet.hidden = true; sheet.setAttribute("role", "dialog");
  const modal = document.createElement("div"); modal.className = "pw-modal"; modal.hidden = true;
  const mount = () => { if (!sheet.isConnected) document.body.append(sheet, modal); };
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
  let sheetKind = "";
  const showSheet = (kind, html) => { mount(); sheetKind = kind; sheet.innerHTML = html; sheet.hidden = false; document.body.classList.add("pw-has-sheet"); };
  const hideSheet = () => { sheet.hidden = true; sheetKind = ""; document.body.classList.remove("pw-has-sheet"); };
  const openModal = html => { mount(); modal.innerHTML = `<div class="pw-box">${html}<button type="button" class="pw-close" data-pw="close">我知道了</button></div>`; modal.hidden = false; };
  modal.addEventListener("click", e => { if (e.target === modal || e.target.closest("[data-pw=close]")) modal.hidden = true; });

  const ICON_SHARE = `<svg viewBox="0 0 24 24" class="pw-ic" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
  const ICON_ADD = `<svg viewBox="0 0 24 24" class="pw-ic" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
  const ICON_MORE = `<svg viewBox="0 0 24 24" class="pw-ic" aria-hidden="true"><circle cx="5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="19" cy="12" r="1.8" fill="currentColor"/></svg>`;
  const ICON_DOTS_V = `<svg viewBox="0 0 24 24" class="pw-ic" aria-hidden="true"><circle cx="12" cy="5" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="19" r="1.8" fill="currentColor"/></svg>`;

  // ---------- 加到桌面 ----------
  let bip = null;
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); bip = e; maybeShow(); });
  window.addEventListener("appinstalled", () => { bip = null; if (sheetKind === "install") hideSheet(); });

  function externalUrl(){ const u = new URL(location.href); u.searchParams.set("openExternalBrowser", "1"); return u.toString(); }
  function guideInApp(){
    openModal(`<h3>請先用瀏覽器開啟</h3>
      <p>${isLine ? "LINE" : "這個 App"} 裡面的瀏覽器不能加到桌面，請改用 ${isIOS ? "Safari" : "Chrome"} 開啟這個網址。</p>
      ${isLine ? `<a class="pw-btn pw-primary" href="${E(externalUrl())}">用瀏覽器開啟</a>` :
        `<ol class="pw-steps"><li>點右上角的 ${ICON_MORE} 或 ${ICON_DOTS_V}</li><li>選「用瀏覽器開啟」或「在 ${isIOS ? "Safari" : "Chrome"} 中開啟」</li><li>開啟後再按一次「加到桌面」</li></ol>`}`);
  }
  // iPhone／iPad：Apple 不讓網頁直接加到主畫面，改用箭頭直接指著要按的按鈕
  const iosVer = +((ua.match(/Version\/(\d+)/) || [])[1] || 0);
  const isCriOS = /CriOS|EdgiOS/.test(ua), isPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const pointer = document.createElement("div"); pointer.className = "pw-point"; pointer.hidden = true;
  pointer.addEventListener("click", () => { pointer.hidden = true; });
  const ICON_MENU = `<svg viewBox="0 0 24 24" class="pw-ic" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
  const isSamsung = /SamsungBrowser/i.test(ua);
  // 箭頭指著要按的按鈕＋編號步驟
  function showPointer(pos, steps, hint){
    mount(); if (!pointer.isConnected) document.body.append(pointer);
    hideSheet();
    pointer.className = "pw-point pw-" + pos;
    pointer.innerHTML = `<div class="pw-bubble"><ol>${steps.map(t => `<li>${t}</li>`).join("")}</ol>${hint ? `<p class="pw-hint">${hint}</p>` : ""}<small>點畫面任何地方關閉</small></div><div class="pw-arrow">${pos === "tr" ? "↑" : "↓"}</div>`;
    pointer.hidden = false;
  }
  function guideIOS(){
    const add = "點「加入主畫面」", done = "右上角點「新增」";
    const more = "沒看到「加入主畫面」：點「檢視較多」，或拉到最下面點「編輯動作」把它加進來";
    if (isCriOS) return showPointer("tr", [`點右上角的 ${ICON_SHARE}`, "點「檢視較多」", add, done]);
    if (isPad) return showPointer("tr", [`點右上角的 ${ICON_SHARE}`, add, done], more);
    if (iosVer >= 26) return showPointer("bl", [`點下方網址列左邊的 ${ICON_MENU}（三條線）`, `點 ${ICON_SHARE}「分享」`, "往下滑，" + add, done],
      `如果沒有三條線、右下角是 ${ICON_MORE}，就點 ${ICON_MORE}。` + more);
    showPointer("bc", [`點下面的 ${ICON_SHARE}`, "往下滑，" + add, done], more);
  }
  function guideAndroid(){
    if (isSamsung) return showPointer("br", [`點右下角的 ${ICON_MENU}`, "點「新增頁面至」", "選「主螢幕」，再按「新增」"]);
    showPointer("tr", [`點右上角的 ${ICON_DOTS_V}`, "點「加到主畫面」或「安裝應用程式」", "按「安裝」"]);
  }
  async function install(){
    if (inApp) return guideInApp();
    if (bip){ bip.prompt(); try{ const r = await bip.userChoice; if (r && r.outcome === "accepted") hideSheet(); }catch(_){} bip = null; return; }
    if (isIOS) return guideIOS();
    guideAndroid();
  }
  window.__showInstall = install;
  const canInstall = () => !standalone() && (bip || isIOS || isAndroid || inApp);

  // ---------- 推播通知 ----------
  const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const pushReady = () => !!(window.__app && window.__app.vapidKey && window.__fbApp && window.__email && !window.__preview);
  let pushToken = LS.get("rl-push") || "";
  async function swReg(){
    const reg = await navigator.serviceWorker.register(root + "sw.js", { scope: root });
    await navigator.serviceWorker.ready; return reg;
  }
  async function getPushToken(){
    const m = await import("https://www.gstatic.com/firebasejs/12.17.0/firebase-messaging.js");
    if (!(await m.isSupported())) throw new Error("unsupported");
    const reg = await swReg();
    return m.getToken(m.getMessaging(window.__fbApp), { vapidKey: window.__app.vapidKey, serviceWorkerRegistration: reg });
  }
  async function saveToken(t){
    if (!t) return;
    if (pushToken && pushToken !== t) window.__fb.deleteDoc("pushTokens/" + pushToken).catch(() => {});
    await window.__fb.setDoc("pushTokens/" + t, { email: window.__email, uid: window.__uid || "", role: window.__authRole || window.__role || "",
      ua: (isIOS ? "iOS" : isAndroid ? "Android" : "電腦") + (standalone() ? "・桌面App" : "・瀏覽器"), updatedAt: new Date().toISOString() });
    pushToken = t; LS.set("rl-push", t);
  }
  async function enablePush(btn){
    const msg = t => { const p = sheet.querySelector(".pw-msg"); if (p){ p.textContent = t; p.hidden = !t; } };
    if (isIOS && !standalone()) return guideIOS();
    if (!pushSupported()) return msg("這個瀏覽器不支援通知，請改用 Chrome，或在 iPhone 先把系統加到主畫面。");
    if (btn){ btn.disabled = true; btn.textContent = "設定中…"; }
    try{
      const p = await Notification.requestPermission();
      if (p !== "granted"){ msg(p === "denied" ? "通知被關閉了。請到手機的「設定 → 通知」找到這個 App 或瀏覽器，把通知打開後再試一次。" : "還沒允許通知，要收通知請再按一次「開啟通知」並選「允許」。"); return; }
      await saveToken(await getPushToken());
      hideSheet(); if (typeof toast === "function") toast("已開啟通知");
    }catch(e){ console.warn(e); msg("開啟失敗，請稍後再試一次。"); }
    finally{ if (btn){ btn.disabled = false; btn.textContent = "開啟通知"; } }
  }
  window.__enablePush = () => enablePush(null);
  window.__beforeSignOut = async () => { if (pushToken){ const t = pushToken; pushToken = ""; LS.del("rl-push"); await window.__fb.deleteDoc("pushTokens/" + t).catch(() => {}); } };
  async function refreshPush(){   // 已允許通知：每次登入都更新這台裝置的通知碼（通知碼可能過期換新）
    try{ await saveToken(await getPushToken()); }catch(e){ console.warn("push refresh", e); }
  }

  const PUSH_TEXT = { tenant: "報修進度、電費帳單、繳費提醒會直接通知你。", owner: "有重要消息時會直接通知你。", admin: "房客報修、簽約、回報繳費時，手機會馬上收到通知。" };
  function maybeShow(){
    if (!sheet.hidden && sheetKind) return;
    const signed = !!window.__email;
    if (signed && pushReady() && pushSupported() && Notification.permission === "default" && !snoozed("rl-push-snooze") && (!isIOS || standalone())){
      return showSheet("push", `<div class="pw-row"><img src="${E(root)}icon-192.png" alt=""><div><b>開啟手機通知</b><p>${E(PUSH_TEXT[window.__authRole] || PUSH_TEXT.tenant)}</p></div></div>
        <p class="pw-msg" hidden></p><div class="pw-act"><button type="button" data-pw="later">以後再說</button><button type="button" class="pw-primary" data-pw="push">開啟通知</button></div>`);
    }
    if (canInstall() && !snoozed("rl-inst-snooze")){
      return showSheet("install", `<div class="pw-row"><img src="${E(root)}icon-192.png" alt=""><div><b>請務必加到手機桌面</b><p>加到桌面後才能收到<span class="pw-em">${({ admin: "房客報修、簽約、繳費回報", owner: "重要消息" })[window.__authRole] || "報修進度、電費帳單、繳費提醒"}</span>等通知，之後點桌面圖示就能直接開啟。</p></div></div>
        <div class="pw-act"><button type="button" data-pw="later">稍後</button><button type="button" class="pw-primary" data-pw="install">馬上加到桌面</button></div>`);
    }
  }
  sheet.addEventListener("click", e => {
    const b = e.target.closest("[data-pw]"); if (!b) return;
    if (b.dataset.pw === "install") return install();
    if (b.dataset.pw === "push") return enablePush(b);
    if (b.dataset.pw === "later"){ snooze(sheetKind === "push" ? "rl-push-snooze" : "rl-inst-snooze", sheetKind === "push" ? 3 : 1); hideSheet(); setTimeout(maybeShow, 400); }
  });

  window.addEventListener("rl-signed-in", () => {
    if (sheetKind === "install") hideSheet();
    if (pushReady() && pushSupported() && Notification.permission === "granted") refreshPush();
    setTimeout(maybeShow, 800);
  });
  // 還沒登入（登入頁）也提示加到桌面
  window.addEventListener("load", () => setTimeout(maybeShow, 1500));
})();
