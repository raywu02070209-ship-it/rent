// 各客戶（同業）的設定。網址 /rent/ 是承睿自己的；/rent/c/<代號>/ 是各同業的入口，各自用自己的 Firebase 專案，資料完全分開。
// Firebase 網頁設定是公開資訊，不是密碼；資料安全由每個 Firebase 專案自己的安全規則控管。
// 新增客戶請用 tools/new-client.py。
const NOTIFY_URL = "https://script.google.com/macros/s/AKfycbwp-YCHfFOhPEkIGRfVQA_6XutQgXcIwJ_jlh1SUC1tXFwzNXY8azpvt4WxAxD08LHk/exec";
const OWN = {
  name: "套房管理系統",
  admins: ["raywu02070209@gmail.com"],
  notifyKey: "rent-chengrui-notify",
  vapidKey: "BM43I-Z_U_7VXAztgOgRNQQs9fbBwBw3ktyZTzMz2NnE0auz6jjHfj9izJ-W2T8oc59cM3QqxmJaB9A7vu82WvY",   // Firebase 控制台 → 專案設定 → Cloud Messaging → 網路推播憑證
  firebase: {
    apiKey: "AIzaSyAOf8DUJdlElHgcZtk7GEazAOeDQycOrFU",
    authDomain: "rent-chengrui.firebaseapp.com",
    projectId: "rent-chengrui",
    storageBucket: "rent-chengrui.firebasestorage.app",
    messagingSenderId: "745584484764",
    appId: "1:745584484764:web:9b5159793232adbe6e6859"
  }
};

export const CLIENT_ID = (location.pathname.match(/\/c\/([a-z0-9-]+)\//) || [])[1] || "";
// 同業的設定放在各自資料夾 c/<代號>/config.js，只有打開那個網址才會載入
let C = OWN;
if (CLIENT_ID) C = await import(`../c/${CLIENT_ID}/config.js?v=${Date.now()}`).then(m => m.default).catch(() => null);
if (!C) { document.body.innerHTML = '<p style="font:16px sans-serif;padding:40px;text-align:center">找不到這個系統帳號，請確認網址是否正確。</p>'; throw new Error("unknown client " + CLIENT_ID); }
if (C.disabled) { document.body.innerHTML = '<p style="font:16px sans-serif;padding:40px;text-align:center">此系統帳號已暫停使用，請聯絡服務提供者。</p>'; throw new Error("client disabled"); }
export const firebaseConfig = C.firebase;
// 管理員（可使用全部功能）
export const ADMIN_EMAILS = C.admins.map(e => e.toLowerCase());
export const APP = { id: CLIENT_ID, name: C.name, notifyUrl: NOTIFY_URL, notifyKey: C.notifyKey, vapidKey: C.vapidKey || "" };
