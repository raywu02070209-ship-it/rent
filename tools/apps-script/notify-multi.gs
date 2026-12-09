/**
 * 套房管理通知（多客戶版）——整個 Apps Script 專案只要這一個檔案
 * 1) doPost：網站呼叫
 *    - 房客送出報修／簽約（request、sign）：寄信＋推播給管理員
 *    - 房客回報已繳電費／租金（pay）：只推播給管理員
 *    - 管理員更新報修進度（reqStatus）、存電費抄表（bill）：推播給房客（核對管理員身分、內容由這裡讀資料產生）
 * 2) weeklyLeaseDigest：每週一早上 9 點，輪流讀每個客戶的 Firestore，寄租約到期提醒
 * 新增客戶後：在 rent 資料夾執行 python3 tools/clients.py gas，把輸出整段取代下面的 CLIENTS，
 *            存檔 →「部署 → 管理部署作業 → 編輯（鉛筆）→ 版本：新版本 → 部署」（網址不變）
 * 注意：承睿的 Google 帳號要是每個客戶 Firebase 專案的擁有者，才讀得到資料、送得出推播
 */
// ==== CLIENTS（由 tools/clients.py gas 產生）====
const CLIENTS = {
  "rent-chengrui-notify": { name: "套房管理系統", admins: ["raywu02070209@gmail.com"], project: "rent-chengrui", apiKey: "AIzaSyAOf8DUJdlElHgcZtk7GEazAOeDQycOrFU", site: "https://raywu02070209-ship-it.github.io/rent/" },
};
// ==== CLIENTS END ====
const LD_DAYS = 60;
const REQ_TYPE_ = { repair: "報修", purchase: "代購", assist: "其他協助" };
const REQ_STATUS_ = { todo: "已受理", doing: "處理中", done: "已處理完成", rejected: "不處理" };

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents), C = CLIENTS[d.key];
    if (!C) return out_('denied');
    if (d.kind === 'reqStatus') return out_(pushReqStatus_(C, d));
    if (d.kind === 'bill') return out_(pushBills_(C, d));
    if (d.kind === 'pushTenant') return json_(pushTenant_(C, d));
    // 房客端送來的：寄信（pay 不寄）＋推播給管理員
    if (d.email !== false && d.kind !== 'pay') {
      MailApp.sendEmail({
        to: C.admins.join(','),
        subject: String(d.subject || C.name + '通知').slice(0, 200),
        body: String(d.text || '').slice(0, 5000),
        htmlBody: String(d.html || '').slice(0, 10000),
        name: C.name
      });
    }
    const p = d.push || {};
    pushTo_(C, C.admins, { title: String(p.title || d.subject || C.name).slice(0, 80), body: String(p.body || '').slice(0, 200), url: C.site, tag: d.kind || '' });
    return out_('ok');
  } catch (err) {
    console.error(err);
    return out_('error');
  }
}
function out_(t) { return ContentService.createTextOutput(String(t)); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ---------- Firestore（用承睿帳號的權限讀寫） ----------
function fsUrl_(C, path) { return 'https://firestore.googleapis.com/v1/projects/' + C.project + '/databases/(default)/documents/' + path; }
function fsFetch_(url, opt) {
  opt = opt || {};
  opt.headers = Object.assign({ Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, opt.headers || {});
  opt.muteHttpExceptions = true;
  return UrlFetchApp.fetch(url, opt);
}
function fsDoc_(f) { const o = {}; Object.keys(f || {}).forEach(k => o[k] = ldVal_(f[k])); return o; }
function fsGet_(C, path) {
  const r = fsFetch_(fsUrl_(C, path));
  if (r.getResponseCode() !== 200) return null;
  const j = JSON.parse(r.getContentText()); const o = fsDoc_(j.fields); o._id = j.name.split('/').pop(); o._fields = j.fields || {}; return o;
}
function fsList_(C, col) {
  const out = []; let page = '';
  do {
    const r = fsFetch_(fsUrl_(C, col) + '?pageSize=300' + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
    if (r.getResponseCode() !== 200) break;
    const j = JSON.parse(r.getContentText());
    (j.documents || []).forEach(d => { const o = fsDoc_(d.fields); o._id = d.name.split('/').pop(); o._fields = d.fields || {}; out.push(o); });
    page = j.nextPageToken || '';
  } while (page);
  return out;
}
function fsPatch_(C, path, obj) {
  const fields = {}; Object.keys(obj).forEach(k => fields[k] = { stringValue: String(obj[k]) });
  fsFetch_(fsUrl_(C, path) + '?' + Object.keys(obj).map(k => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&'),
    { method: 'patch', contentType: 'application/json', payload: JSON.stringify({ fields: fields }) });
}
function fsDelete_(C, path) { fsFetch_(fsUrl_(C, path), { method: 'delete' }); }

// ---------- 推播 ----------
function pushTo_(C, emails, msg) {
  const want = emails.map(e => String(e || '').toLowerCase()).filter(String);
  if (!want.length) return 0;
  let n = 0;
  fsList_(C, 'pushTokens').filter(t => want.indexOf(String(t.email || '').toLowerCase()) >= 0).forEach(t => {
    const r = UrlFetchApp.fetch('https://fcm.googleapis.com/v1/projects/' + C.project + '/messages:send', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': C.project },
      payload: JSON.stringify({ message: { token: t._id, webpush: { headers: { Urgency: 'high', TTL: '86400' },
        data: { title: String(msg.title || C.name), body: String(msg.body || ''), url: String(msg.url || C.site), tag: String(msg.tag || '') } } } })
    });
    const code = r.getResponseCode();
    if (code === 200) n++;
    else if (code === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(r.getContentText())) fsDelete_(C, 'pushTokens/' + t._id);   // 裝置已取消通知
    else console.warn('push ' + code + ' ' + r.getContentText().slice(0, 300));
  });
  return n;
}
// 確認是管理員本人呼叫（用 Firebase 登入憑證查 Email）
function callerEmail_(C, idToken) {
  if (!idToken) return '';
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + C.apiKey,
    { method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) { console.warn('lookup ' + r.getContentText().slice(0, 300)); return ''; }
  const u = (JSON.parse(r.getContentText()).users || [])[0] || {};
  return u.emailVerified ? String(u.email || '').toLowerCase() : '';
}
function isAdmin_(C, d) { const e = callerEmail_(C, d.idToken); return !!e && C.admins.map(x => x.toLowerCase()).indexOf(e) >= 0; }

function zhDate_(s) { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (+m[2]) + '月' + (+m[3]) + '日' : ''; }

// 報修進度：狀態或預約日期有變才通知房客
function pushReqStatus_(C, d) {
  if (!isAdmin_(C, d)) return 'denied';
  const id = String(d.requestId || '').replace(/[^\w-]/g, ''); if (!id) return 'bad';
  const r = fsGet_(C, 'requests/' + id); if (!r || !r.email) return 'none';
  const sig = [r.status, r.due || '', r.doneDate || ''].join('|');
  if (r.pushedSig === sig || r.status === 'new') return 'same';
  const t = REQ_TYPE_[r.type] || '申請', st = REQ_STATUS_[r.status] || r.status;
  let body = '你的' + t + '（' + String(r.desc || '').slice(0, 30) + '）' + st;
  if (r.status === 'done' && r.doneDate) body = '你的' + t + '（' + String(r.desc || '').slice(0, 30) + '）已於 ' + zhDate_(r.doneDate) + ' 處理完成';
  else if (r.due && r.status !== 'rejected') body += '，預計 ' + zhDate_(r.due) + ' 處理';
  const n = pushTo_(C, [r.email], { title: t + '進度更新' + (r.room ? '・' + r.room : ''), body: body + '。', url: C.site, tag: 'req-' + id });
  fsPatch_(C, 'requests/' + id, { pushedSig: sig });
  return 'sent ' + n;
}

// 電費帳單：存抄表後通知該房的房客（每筆只通知一次）
function pushBills_(C, d) {
  if (!isAdmin_(C, d)) return 'denied';
  const ids = (d.ids || []).map(x => String(x).replace(/[^\w-]/g, '')).filter(String).slice(0, 200);
  if (!ids.length) return 'none';
  const tenants = fsList_(C, 'access').filter(a => a.role === 'tenant');
  let n = 0;
  ids.forEach(id => {
    const r = fsGet_(C, 'meterReads/' + id);
    if (!r || r.pushedAt || r.settle === 'owner' || r.paid === true || !(Number(r.amount) > 0)) return;
    if (r._fields.shareTenant && r._fields.shareTenant.booleanValue !== true) return;
    const emails = tenants.filter(a => ((a._fields.unitIds || {}).arrayValue || {}).values && a._fields.unitIds.arrayValue.values.some(v => v.stringValue === r.unitId)).map(a => a._id);
    if (emails.length) {
      const mo = Number(String(r.date || '').split('-')[1]) || '';
      n += pushTo_(C, emails, { title: (mo ? mo + '月' : '') + '電費帳單・' + (r.room || ''),
        body: '本期用電 ' + Number(r.kwh || 0).toLocaleString() + ' 度，電費 $' + Number(r.amount).toLocaleString() + '。繳費後請到系統按「回報已繳費」並上傳截圖。', url: C.site, tag: 'bill-' + id });
    }
    fsPatch_(C, 'meterReads/' + id, { pushedAt: new Date().toISOString() });
  });
  return 'sent ' + n;
}

// 管理員手動推播給指定房號的房客（租金提醒、電費帳單再通知）：items = [{ unitId, title, body, tag }]
function pushTenant_(C, d) {
  if (!isAdmin_(C, d)) return { ok: false, error: 'denied' };
  const tenants = fsList_(C, 'access').filter(a => a.role === 'tenant');
  const tokens = fsList_(C, 'pushTokens');
  const res = {};
  (d.items || []).slice(0, 100).forEach(it => {
    const uid = String(it.unitId || '');
    const emails = tenants.filter(a => ((a._fields.unitIds || {}).arrayValue || {}).values && a._fields.unitIds.arrayValue.values.some(v => v.stringValue === uid)).map(a => a._id.toLowerCase());
    const has = tokens.filter(t => emails.indexOf(String(t.email || '').toLowerCase()) >= 0).length;
    const n = has ? pushTo_(C, emails, { title: String(it.title || C.name).slice(0, 80), body: String(it.body || '').slice(0, 200), url: C.site, tag: String(it.tag || '') }) : 0;
    res[uid] = { tenants: emails.length, devices: has, sent: n };
  });
  return { ok: true, result: res };
}

// ---------- 自動續約詢問（每天早上 10 點） ----------
// 租約剩 60 天：第一次詢問；剩 30 天還沒回覆：再問一次；30 天內還沒回覆：每 2 天問一次，直到房客點選回覆（或租約到期）
const RENEW_FIRST = 60, RENEW_SECOND = 30, RENEW_EVERY = 2;
function setupDailyRenewAsk() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === "dailyRenewAsk") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("dailyRenewAsk").timeBased().everyDays(1).atHour(10).inTimezone("Asia/Taipei").create();
  // 不立刻執行：第一次會在下一個早上 10 點自動跑
}
function fsSet_(C, path, obj) {   // 依型別寫入欄位（只更新給的欄位，文件不存在會新建）
  const fields = {};
  Object.keys(obj).forEach(k => { const v = obj[k];
    fields[k] = typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === 'boolean' ? { booleanValue: v } : { stringValue: String(v) }; });
  const r = fsFetch_(fsUrl_(C, path) + '?' + Object.keys(obj).map(k => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&'),
    { method: 'patch', contentType: 'application/json', payload: JSON.stringify({ fields: fields }) });
  if (r.getResponseCode() !== 200) console.warn('fsSet ' + path + ' ' + r.getContentText().slice(0, 200));
}
function dailyRenewAsk() {
  Object.keys(CLIENTS).forEach(k => { try { renewAskFor_(CLIENTS[k]); } catch (err) { console.error(CLIENTS[k].name + '：' + err); } });
}
function renewAskFor_(C) {
  const tz = 'Asia/Taipei', today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const day = s => Math.round((new Date(String(s).slice(0, 10) + 'T00:00:00+08:00') - new Date(today + 'T00:00:00+08:00')) / 86400000);
  const rented = u => u.occ === 'rented' ? true : u.occ === 'vacant' ? false : !!u.tenant;
  const units = fsList_(C, 'units').filter(u => rented(u) && /^\d{4}-\d{2}-\d{2}$/.test(u.leaseEnd || ''));
  const rns = {}; fsList_(C, 'renewals').forEach(r => rns[r._id] = r);
  const tenants = fsList_(C, 'access').filter(a => a.role === 'tenant');
  const now = new Date().toISOString(); let asked = 0;
  units.forEach(u => {
    const left = day(u.leaseEnd); if (left < 0 || left > RENEW_FIRST) return;
    const id = u._id + '_' + u.leaseEnd, r = rns[id];
    if (r && r.status && r.status !== 'asked') return;   // 已回覆就不再問
    let why = '';
    if (!r) why = 'first';
    else if (left <= RENEW_SECOND && r.ask30 !== true) why = 'second';
    else if (left <= RENEW_SECOND && day(r.lastAskDate || String(r.lastAskAt || r.askedAt || '').slice(0, 10) || today) <= -RENEW_EVERY) why = 'again';
    if (!why) return;
    const emails = tenants.filter(a => ((a._fields.unitIds || {}).arrayValue || {}).values && a._fields.unitIds.arrayValue.values.some(v => v.stringValue === u._id)).map(a => a._id);
    const n = Number(r && r.askCount) || 0;
    fsSet_(C, 'renewals/' + id, Object.assign(r ? {} : { unitId: u._id, property: u.property || '', room: u.room || '', leaseEnd: u.leaseEnd, tenantName: (u.tenant || '') + (u.honor || ''), status: 'asked', note: '', askedAt: now, createdAt: now },
      { askCount: n + 1, lastAskAt: now, lastAskDate: today, auto: true }, left <= RENEW_SECOND ? { ask30: true } : {}));
    if (emails.length) pushTo_(C, emails, { title: (n ? '續約提醒・' : '續約詢問・') + (u.room || ''), url: C.site, tag: 'renew-' + id,
      body: '您的租約將於 ' + zhDate_(u.leaseEnd) + ' 到期（剩 ' + left + ' 天），' + (n ? '還沒收到您的回覆，' : '') + '請問是否續約？請打開系統，在最上方回覆「我要續約」「想先聊聊」或「不續約」。' });
    asked++;
  });
  console.log(C.name + '：續約詢問 ' + asked + ' 間');
}

function testMail() {
  Object.keys(CLIENTS).forEach(k => MailApp.sendEmail(CLIENTS[k].admins.join(','), CLIENTS[k].name + '測試信', '收到這封信，代表 Email 通知設定成功。'));
}
// 測試推播：送一則通知到管理員已開啟通知的裝置
function testPush() {
  Object.keys(CLIENTS).forEach(k => console.log(CLIENTS[k].name + '：送出 ' + pushTo_(CLIENTS[k], CLIENTS[k].admins, { title: '測試通知', body: '收到這則通知，代表手機推播設定成功。', url: CLIENTS[k].site, tag: 'test' }) + ' 則'));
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
  MailApp.sendEmail({ to: C.admins.join(","), subject: `【租約到期提醒】${list.length ? list.length + " 間租約 " + LD_DAYS + " 天內到期" : "本週沒有快到期的租約"}`, htmlBody: html, name: C.name });
}
