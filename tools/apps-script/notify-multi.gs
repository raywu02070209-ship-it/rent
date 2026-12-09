/**
 * 套房管理通知（多客戶版）——整個 Apps Script 專案只要這一個檔案
 * 1) doPost：網站上房客送出報修／簽約時呼叫，依 key 寄信給該客戶的管理員
 * 2) weeklyLeaseDigest：每週一早上 9 點，輪流讀每個客戶的 Firestore，寄租約到期提醒
 * 新增客戶後：在 rent 資料夾執行 python3 tools/clients.py gas，把輸出整段取代下面的 CLIENTS，
 *            存檔 →「部署 → 管理部署作業 → 編輯（鉛筆）→ 版本：新版本 → 部署」（網址不變）
 * 注意：承睿的 Google 帳號要是每個客戶 Firebase 專案的擁有者，才讀得到資料
 */
// ==== CLIENTS（由 tools/clients.py gas 產生）====
const CLIENTS = {
  "rent-chengrui-notify": { name: "套房管理系統", to: "raywu02070209@gmail.com", project: "rent-chengrui", site: "https://raywu02070209-ship-it.github.io/rent/" },
};
// ==== CLIENTS END ====
const LD_DAYS = 60;

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents), C = CLIENTS[d.key];
    if (!C) return ContentService.createTextOutput('denied');
    MailApp.sendEmail({
      to: C.to,
      subject: String(d.subject || C.name + '通知').slice(0, 200),
      body: String(d.text || '').slice(0, 5000),
      htmlBody: String(d.html || '').slice(0, 10000),
      name: C.name
    });
    return ContentService.createTextOutput('ok');
  } catch (err) {
    return ContentService.createTextOutput('error');
  }
}

function testMail() {
  Object.keys(CLIENTS).forEach(k => MailApp.sendEmail(CLIENTS[k].to, CLIENTS[k].name + '測試信', '收到這封信，代表 Email 通知設定成功。'));
}

function setupWeeklyLeaseDigest() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === "weeklyLeaseDigest") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("weeklyLeaseDigest").timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(9).inTimezone("Asia/Taipei").create();
  weeklyLeaseDigest(true);   // 建好後立刻寄一封，確認有收到
}

function ldVal_(f) {
  if (!f) return "";
  if ("stringValue" in f) return f.stringValue;
  if ("integerValue" in f) return Number(f.integerValue);
  if ("doubleValue" in f) return f.doubleValue;
  if ("booleanValue" in f) return f.booleanValue;
  return "";
}

function ldUnits_(project) {
  const out = []; let page = "";
  do {
    const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/units?pageSize=300` + (page ? "&pageToken=" + encodeURIComponent(page) : "");
    const res = UrlFetchApp.fetch(url, { headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error("讀取房號失敗：" + res.getContentText().slice(0, 300));
    const j = JSON.parse(res.getContentText());
    (j.documents || []).forEach(d => { const f = d.fields || {}, u = {}; Object.keys(f).forEach(k => u[k] = ldVal_(f[k])); out.push(u); });
    page = j.nextPageToken || "";
  } while (page);
  return out;
}

function weeklyLeaseDigest(always) {
  Object.keys(CLIENTS).forEach(k => { try { leaseDigestFor_(CLIENTS[k], always); } catch (err) { console.error(CLIENTS[k].name + "：" + err); } });
}

function leaseDigestFor_(C, always) {
  const tz = "Asia/Taipei", today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  const day = s => Math.round((new Date(s + "T00:00:00+08:00") - new Date(today + "T00:00:00+08:00")) / 86400000);
  const rented = u => u.occ === "rented" ? true : u.occ === "vacant" ? false : !!u.tenant;
  const list = ldUnits_(C.project).filter(u => rented(u) && /^\d{4}-\d{2}-\d{2}$/.test(u.leaseEnd || ""))
    .map(u => ({ ...u, left: day(u.leaseEnd) })).filter(u => u.left <= LD_DAYS && u.left >= -30)
    .sort((a, b) => a.leaseEnd.localeCompare(b.leaseEnd));
  if (!list.length && always !== true) return;   // 沒有快到期的就不寄
  const zh = s => { const [y, m, d] = s.split("-").map(Number); return `${y}年${m}月${d}日（${"日一二三四五六"[new Date(y, m - 1, d).getDay()]}）`; };
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const tag = n => n < 0 ? `已過期 ${-n} 天` : n === 0 ? "今天到期" : `剩 ${n} 天`;
  const rows = list.map(u => `<tr><td style="padding:8px 10px;border-bottom:1px solid #e3e7e5;white-space:nowrap">${esc(zh(u.leaseEnd))}</td>
    <td style="padding:8px 10px;border-bottom:1px solid #e3e7e5;white-space:nowrap;color:${u.left < 0 ? "#b03a2e" : u.left <= 14 ? "#9a6b00" : "#1f6b6e"};font-weight:700">${tag(u.left)}</td>
    <td style="padding:8px 10px;border-bottom:1px solid #e3e7e5">${esc(String(u.property || "").replace(/^(台|臺)中市.{1,3}區/, ""))} ${esc(u.room)}</td>
    <td style="padding:8px 10px;border-bottom:1px solid #e3e7e5">${esc((u.tenant || "") + (u.honor || ""))}${u.phone ? "<br><span style='color:#626b64'>" + esc(u.phone) + "</span>" : ""}</td></tr>`).join("");
  const html = `<div style="font-family:'Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif;color:#1d2420;max-width:640px">
    <h2 style="color:#2b5d52;margin:0 0 6px">租約到期提醒</h2>
    <p style="margin:0 0 14px;color:#626b64">${esc(zh(today))}・${LD_DAYS} 天內到期（含已過期）共 ${list.length} 間</p>
    ${list.length ? `<table style="border-collapse:collapse;width:100%;font-size:14px"><tr style="background:#eef4f1;text-align:left"><th style="padding:8px 10px">到期日</th><th style="padding:8px 10px">狀態</th><th style="padding:8px 10px">物件・房號</th><th style="padding:8px 10px">房客</th></tr>${rows}</table>`
      : `<p>目前沒有 ${LD_DAYS} 天內到期的租約。</p>`}
    <p style="margin:18px 0 0"><a href="${C.site}" style="background:#2b5d52;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:700">打開${esc(C.name)}</a></p>
    <p style="margin:14px 0 0;font-size:12px;color:#8a948e">這封信每週一早上 9 點自動寄出；沒有快到期的租約時不會寄。</p></div>`;
  MailApp.sendEmail({ to: C.to, subject: `【租約到期提醒】${list.length ? list.length + " 間租約 " + LD_DAYS + " 天內到期" : "本週沒有快到期的租約"}`, htmlBody: html, name: C.name });
}
