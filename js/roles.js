// 房客、屋主、管理員各自的額外功能。紀錄簿本體（index.html 裡的主程式）先載入，這裡接在它後面。
(function(){
const hub = window.__fbHub;
const $ = id => document.getElementById(id);
const E = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nowISO = () => new Date().toISOString();
const REQ_TYPE = { repair: "報修", purchase: "代購", assist: "其他協助" };
// 房客送出申請／簽約時寄 Email 通知管理人（透過管理人自己的 Google Apps Script「套房管理通知」寄出；寄不出去也不影響房客送出）
const APPC = () => window.__app || {};
const APPNAME = () => APPC().name || "套房管理系統";
const isAdminEmail = e => (window.__adminEmails || []).includes(String(e || "").toLowerCase());
// opt.email=false：只推播不寄信；opt.push={title, body}：推播的標題與內容（預設用信件主旨與第一行以後的內容）
async function notifyAdmin(kind, subject, lines, opt = {}){
  try{
    const site = location.origin + location.pathname;
    const esc2 = t => String(t).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
    if (!APPC().notifyUrl) return;
    const push = opt.push || { title: subject, body: lines.slice(1).join("　").slice(0, 180) || lines.join(" ").slice(0, 180) };
    const body = JSON.stringify({ key: APPC().notifyKey, client: APPC().id || "", kind, subject, email: opt.email !== false, push: { ...push, url: site },
      text: lines.join("\n") + "\n\n打開" + APPNAME() + "：" + site,
      html: `<div style="font-family:sans-serif;font-size:15px;line-height:1.7">${lines.map(l => `<div>${esc2(l)}</div>`).join("")}<p style="margin-top:18px"><a href="${esc2(site)}" style="background:#2b5d52;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">打開${esc2(APPNAME())}</a></p></div>` });
    // text/plain + no-cors：不觸發跨網域預檢，Apps Script 照樣收得到
    await fetch(APPC().notifyUrl, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" }, body, keepalive: true });
  }catch(_){}
}
// 管理員手動推播給房客：items = [{ unitId, title, body, tag }]，回傳每間房送出幾則（讀不到回應時回傳 null）
async function pushToUnits(items){
  if (!APPC().notifyUrl || !window.__fb || !window.__fb.idToken) return null;
  if (window.__preview) return null;
  const body = JSON.stringify({ key: APPC().notifyKey, client: APPC().id || "", kind: "pushTenant", idToken: await window.__fb.idToken(), items });
  try{ const r = await fetch(APPC().notifyUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body, redirect: "follow" }); const j = await r.json(); return j && j.ok ? j.result : null; }
  catch(_){ try{ await fetch(APPC().notifyUrl, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" }, body }); }catch(__){} return null; }
}
const toastLong = m => { toast(m); clearTimeout(toast.t); toast.t = setTimeout(() => { const t = document.getElementById("toast"); if (t) t.hidden = true; }, 6000); };
// 推播結果說明：哪些房客還沒開啟通知
function pushResultMsg(res, names){
  if (!res) return "已送出推播";
  const ids = Object.keys(res), ok = ids.filter(i => res[i].sent > 0), none = ids.filter(i => !res[i].devices);
  return (ok.length ? `已推播給 ${ok.length} 位房客` : "沒有送出推播") + (none.length ? `；${none.map(i => names[i] || i).join("、")} 還沒開啟通知（請房客加到桌面並開啟通知）` : "");
}
// 管理員送給房客的推播（報修進度、電費帳單）：內容由通知程式自己讀資料產生，並核對管理員身分
async function pushTenants(kind, data){
  try{
    if (!APPC().notifyUrl || window.__preview || !window.__fb || !window.__fb.idToken) return;
    const idToken = await window.__fb.idToken();
    await fetch(APPC().notifyUrl, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ key: APPC().notifyKey, client: APPC().id || "", kind, idToken, ...data }), keepalive: true });
  }catch(_){}
}
const REQ_STATUS = { new: "已送出，等待處理", todo: "已受理", doing: "處理中", done: "已完成", rejected: "不處理" };
const shortProp = p => String(p || "").replace(/^(台|臺)中市.{1,3}區/, "");
// 抄表紀錄的電費文字：房東自行結算的只記度數，不算錢
const chargeTxt = (r, money, fmtN) => r.settle === "owner" ? `${fmtN(r.kwh)} 度（房東自行結算）` : `${fmtN(r.kwh)} 度 × ${r.rate} 元 = ${money(r.amount)}`;
const unitLabel = u => `${shortProp(u.property)} ${u.room}`;
function afterRender(fn){ const orig = window.render; window.render = function(){ const r = orig.apply(this, arguments); try{ fn(); }catch(e){ console.error(e); } return r; }; }

hub.p.then(x => {
  if (!x) return;
  if (x.role === "tenant"){ initTenant(x.acc); initTenantRent(x.acc); }
  else if (x.role === "owner"){ initOwner(x.acc); const go = () => (typeof units !== "undefined" && document.querySelector("nav.views")) ? (initOwnerMeter(x.acc), initReport(x.acc)) : setTimeout(go, 50); go(); }
  else { initAdmin(); const go = () => (typeof db !== "undefined" && db && typeof units !== "undefined") ? (initMeter(), initRent(), initReport(null), initRenewAdmin(), initAnnounce()) : setTimeout(go, 50); go(); }
});

// 照片壓縮：最長邊 1600px，JPEG
async function shrink(file){
  const bmp = await createImageBitmap(file);
  const sc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * sc); cv.height = Math.round(bmp.height * sc);
  cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
  return await new Promise(r => cv.toBlob(r, "image/jpeg", 0.85));
}

/* ======================= 房客 ======================= */
function initTenant(acc){
  const rooms = acc.rooms || {};
  const ids = acc.unitIds || [];
  const box = document.createElement("div"); box.className = "tp"; box.id = "tenantApp";
  box.innerHTML = `
    <div class="tp-head"><img src="icon.png" alt=""><div><h1>房客服務</h1><p>${E(acc.name || "")}${ids.length ? "・" + ids.map(i => E(rooms[i] || "")).join("、") : ""}</p></div></div>
    <section class="tp-ann" id="tpAnn" hidden></section>
    <section class="tp-card tp-renew" id="tpRenew" hidden></section>
    <section class="tp-card" id="tpContracts" hidden></section>
    <section class="tp-card" id="tpRent" hidden></section>
    <section class="tp-card" id="tpMeter"><h2>電費紀錄</h2><p class="tp-hint">載入中…</p></section>
    <section class="tp-card">
      <h2>報修／代購／協助申請</h2>
      <form id="tpForm" novalidate>
        ${ids.length > 1 ? `<label class="tp-f"><span>房號</span><select id="tpUnit">${ids.map(i => `<option value="${E(i)}">${E(rooms[i] || i)}</option>`).join("")}</select></label>` : ""}
        <div class="tp-f"><span>申請類型</span><div class="tp-seg">${Object.entries(REQ_TYPE).map(([k, v], i) => `<label><input type="radio" name="tpType" value="${k}" ${i ? "" : "checked"}><span>${v}</span></label>`).join("")}</div></div>
        <label class="tp-f"><span>狀況說明 *</span><textarea id="tpDesc" rows="4" placeholder="例：浴室水龍頭一直滴水；想請幫忙代購延長線"></textarea></label>
        <label class="tp-f"><span>方便處理的時間</span><input id="tpWhen" placeholder="例：平日晚上 7 點後"></label>
        <label class="tp-f"><span>聯絡電話 *</span><input id="tpPhone" inputmode="tel" value="${E(acc.phone || "")}"></label>
        <div class="tp-f"><span>照片（最多 3 張，選填）</span>
          <div class="tp-photos" id="tpPhotos"></div>
          <label class="tp-btn">＋ 拍照或選照片<input type="file" id="tpFile" accept="image/*" multiple></label></div>
        <p class="tp-err" id="tpErr" hidden></p>
        <button type="submit" class="tp-primary" id="tpSend">送出申請</button>
        <p class="tp-hint" id="tpEmerg">漏水、停電、門鎖故障等緊急狀況，請直接打電話給管理人。</p>
      </form>
    </section>
    <section class="tp-card"><h2>我的申請紀錄</h2><div id="tpList"><p class="tp-hint">載入中…</p></div></section>`;
  document.body.appendChild(box);

  // 管理人電話
  const showAgent = () => { const a = window.agentCfg || (typeof agentCfg !== "undefined" ? agentCfg : {}); const h = $("tpEmerg"); if (a && a.phone && h) h.textContent = `漏水、停電、門鎖故障等緊急狀況，請直接打電話給管理人${a.name ? " " + a.name : ""}：${a.phone}`; };

  // 照片
  let photos = [];
  const drawPhotos = () => { $("tpPhotos").innerHTML = photos.map((p, i) => `<span class="tp-ph"><img src="${p.url}" alt="照片 ${i + 1}"><button type="button" data-rm="${i}" aria-label="移除照片">✕</button></span>`).join(""); };
  $("tpFile").onchange = async e => {
    const fs = [...e.target.files]; e.target.value = "";
    for (const f of fs){ if (photos.length >= 3) break; try{ const b = await shrink(f); photos.push({ blob: b, url: URL.createObjectURL(b) }); }catch(_){} }
    drawPhotos();
  };
  $("tpPhotos").onclick = e => { const b = e.target.closest("[data-rm]"); if (!b) return; URL.revokeObjectURL(photos[+b.dataset.rm].url); photos.splice(+b.dataset.rm, 1); drawPhotos(); };

  $("tpForm").onsubmit = async e => {
    e.preventDefault();
    const err = m => { $("tpErr").textContent = m; $("tpErr").hidden = !m; };
    const unitId = $("tpUnit") ? $("tpUnit").value : ids[0];
    const desc = $("tpDesc").value.trim(), phone = $("tpPhone").value.trim();
    if (!unitId) return err("你的帳號還沒有設定房號，請聯絡管理人。");
    if (!desc) return err("請填寫狀況說明。");
    if (!phone) return err("請填寫聯絡電話。");
    err(""); const btn = $("tpSend"); btn.disabled = true; btn.textContent = "送出中…";
    try{
      const urls = [];
      for (const p of photos) urls.push((await window.__fb.upload(p.blob, { type: "image/jpeg" })).id);
      const label = rooms[unitId] || "";
      await window.__fb.addDoc("requests", { uid: window.__uid, email: (window.__acc && window.__acc.email) || "", unitId, room: label, name: acc.name || "",
        phone, type: document.querySelector("input[name=tpType]:checked").value, desc, when: $("tpWhen").value.trim(), photos: urls, status: "new", createdAt: nowISO() });
      photos.forEach(p => URL.revokeObjectURL(p.url)); photos = []; drawPhotos();
      const tLabel = REQ_TYPE[document.querySelector("input[name=tpType]:checked").value] || "申請", when = $("tpWhen").value.trim();
      notifyAdmin("request", `【${tLabel}】${label} ${acc.name || ""}`, [
        `房客送出了一筆${tLabel}：`, `房號：${label}`, `房客：${acc.name || ""}　電話：${phone}`,
        `狀況：${desc}`, ...(when ? [`方便時間：${when}`] : []), `照片：${urls.length} 張（請到網站查看）`]);
      $("tpDesc").value = ""; $("tpWhen").value = "";
      toast("已送出，管理人會盡快與你聯繫");
    }catch(e2){ err("送出失敗，請檢查網路後再試一次。"); }
    finally{ btn.disabled = false; btn.textContent = "送出申請"; }
  };

  // 公告：管理人依物件發佈，顯示在最上方
  { let anns = [];
    const drawAnn = () => {
      const el = $("tpAnn"), t = today();
      const l = anns.filter(a => !a.until || a.until >= t).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 5);
      el.hidden = !l.length; if (!l.length) return;
      el.innerHTML = l.map(a => `<article class="tp-ann-i"><div class="tp-ann-h"><span class="tp-ann-tag">公告</span><small>${E(zhDate(new Date(a.createdAt).toLocaleDateString("sv-SE")))}</small></div>
        <h3>${E(a.title)}</h3>${a.body ? `<p>${E(a.body).replace(/\n/g, "<br>")}</p>` : ""}${a.until ? `<small class="tp-ann-u">公告至 ${E(zhDate(a.until))}</small>` : ""}</article>`).join("");
    };
    if (ids.length) for (let i = 0; i < ids.length; i += 10){ const part = ids.slice(i, i + 10);
      window.__fb.watch("announcements", l => { anns = anns.filter(a => !(a.unitIds || []).some(x => part.includes(x))).concat(l.filter(a => !anns.some(b => b.id === a.id))); drawAnn(); }, [["unitIds", "array-contains-any", part]]); }
  }

  // 續約詢問：管理人推播詢問後，房客在這裡回覆
  { let rns = [], editing = "", lastList = [];
    const RN = { yes: "我要續約", no: "不續約", talk: "想先聊聊" };
    const drawRenew = () => {
      const el = $("tpRenew"), ri = acc.rentInfo || {}, pv = !!window.__preview;
      // 租約剩 60 天內就自動出現（還沒被詢問過也會出現），已有詢問紀錄的用紀錄
      const auto = ids.filter(i => ri[i] && /^\d{4}-\d{2}-\d{2}$/.test(ri[i].leaseEnd || "") && ri[i].leaseEnd >= today() && ri[i].leaseEnd <= addDays(today(), 60))
        .map(i => ({ id: i + "_" + ri[i].leaseEnd, unitId: i, leaseEnd: ri[i].leaseEnd, status: "asked", _new: true }))
        .filter(x => !rns.some(r => r.id === x.id));
      const l = rns.filter(r => r.status && String(r.leaseEnd) >= addDays(today(), -30)).concat(auto).sort((a, b) => String(a.leaseEnd).localeCompare(String(b.leaseEnd)));
      el.hidden = !l.length; if (!l.length) return;
      el.innerHTML = `<h2>續約確認</h2>${pv ? `<p class="tp-pv">預覽：房客看到的就是這張卡片，預覽時按鈕不會送出。</p>` : ""}` + l.map(r => { const ans = r.status !== "asked" && editing !== r.id;
        return `<div class="tp-rn"><p>你的租約（${E(rooms[r.unitId] || r.room || "")}）將於 <b>${E(zhDate(r.leaseEnd))}</b> 到期，請問是否續約？</p>
        ${ans ? `<p class="tp-rn-ok">已回覆：<b>${E(RN[r.status] || r.status)}</b>${r.note ? `<br><small>${E(r.note)}</small>` : ""}</p><p class="tp-hint">${r.status === "yes" ? "管理人會再跟你聯絡續約與簽約時間。" : r.status === "talk" ? "管理人會再跟你聯絡。" : "管理人會再跟你確認退租事宜。"}</p><div class="tp-row"><button type="button" data-rnedit="${E(r.id)}">修改回覆</button></div>`
          : `<label class="tp-f"><span>想補充的話（選填）</span><textarea data-rnnote="${E(r.id)}" rows="2" maxlength="300" placeholder="例：想續約一年">${E(r.note || "")}</textarea></label>
          <div class="tp-rn-btns"><button type="button" class="tp-primary" data-rnans="yes" data-rnid="${E(r.id)}" ${pv ? "disabled" : ""}>我要續約</button><button type="button" data-rnans="talk" data-rnid="${E(r.id)}" ${pv ? "disabled" : ""}>想先聊聊</button><button type="button" data-rnans="no" data-rnid="${E(r.id)}" ${pv ? "disabled" : ""}>不續約</button></div>`}</div>`; }).join("");
      lastList = l;
    };
    $("tpRenew").addEventListener("click", async e => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.rnedit){ editing = b.dataset.rnedit; drawRenew(); return; }
      if (!b.dataset.rnans) return;
      const r = lastList.find(x => x.id === b.dataset.rnid); if (!r || window.__preview) return;
      const note = (($("tpRenew").querySelector(`[data-rnnote="${CSS.escape(r.id)}"]`) || {}).value || "").trim().slice(0, 300);
      b.disabled = true;
      try{
        const ansD = { status: b.dataset.rnans, note, answeredAt: nowISO(), answeredBy: acc.name || "" };
        if (r._new) await window.__fb.setDoc("renewals/" + r.id, { ...ansD, unitId: r.unitId, room: rooms[r.unitId] || "", leaseEnd: r.leaseEnd, tenantName: acc.name || "", createdAt: nowISO() });   // 還沒被詢問過：直接建立回覆
        else await window.__fb.setDoc("renewals/" + r.id, ansD, true);
        editing = ""; toast("已送出回覆，謝謝！");
        const room = rooms[r.unitId] || r.room || "";
        notifyAdmin("renew", `【續約回覆】${room} ${acc.name || ""}：${RN[b.dataset.rnans]}`, [`房客回覆續約詢問：`, `房號：${room}　房客：${acc.name || ""}`, `租約到期：${zhDate(r.leaseEnd)}`, `回覆：${RN[b.dataset.rnans]}`, ...(note ? [`補充：${note}`] : [])]);
      }catch(_){ b.disabled = false; toast("送出失敗，請再試一次"); }
    });
    if (ids.length) for (let i = 0; i < ids.length; i += 30) { const k = i; window.__fb.watch("renewals", l => { rns = rns.filter(x => !ids.slice(k, k + 30).includes(x.unitId)).concat(l); drawRenew(); }, [["unitId", "in", ids.slice(i, i + 30)]]); }
  }

  // 申請紀錄
  window.__fb.watch("requests", list => {
    list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    $("tpList").innerHTML = list.length ? list.map(r => `<div class="tp-req">
      <div class="tp-req-h"><span class="tp-chip">${E(REQ_TYPE[r.type] || "申請")}</span><span class="tp-st st-${E(r.status)}">${E(REQ_STATUS[r.status] || r.status)}</span></div>
      <p>${E(r.desc)}</p><small>${E(zhDate(String(r.createdAt).slice(0, 10)))}${r.room ? "・" + E(r.room) : ""}</small>
      ${r.due && r.status !== "done" ? `<p class="tp-due">預計處理：${E(zhDate(r.due))}</p>` : ""}
      ${r.handling || (r.status === "done" && r.doneDate) ? `<div class="tp-done">${r.status === "done" ? `<b>✓ 已於 ${E(zhDate(r.doneDate) || "")} 處理完成</b>` : "<b>處理說明</b>"}${r.handling ? `<p>${E(r.handling)}</p>` : ""}</div>` : ""}</div>`).join("")
      : `<p class="tp-hint">還沒有申請紀錄。</p>`;
  }, [["uid", "==", window.__uid]]);

  // 續約合約
  const drawContracts = () => {
    showAgent();
    const cs = (typeof contracts !== "undefined" ? contracts : []).filter(c => c.shareTenant);
    const el = $("tpContracts"); el.hidden = !cs.length;
    cs.sort((a, b) => (a.status === "signed") - (b.status === "signed") || String(b.leaseStart).localeCompare(String(a.leaseStart)));
    el.innerHTML = `<h2>我的合約</h2>` + cs.map(c => {
      const head = `<p><b>${E(c.room)}</b>　租期 ${E(zhDate(c.leaseStart))} 至 ${E(zhDate(c.leaseEnd))}<br>月租 ${E(money(c.rent))}・押金 ${E(money(c.deposit))}</p>`;
      if (c.status === "draft") return `<div class="tp-con">${head}<p class="tp-hint">管理人已準備好續約合約，請先閱讀內容，確認無誤後簽名送出。</p>
        <div class="tp-row"><button type="button" data-tprev="${E(c.id)}">先預覽合約</button><button type="button" class="tp-primary" data-tsign="${E(c.id)}">閱讀並簽署</button></div></div>`;
      if (c.status === "tenantSigned") return `<div class="tp-con">${head}<p class="tp-ok">已送出簽名，等待管理人確認完成。</p></div>`;
      if (c.status === "signed") return `<div class="tp-con">${head}<p class="tp-ok">合約已生效${c.signedVia === "tenant" ? "（線上續約完成）" : ""}。</p><p class="tp-hint">需要紙本的話，按「下載合約 PDF」存到手機，再自行列印。</p><div class="tp-row"><button type="button" data-tview="${E(c.id)}">${c.signedPdf ? "檢視條款" : "檢視合約"}</button><button type="button" class="tp-primary" data-tpdf="${E(c.id)}">下載合約 PDF</button></div></div>`;
      return "";
    }).join("");
  };
  afterRender(drawContracts);
  $("tpContracts").onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    const id = b.dataset.tprev || b.dataset.tsign || b.dataset.tview || b.dataset.tpdf;
    const c = contracts.find(x => x.id === id); if (!c) return;
    if (b.dataset.tprev) openDoc(c, true);
    else if (b.dataset.tsign) startSigning(c);
    else if (b.dataset.tview) openDoc(c);
    else if (b.dataset.tpdf) c.signedPdf ? downloadSigned(c, b) : contractPDF(c, b);
  };

  // 電費紀錄（管理人抄表後自動出現）
  { const fmtN = n => n == null ? "—" : (Math.round(n * 10) / 10).toLocaleString("zh-TW");
    const line = r => r.mode === "split"
      ? `110V ${fmtN(r.prev && r.prev.r110)} → ${fmtN(r.cur && r.cur.r110)}・220V ${fmtN(r.prev && r.prev.r220)} → ${fmtN(r.cur && r.cur.r220)}`
      : `${fmtN(r.prev && r.prev.r)} → ${fmtN(r.cur && r.cur.r)}`;
    const parts = [];
    let payOpen = "", payFiles = [], payBusy = false;   // 房客回報繳費：目前打開的那筆、選好的證明檔
    const canPay = r => !r.paid && r.settle !== "owner" && r.amount > 0;
    const payForm = r => `<div class="tp-pay">
        <label class="tp-pay-ck"><input type="checkbox" id="tpPayOk"> 我已繳納這期電費 ${E(money(r.amount))}</label>
        <label class="tp-pay-up"><input type="file" id="tpPayFile" accept="image/*,application/pdf" multiple hidden>＋ 上傳繳費證明（轉帳截圖、收據照片）</label>
        <div class="tp-pay-files">${payFiles.map((f, i) => `<span>${E(f.name)} <button type="button" data-tpayrm="${i}" aria-label="移除">✕</button></span>`).join("")}</div>
        <input id="tpPayNote" placeholder="備註（選填），例如：轉帳帳號後五碼 12345" maxlength="100">
        <p class="err" id="tpPayErr" hidden></p>
        <div class="tp-row"><button type="button" data-tpaycancel>取消</button><button type="button" class="tp-primary" data-tpaysend="${E(r.id)}">送出</button></div>
      </div>`;
    const drawMeter = () => {
      const l = parts.flat().sort((a, b) => String(b.date + b.createdAt).localeCompare(String(a.date + a.createdAt))).slice(0, 24);
      const el = $("tpMeter"); el.hidden = false;
      el.innerHTML = `<h2>電費紀錄</h2>` + (l.length ? "" : `<p class="tp-hint">目前還沒有電費紀錄。管理人抄完電表後，度數和電費會出現在這裡。</p>`) + l.map(r => `<div class="tp-req">
        <div class="tp-req-h"><span class="tp-chip">${E(zhDate(r.date))}</span>${r.settle === "owner" ? "" : `<span class="tp-st ${r.paid ? "st-done" : "st-todo"}">${r.paid ? "已繳" : "待繳"}</span>`}</div>
        <p>${ids.length > 1 ? E(r.room) + "　" : ""}${E(line(r))}</p><p><b>${E(chargeTxt(r, money, fmtN))}</b></p>
        ${r.paid && r.paidBy === "tenant" ? `<small>已於 ${E(zhDate(r.paidDate || ""))} 回報繳費，附 ${(r.payProof || []).length} 份證明</small>` : ""}
        ${canPay(r) ? (payOpen === r.id ? payForm(r) : `<div class="tp-row"><button type="button" class="tp-primary" data-tpay="${E(r.id)}">回報已繳費</button></div>`) : ""}</div>`).join("");
    };
    $("tpMeter").addEventListener("click", async e => {
      const b = e.target.closest("button"); if (!b || payBusy) return;
      const note = $("tpPayNote") ? $("tpPayNote").value : "", ck = $("tpPayOk") ? $("tpPayOk").checked : false;
      const keep = () => { if ($("tpPayNote")) $("tpPayNote").value = note; if ($("tpPayOk")) $("tpPayOk").checked = ck; };
      if (b.dataset.tpay){ payOpen = b.dataset.tpay; payFiles = []; drawMeter(); return; }
      if (b.dataset.tpaycancel !== undefined){ payOpen = ""; payFiles = []; drawMeter(); return; }
      if (b.dataset.tpayrm){ payFiles.splice(+b.dataset.tpayrm, 1); drawMeter(); keep(); return; }
      if (b.dataset.tpaysend){
        const err = m => { $("tpPayErr").textContent = m; $("tpPayErr").hidden = !m; };
        if (!ck) return err("請勾選「我已繳納這期電費」。");
        if (!payFiles.length) return err("請上傳繳費證明（轉帳截圖或收據照片）。");
        payBusy = true; b.disabled = true; b.textContent = "上傳中…";
        try{
          const proof = [];
          for (const f of payFiles){ const blob = /^image\//.test(f.type) ? await shrink(f) : f;
            proof.push({ id: (await window.__fb.upload(blob, { type: blob.type || f.type })).id, name: f.name, type: blob.type || f.type || "" }); }
          await window.__fb.setDoc("meterReads/" + b.dataset.tpaysend, { paid: true, paidDate: new Date().toLocaleDateString("sv-SE"), paidBy: "tenant", payProof: proof, payNote: note.trim(), updatedAt: new Date().toISOString() }, true);
          payOpen = ""; payFiles = []; payBusy = false; toast("已回報繳費，謝謝！"); drawMeter();
          { const r = parts.flat().find(x => x.id === b.dataset.tpaysend) || {};
            notifyAdmin("pay", `【房客回報已繳電費】${r.room || ""} ${acc.name || ""}`, [`房客回報已繳電費：`, `房號：${r.room || ""}　金額：${r.amount != null ? "$" + Number(r.amount).toLocaleString() : ""}`, `已附繳費證明，請到網站確認。`], { email: false }); }
        }catch(x){ payBusy = false; b.disabled = false; b.textContent = "送出";
          err(x && /permission|權限/i.test(String(x.code || x.message)) ? "系統還在設定中，請稍後再試，或直接告訴管理人。" : "送出失敗，請檢查網路後再試一次。"); }
      }
    });
    $("tpMeter").addEventListener("change", e => {
      if (e.target.id !== "tpPayFile") return;
      const note = $("tpPayNote").value, ck = $("tpPayOk").checked;
      [...e.target.files].forEach(f => { if (payFiles.length < 5 && f.size < 10 * 1024 * 1024) payFiles.push(f); });
      drawMeter(); $("tpPayNote").value = note; $("tpPayOk").checked = ck;
    });
    for (let i = 0; i < ids.length; i += 30){ const k = parts.length; parts.push([]);
      window.__fb.watch("meterReads", l => { parts[k] = l; drawMeter(); }, [["unitId", "in", ids.slice(i, i + 30)], ["shareTenant", "==", true]]); }
    if (!ids.length) drawMeter();
  }

  { const s3 = document.querySelector('#signSteps span[data-s="3"]'); if (s3) s3.textContent = "3 確認送出"; }
  // 簽完名後的確認送出（取代代理人步驟）
  window.__tenantStep3 = b => {
    const c = S.c;
    b.innerHTML = `<h2>確認送出</h2>
      <p class="lead">簽名已完成。送出後，管理人會確認並完成續約，完成後你可以在這裡下載合約。</p>
      <div class="ack"><input type="checkbox" id="tAck"><label for="tAck">我已詳細閱讀合約內容並同意簽署。</label></div>
      <p class="err" id="sErr" hidden></p>
      <div class="nextbar"><button type="button" id="tBack">上一步</button><button type="button" class="primary" id="tSend">送出簽名</button></div>`;
    $("tBack").onclick = () => { S.step = 2; drawStep(); };
    $("tSend").onclick = async () => {
      const err = m => { $("sErr").textContent = m; $("sErr").hidden = false; };
      if (!$("tAck").checked) return err("請勾選確認後再送出。");
      const btn = $("tSend"); btn.disabled = true; btn.textContent = "送出中…";
      let stage = "上傳簽名與證件照片";
      try{
        const up = async (key, blob) => { if (!S.up[key]) S.up[key] = (await assets.upload(blob, { type: blob.type || "image/png" })).id; return S.up[key]; };
        const sigs = { tenant: await up("sig_tenant", dataURLtoBlob(S.sig.tenant)) };
        if (c.hasCoTenant) sigs.tenant2 = await up("sig_tenant2", dataURLtoBlob(S.sig.tenant2));
        if (c.hasGuarantor) sigs.guarantor = await up("sig_guarantor", dataURLtoBlob(S.sig.guarantor));
        let idPhotos;
        if (S.useOldIds) idPhotos = S.reuseIds.slice();
        else { idPhotos = [await up("id_front", S.photos.front), await up("id_back", S.photos.back)];
          if (c.hasCoTenant) idPhotos.push(await up("id_front2", S.photos.front2), await up("id_back2", S.photos.back2)); }
        const now = nowISO(); stage = "儲存合約";
        await ccol.doc(c.id).update({ tenant: c.tenant, tenant2: c.hasCoTenant ? c.tenant2 : {}, guarantor: c.hasGuarantor ? c.guarantor : {}, cleaning: c.cleaning,
          stamps: c.stamps, sigs, idPhotos, actualStamps: c.actual || {}, status: "tenantSigned", tenantSignedAt: now, updatedAt: now });
        { const names = [c.tenant && c.tenant.name, c.hasCoTenant && c.tenant2 && c.tenant2.name].filter(Boolean).join("、");
          notifyAdmin("sign", `【房客已線上簽約】${c.room || ""} ${names}`, [`房客已完成線上簽約，等你確認：`, `物件：${c.property || ""}${c.floor || ""}`, `房號：${c.room || ""}`,
            `承租人：${names}`, `租期：${c.leaseStart || ""} ～ ${c.leaseEnd || ""}`, `請到網站「合約」按「代理人確認完成」。`]); }
        Object.values(S.previews).forEach(u => URL.revokeObjectURL(u)); S = null;
        $("signWrap").hidden = true; document.body.style.overflow = "";
        toast("已送出簽名，管理人確認後就完成續約");
      }catch(e){ btn.disabled = false; btn.textContent = "送出簽名"; console.warn(e);
        const code = String((e && (e.code || e.message)) || "").replace(/^storage\//, "");
        err(`送出失敗（${stage}：${code === "invalid_argument" || /unauthorized|permission/.test(code) ? "沒有權限" : code === "unavailable" ? "網路不穩" : code || "未知錯誤"}）。請截圖給管理人，或稍後再按一次。`); }
    };
  };
}

/* ======================= 屋主 ======================= */
function initOwner(acc){
  const sub = document.querySelector("header .sub");
  if (sub) sub.textContent = `${acc.name || "屋主"} 您好，這裡可以查看您名下房間的租約、合約、維修代墊與電表度數紀錄（僅供閱覽）。`;
  const h = document.querySelector("#viewContracts > .hint"); if (h) h.textContent = "這裡列出您名下房間已完成的租賃合約，可檢視或下載 PDF。";
}

/* ======================= 屋主：電表度數（唯讀） ======================= */
function initOwnerMeter(acc){
  const ids = acc.unitIds || []; let reads = [];
  const fmtN = n => n == null ? "—" : (Math.round(n * 10) / 10).toLocaleString("zh-TW");
  const tab = document.createElement("button"); tab.type = "button"; tab.role = "tab"; tab.id = "vMeter"; tab.dataset.view = "meter"; tab.setAttribute("aria-selected", "false"); tab.textContent = "電表";
  document.querySelector("nav.views").appendChild(tab);
  const view = document.createElement("div"); view.className = "view"; view.id = "viewMeter"; view.hidden = true;
  $("viewContracts").after(view);
  const origSetView = window.setView;
  window.setView = function(v){ origSetView(v); view.hidden = v !== "meter"; tab.setAttribute("aria-selected", v === "meter"); if (v === "meter") draw(); };
  tab.onclick = () => window.setView("meter");
  const line = r => r.mode === "split"
    ? `110V ${fmtN(r.prev && r.prev.r110)} → ${fmtN(r.cur && r.cur.r110)}・220V ${fmtN(r.prev && r.prev.r220)} → ${fmtN(r.cur && r.cur.r220)}`
    : `${fmtN(r.prev && r.prev.r)} → ${fmtN(r.cur && r.cur.r)}`;
  function draw(){
    if (view.hidden) return;
    const us = units.filter(u => ids.includes(u.id)).sort((a, b) => String(a.property).localeCompare(String(b.property)) || String(a.room).localeCompare(String(b.room), "zh-Hant", { numeric: true }));
    const byUnit = u => reads.filter(r => r.unitId === u.id).sort((a, b) => String(b.date + b.createdAt).localeCompare(String(a.date + a.createdAt)));
    const all = us.filter(u => byUnit(u).length);
    const props = [...new Set(all.map(u => String(u.property || "未分類")))];
    if (prop && !props.includes(prop)) prop = "";
    const withReads = all.filter(u => !prop || String(u.property || "未分類") === prop);
    const sel = props.length > 1 ? `<div class="mt-oprop">${["", ...props].map(p => `<button type="button" data-oprop="${E(p)}" class="${p === prop ? "on" : ""}">${p ? E(p) : "全部物件"}</button>`).join("")}</div>` : "";
    const groups = [...new Set(withReads.map(u => String(u.property || "未分類")))];
    view.innerHTML = `<div class="mt-owner"><p class="hint">這裡是管理人每次抄電表的度數與電費（僅供閱覽）。</p>${sel}` + (withReads.length ? groups.map(g => `<h2 class="mt-ogrp">${E(g)}</h2>` + withReads.filter(u => String(u.property || "未分類") === g).map(u => `<section class="mt-hist"><h3>${E(u.room)}</h3>${byUnit(u).map(r => `<div class="mt-hrow mt-om">
        <div class="mt-oh"><span>${E(zhDate(r.date))}</span>${r.tenant ? `<span>${E(r.tenant)}</span>` : ""}</div>
        <div class="mt-ol">${E(line(r))}</div>
        <div><b class="mt-ok">${E(chargeTxt(r, money, fmtN))}</b></div></div>`).join("")}</section>`).join("")).join("")
      : `<section class="mt-hist"><p class="tp-hint">目前還沒有抄表紀錄。</p></section>`) + `</div>`;
  }
  let prop = "";
  try{ prop = localStorage.getItem("rl-oprop") || ""; }catch(_){}
  view.addEventListener("click", e => { const b = e.target.closest("[data-oprop]"); if (!b) return; prop = b.dataset.oprop; try{ localStorage.setItem("rl-oprop", prop); }catch(_){} draw(); });
  const parts = [];
  for (let i = 0; i < ids.length; i += 30){
    const k = parts.length; parts.push([]);
    window.__fb.watch("meterReads", l => { parts[k] = l; reads = parts.flat(); draw(); }, [["unitId", "in", ids.slice(i, i + 30)]]);
  }
  afterRender(draw);
  try{ if (localStorage.getItem("rl-view") === "meter") window.setView("meter"); }catch(_){}
}


/* ======================= 租金繳費 ======================= */
const ymOf = d => String(d || "").slice(0, 7);
const addM = (p, n) => { let [y, m] = p.split("-").map(Number); m += n; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1; return `${y}-${String(m).padStart(2, "0")}`; };
const zhYM = p => { const [y, m] = String(p).split("-").map(Number); return y ? `${y}年${m}月` : ""; };
const coversM = (i, p) => (!i.leaseStart || ymOf(i.leaseStart) <= p) && (!i.leaseEnd || ymOf(i.leaseEnd) >= p);
const payDayTxt = d => { const n = String(d || "").match(/\d+/); return n ? `每月 ${n[0]} 號` : ""; };
const nowYM = () => today().slice(0, 7);
const rentKey = (uid, p) => `${uid}_${p}`;
// 繳租週期：1 每月、2 每兩月、3 每季、6 半年、12 一年；從租期起算月份開始，每 N 個月收一期
const CYC = { 1: "月繳", 2: "兩個月繳", 3: "季繳", 6: "半年繳", 12: "年繳" };
const cycOf = i => [1, 2, 3, 6, 12].includes(+i.payCycle) ? +i.payCycle : 1;
const mDiff = (a, b) => { const [ay, am] = a.split("-").map(Number), [by, bm] = b.split("-").map(Number); return (by - ay) * 12 + bm - am; };
// 週期起算月：有填 payCycleFrom（中途改繳法）就從那個月算，之前的月份照每月繳；沒填就從租期起始月算
const cycFrom = i => /^\d{4}-\d{2}$/.test(i.payCycleFrom || "") ? i.payCycleFrom : ymOf(i.leaseStart);
const cycAt = (i, p) => { const f = cycFrom(i); return f && p < f ? 1 : cycOf(i); };
const isDueM = (i, p) => { const n = cycAt(i, p); if (n === 1) return true; const s = cycFrom(i); if (!s) return true; const d = mDiff(s, p); return d >= 0 && d % n === 0; };
const payDayOf = (i, p) => { const n = String(i.payDay || "").match(/\d+/); return n ? ((p ? cycAt(i, p) : cycOf(i)) > 1 ? `${n[0]} 號` : `每月 ${n[0]} 號`) : ""; };
const billAmt = (i, p) => (+i.rent || 0) * (p ? cycAt(i, p) : cycOf(i));
const billLabel = (i, p) => { const n = cycAt(i, p); if (n === 1) return `${zhYM(p)}租金`; const e = addM(p, n - 1);
  return `${zhYM(p)}～${e.slice(0, 4) === p.slice(0, 4) ? Number(e.slice(5)) + "月" : zhYM(e)}租金（${CYC[n]}）`; };

// ---- 房客：租金繳費（勾選已繳＋上傳匯款證明才算完成） ----
function initTenantRent(acc){
  const ids = acc.unitIds || [], rooms = acc.rooms || {}, box = $("tpRent");
  let pays = [], open = "", files = [], busy = false;
  const info = () => acc.rentInfo || {};
  const periods = id => { const i = info()[id] || {}; if (!(i.rent > 0)) return [];
    const start = [ymOf(i.leaseStart) || addM(nowYM(), -2), addM(nowYM(), -11)].sort().pop(), out = [];
    // 一期的最後一個月落在「開始用系統收租」之後就要收（例如 12 月起的季繳涵蓋 12～2 月，系統 1 月開始也要收這期）
    for (let p = nowYM(); p >= start; p = addM(p, -1)){ if (coversM(i, p) && isDueM(i, p) && (!i.from || addM(p, cycAt(i, p) - 1) >= i.from)) out.push(p); if (out.length >= 12) break; }
    if (!out.length && i.from && i.from > nowYM()){ for (let p = i.from, k = 0; k < 12; p = addM(p, 1), k++) if (coversM(i, p) && isDueM(i, p)){ out.push(p); break; } }   // 系統還沒開始收租：先顯示第一期，可提早回報
    return out; };
  function draw(){
    const list = ids.flatMap(id => periods(id).map(p => ({ id, p, i: info()[id], d: pays.find(x => x.id === rentKey(id, p)) })));
    box.hidden = !list.length; if (!list.length) return;
    box.innerHTML = `<h2>租金繳費</h2><p class="tp-hint">匯款後請按「回報已繳費」，勾選並上傳匯款截圖，就完成這期的繳費登記。</p>` + list.map(({ id, p, i, d }) => {
      const k = rentKey(id, p), paid = d && d.paid;
      return `<div class="tp-req"><div class="tp-req-h"><span class="tp-chip">${E(billLabel(i, p))}</span><span class="tp-st ${paid ? "st-done" : "st-todo"}">${paid ? "已繳" : "待繳"}</span></div>
        <p>${ids.length > 1 ? E(rooms[id] || "") + "　" : ""}<b>${E(money(billAmt(i, p)))}</b>${payDayOf(i, p) ? `<small>　繳費日：${E(payDayOf(i, p))}</small>` : ""}</p>
        ${paid ? `<small>${d.paidBy === "tenant" ? `已於 ${E(zhDate(d.paidDate || ""))} 回報繳費，附 ${(d.payProof || []).length} 份證明` : d.paidBy === "pre" ? "已預繳" : "管理人已確認收款"}</small>` : ""}
        ${paid ? "" : open === k ? `<div class="tp-pay">
          <label class="tp-pay-ck"><input type="checkbox" id="trOk"> 我已繳納 ${E(billLabel(i, p))} ${E(money(billAmt(i, p)))}</label>
          <label class="tp-pay-up"><input type="file" id="trFile" accept="image/*,application/pdf" multiple hidden>＋ 上傳匯款證明（轉帳截圖、收據照片）</label>
          <div class="tp-pay-files">${files.map((f, n) => `<span>${E(f.name)} <button type="button" data-trrm="${n}" aria-label="移除">✕</button></span>`).join("")}</div>
          <input id="trNote" placeholder="備註（選填），例如：轉帳帳號後五碼 12345" maxlength="100">
          <p class="err" id="trErr" hidden></p>
          <div class="tp-row"><button type="button" data-trcancel>取消</button><button type="button" class="tp-primary" data-trsend="${E(k)}">送出</button></div></div>`
          : `<div class="tp-row"><button type="button" class="tp-primary" data-tropen="${E(k)}">回報已繳費</button></div>`}</div>`; }).join("");
  }
  const keepVals = fn => { const n = $("trNote") ? $("trNote").value : "", c = $("trOk") ? $("trOk").checked : false; fn(); if ($("trNote")) $("trNote").value = n; if ($("trOk")) $("trOk").checked = c; };
  box.addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b || busy) return;
    if (b.dataset.tropen){ open = b.dataset.tropen; files = []; draw(); return; }
    if (b.dataset.trcancel !== undefined){ open = ""; files = []; draw(); return; }
    if (b.dataset.trrm){ keepVals(() => { files.splice(+b.dataset.trrm, 1); draw(); }); return; }
    if (b.dataset.trsend){
      const err = m => { $("trErr").textContent = m; $("trErr").hidden = !m; };
      if (!$("trOk").checked) return err("請勾選「我已繳納」。");
      if (!files.length) return err("請上傳匯款證明（轉帳截圖或收據照片）。");
      const k = b.dataset.trsend, uid = k.slice(0, k.lastIndexOf("_")), p = k.slice(k.lastIndexOf("_") + 1), i = info()[uid] || {}, note = $("trNote").value.trim();
      busy = true; b.disabled = true; b.textContent = "上傳中…";
      try{
        const proof = [];
        for (const f of files){ const blob = /^image\//.test(f.type) ? await shrink(f) : f;
          proof.push({ id: (await window.__fb.upload(blob, { type: blob.type || f.type })).id, name: f.name, type: blob.type || f.type || "" }); }
        const ex = pays.find(x => x.id === k), now = new Date().toISOString();
        const d = { paid: true, paidDate: today(), paidBy: "tenant", payProof: proof, payNote: note, updatedAt: now };
        await window.__fb.setDoc("rentPays/" + k, ex ? d : { ...d, unitId: uid, period: p, amount: billAmt(i, p), room: rooms[uid] || "", tenantName: acc.name || "", createdAt: now }, true);
        open = ""; files = []; busy = false; toast("已回報繳費，謝謝！"); draw();
        notifyAdmin("pay", `【房客回報已繳租金】${rooms[uid] || ""} ${acc.name || ""}`, [`房客回報已繳租金：`, `房號：${rooms[uid] || ""}　${billLabel(i, p)}　$${Number(billAmt(i, p)).toLocaleString()}`, `已附匯款證明，請到網站確認。`], { email: false });
      }catch(x){ busy = false; b.disabled = false; b.textContent = "送出";
        err(x && /permission|權限/i.test(String(x.code || x.message)) ? "系統還在設定中，請稍後再試，或直接告訴管理人。" : "送出失敗，請檢查網路後再試一次。"); }
    }
  });
  box.addEventListener("change", e => { if (e.target.id !== "trFile") return;
    const add = [...e.target.files]; keepVals(() => { add.forEach(f => { if (files.length < 5 && f.size < 10 * 1024 * 1024) files.push(f); }); draw(); }); });
  if (ids.length) window.__fb.watch("rentPays", l => { pays = l; if (!busy) keepVals(draw); }, [["unitId", "in", ids.slice(0, 30)], ["tenantName", "==", acc.name || ""]]);
  draw();
}

// ---- 管理員：租金分頁（每月誰繳了、證明、手動標記已收） ----
function initRent(){
  let pays = [], month = nowYM(), propF = "", start = "", prepay = "";
  const tab = document.createElement("button"); tab.type = "button"; tab.role = "tab"; tab.id = "vRent"; tab.dataset.view = "rent"; tab.setAttribute("aria-selected", "false"); tab.textContent = "租金";
  document.querySelector("nav.views").appendChild(tab);
  const view = document.createElement("div"); view.className = "view"; view.id = "viewRent"; view.hidden = true;
  $("viewMeter") ? $("viewMeter").after(view) : $("viewContracts").after(view);
  const origSetView = window.setView;
  window.setView = function(v){ origSetView(v); view.hidden = v !== "rent"; tab.setAttribute("aria-selected", v === "rent"); if (v === "rent") draw(); };
  tab.onclick = () => window.setView("rent");
  const rented = u => window.__rented ? window.__rented(u) : !!u.tenant;
  const due = () => units.filter(u => rented(u) && +u.rent > 0 && coversM(u, month) && isDueM(u, month) && (!start || addM(month, cycAt(u, month) - 1) >= start) && (!propF || u.property === propF))
    .sort((a, b) => String(a.property).localeCompare(String(b.property)) || String(a.room).localeCompare(String(b.room), "zh-Hant", { numeric: true }));
  const payOf = u => pays.find(x => x.id === rentKey(u.id, month));
  function draw(){
    if (view.hidden) return;
    const ps = [...new Set(units.map(u => u.property))].sort(), l = due();
    const got = l.filter(u => (payOf(u) || {}).paid), sum = a => a.reduce((t, u) => t + billAmt(u, month), 0);
    view.innerHTML = `<div class="rt-top">
        <label class="field"><span>月份</span><input type="month" id="rtMonth" value="${E(month)}"></label>
        <label class="field"><span>物件</span><select id="rtProp"><option value="">全部物件</option>${ps.map(p => `<option ${p === propF ? "selected" : ""}>${E(p)}</option>`).join("")}</select></label>
        <label class="field"><span>從哪個月開始用系統收租</span><input type="month" id="rtStart" value="${E(start)}"></label></div>
      ${start && month < start && !l.length ? `<p class="hint rt-before">${E(zhYM(month))}在系統開始收租（${E(zhYM(start))}）之前，不列入應收；之前的租金照你原本的方式記錄即可。</p>` : ""}
      <div class="rt-sum"><div><small>應收</small><b>${l.length} 間・${E(money(sum(l)))}</b></div><div><small>已收</small><b class="ok">${got.length} 間・${E(money(sum(got)))}</b></div><div><small>未收</small><b class="bad">${l.length - got.length} 間・${E(money(sum(l) - sum(got)))}</b></div></div>
      <p class="hint">房客匯款後會在自己的頁面勾選已繳並上傳匯款截圖，這裡會自動變成已收款。收到現金或要更正時，直接勾選或取消「已收款」。</p>
      ${l.length - got.length ? `<div class="rt-copy"><button type="button" data-rtcopy>複製未繳名單</button><button type="button" class="primary" data-rtpushall>推播提醒全部未繳（${l.length - got.length}）</button></div>` : ""}
      <section class="mt-hist">${l.length ? l.map(u => { const d = payOf(u) || {};
        return `<div class="mt-hrow${d.paid ? " paid" : ""}"><b>${E(shortProp(u.property))} ${E(u.room)}</b><span>${E((u.tenant || "") + (u.honor || ""))}</span>
          <span class="mt-hk">${E(money(billAmt(u, month)))}<small>（${cycAt(u, month) > 1 ? E(CYC[cycAt(u, month)]) + "・" + E(zhYM(month).replace(/^\d+年/, "")) + "～" + E(zhYM(addM(month, cycAt(u, month) - 1)).replace(/^\d+年/, "")) + (payDayOf(u, month) ? "・" : "") : ""}${E(payDayOf(u, month))}）</small></span>
          <label class="mt-paid"><input type="checkbox" data-rtpaid="${E(u.id)}" ${d.paid ? "checked" : ""}> 已收款</label>
          ${d.paid ? (d.paidBy === "pre" ? `<span class="mt-proof">預繳（系統啟用前已收）</span>` : "") : prepay === u.id
            ? `<span class="rt-pre">已預繳到 <input type="month" id="rtPreTo" value="${E(addM(month, 2))}" min="${E(month)}"> <button type="button" class="primary" data-rtpreok="${E(u.id)}">確定</button><button type="button" data-rtprecancel>取消</button></span>`
            : `<button type="button" class="rt-prebtn" data-rtpre="${E(u.id)}">登記預繳</button><button type="button" class="rt-prebtn" data-rtpush="${E(u.id)}">推播提醒</button>`}
          ${(d.payProof || []).length ? `<span class="mt-proof">${d.paid ? "房客回報已繳" : "房客曾回報"}${d.paidDate ? "（" + E(d.paidDate.slice(5).replace("-", "/")) + "）" : ""}：${d.payProof.map((f, i) => `<a href="${E(f.id)}" target="_blank" rel="noopener">證明${d.payProof.length > 1 ? i + 1 : ""}</a>`).join("、")}${d.payNote ? `<small>${E(d.payNote)}</small>` : ""}</span>` : ""}</div>`; }).join("")
        : `<p class="hint">這個月沒有需要收租的房間（房號要填月租金與租期）。</p>`}</section>`;
    enhanceDates && enhanceDates(view);
  }
  view.addEventListener("change", async e => {
    const t = e.target;
    if (t.id === "rtMonth"){ if (/^\d{4}-\d{2}$/.test(t.value)){ month = t.value; draw(); } return; }
    if (t.id === "rtProp"){ propF = t.value; draw(); return; }
    if (t.id === "rtStart"){ await window.__fb.setDoc("settings/rent", { startMonth: t.value || "" }, true).catch(() => {}); toast(t.value ? `已設定從 ${zhYM(t.value)} 開始用系統收租` : "已取消開始月份"); return; }
    if (t.dataset.rtpaid){
      const u = units.find(x => x.id === t.dataset.rtpaid); if (!u) return;
      const k = rentKey(u.id, month), ex = payOf(u), now = new Date().toISOString();
      const d = { paid: t.checked, paidDate: t.checked ? (ex && ex.paidDate) || today() : "", ...(t.checked && !(ex && ex.paidBy === "tenant") ? { paidBy: "admin" } : {}), updatedAt: now };
      try{ await window.__fb.setDoc("rentPays/" + k, ex ? d : { ...d, unitId: u.id, period: month, amount: billAmt(u, month), property: u.property, room: unitLabel(u), tenantName: (u.tenant || "") + (u.honor || ""), createdAt: now }, true);
        toast(t.checked ? "已標記收款" : "已改為未收"); }catch(_){ toast("儲存失敗，請再試一次"); t.checked = !t.checked; }
    }
  });
  view.addEventListener("click", async e => {
    const pb = e.target.closest("button");
    if (pb && pb.dataset.rtpre){ prepay = pb.dataset.rtpre; draw(); return; }
    if (pb && pb.dataset.rtprecancel !== undefined){ prepay = ""; draw(); return; }
    if (pb && pb.dataset.rtpreok){   // 預繳：把這個月到「已預繳到」的每個月都標成已收
      const u = units.find(x => x.id === pb.dataset.rtpreok), to = $("rtPreTo").value; if (!u || !/^\d{4}-\d{2}$/.test(to) || to < month) return toast("請選擇預繳到哪個月");
      pb.disabled = true; let n = 0; const now = new Date().toISOString();
      for (let p = month; p <= to && n < 24; p = addM(p, 1)){ if (!coversM(u, p) || !isDueM(u, p)) continue; const ex = pays.find(x => x.id === rentKey(u.id, p)); if (ex && ex.paid) continue;
        await window.__fb.setDoc("rentPays/" + rentKey(u.id, p), { paid: true, paidDate: today(), paidBy: "pre", payNote: "預繳（系統啟用前已收）", updatedAt: now,
          ...(ex ? {} : { unitId: u.id, period: p, amount: billAmt(u, p), property: u.property, room: unitLabel(u), tenantName: (u.tenant || "") + (u.honor || ""), createdAt: now }) }, true); n++; }
      prepay = ""; toast(`已登記 ${n} 個月預繳`); draw(); return; }
    if (pb && (pb.dataset.rtpush || pb.dataset.rtpushall !== undefined)){
      const l = pb.dataset.rtpush ? due().filter(u => u.id === pb.dataset.rtpush) : due().filter(u => !(payOf(u) || {}).paid && !((payOf(u) || {}).payProof || []).length);
      if (!l.length) return toast("沒有需要提醒的房客（已回報繳費的不會再提醒）");
      if (pb.dataset.rtpushall !== undefined && pb.dataset.armed !== "1"){ pb.dataset.armed = "1"; pb.textContent = `確定推播給 ${l.length} 位房客？`; return; }
      const txt0 = pb.textContent; pb.disabled = true; pb.textContent = "推播中…";
      const items = l.map(u => ({ unitId: u.id, tag: "rent-" + u.id + "-" + month, title: `${Number(month.slice(5))}月租金繳費提醒・${u.room}`,
        body: `${billLabel(u, month)} ${money(billAmt(u, month))}${payDayOf(u, month) ? "，繳費日：" + payDayOf(u, month) : ""}。匯款後請到系統按「回報已繳費」並上傳匯款截圖，謝謝！` }));
      const res = await pushToUnits(items);
      toastLong(pushResultMsg(res, Object.fromEntries(l.map(u => [u.id, u.room + (u.tenant ? " " + u.tenant + (u.honor || "") : "")]))));
      pb.disabled = false; delete pb.dataset.armed; pb.textContent = pb.dataset.rtpush ? "推播提醒" : txt0.replace(/^確定.*$/, "推播提醒全部未繳"); return; }
    const b = e.target.closest("[data-rtcopy]"); if (!b) return;
    const l = due().filter(u => !(payOf(u) || {}).paid);
    const txt = `【${Number(month.slice(5))}月租金未繳】\n` + l.map(u => `${shortProp(u.property)} ${u.room} ${(u.tenant || "") + (u.honor || "")}：${money(billAmt(u, month)).replace("$", "")} 元${cycAt(u, month) > 1 ? "（" + CYC[cycAt(u, month)] + "）" : ""}${payDayOf(u, month) ? "（" + payDayOf(u, month) + "）" : ""}`).join("\n");
    try{ await navigator.clipboard.writeText(txt); b.textContent = "已複製"; }catch(_){ b.textContent = "複製失敗"; }
    setTimeout(() => b.textContent = "複製未繳名單", 1500);
  });
  window.__fb.watch("rentPays", l => { pays = l; draw(); });
  db.doc("settings/rent").onSnapshot(d => { start = (d.exists && d.data().startMonth) || ""; window.__rentStart = start; if (window.__syncTenantRent) window.__syncTenantRent(); draw(); }, () => {});
  afterRender(draw);
  try{ if (localStorage.getItem("rl-view") === "rent") window.setView("rent"); }catch(_){}
}


/* ======================= 公告（管理員） ======================= */
function initAnnounce(){
  let anns = [], editing = null;
  const tab = document.createElement("button"); tab.type = "button"; tab.role = "tab"; tab.id = "vAnn"; tab.dataset.view = "ann"; tab.setAttribute("aria-selected", "false"); tab.textContent = "公告";
  document.querySelector("nav.views").appendChild(tab);
  const view = document.createElement("div"); view.className = "view"; view.id = "viewAnn"; view.hidden = true;
  ($("viewRent") || $("viewContracts")).after(view);
  const origSetView = window.setView;
  window.setView = function(v){ origSetView(v); view.hidden = v !== "ann"; tab.setAttribute("aria-selected", v === "ann"); if (v === "ann") draw(); };
  tab.onclick = () => window.setView("ann");
  const props = () => [...new Set(units.map(u => u.property).filter(Boolean))].sort();
  const unitsOf = ps => units.filter(u => ps.includes(u.property)).map(u => u.id);
  function draw(){   // 表單只在第一次、按修改或存檔後重畫（打字中不會被洗掉），清單每次更新
    if (view.hidden) return;
    if (!$("anFormBox")){ view.innerHTML = `<div id="anFormBox"></div><section class="mt-hist" id="anList"></section>`; drawForm(); }
    drawList();
  }
  function drawForm(){
    const ps = props(), e = editing || {}, sel = e.props || [];
    $("anFormBox").innerHTML = `<section class="an-form">
        <h3>${editing && editing.id ? "修改公告" : "發佈公告"}</h3>
        <div class="an-props"><span>發給哪些物件的房客</span>
          <label class="an-all"><input type="checkbox" id="anAll" ${ps.length && ps.every(p => sel.includes(p)) ? "checked" : ""}> 全部物件</label>
          ${ps.map(p => `<label><input type="checkbox" data-anp="${E(p)}" ${sel.includes(p) ? "checked" : ""}> ${E(shortProp(p))}</label>`).join("")}</div>
        <label class="field"><span>標題 *</span><input id="anTitle" maxlength="60" placeholder="例：12/15（一）上午 9～12 點停水" value="${E(e.title || "")}"></label>
        <label class="field"><span>內容</span><textarea id="anBody" rows="4" maxlength="1000" placeholder="例：自來水公司管線維修，請提前儲水。">${E(e.body || "")}</textarea></label>
        <label class="field"><span>顯示到哪天（選填，過了就自動消失）</span><input type="date" id="anUntil" value="${E(e.until || "")}"></label>
        <label class="an-push"><input type="checkbox" id="anPush" ${editing && editing.id ? "" : "checked"}> 同時推播通知房客</label>
        <p class="err" id="anErr" hidden></p>
        <div class="an-act">${editing && editing.id ? `<button type="button" id="anCancel">取消修改</button>` : ""}<button type="button" class="primary" id="anSave">${editing && editing.id ? "儲存修改" : "發佈公告"}</button></div>
      </section>`;
    enhanceDates && enhanceDates($("anFormBox"));
  }
  function drawList(){
    $("anList").innerHTML = `<h3>已發佈的公告</h3>${anns.length ? [...anns].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map(a => { const old = a.until && a.until < today();
        return `<div class="an-row${old ? " old" : ""}"><div><b>${E(a.title)}</b>${old ? `<em>已過期</em>` : ""}<p>${E(a.body || "").replace(/\n/g, "<br>")}</p>
          <small>${E(zhDate(new Date(a.createdAt).toLocaleDateString("sv-SE")))}・${(a.props || []).map(p => E(shortProp(p))).join("、")}${a.until ? "・顯示到 " + E(zhDate(a.until)) : ""}${a.pushed != null ? "・推播 " + E(a.pushed) + " 位房客" : ""}</small></div>
          <span class="mt-ha"><button type="button" data-anedit="${E(a.id)}">修改</button><button type="button" data-anpush="${E(a.id)}">再推播</button><button type="button" class="danger" data-andel="${E(a.id)}">刪除</button></span></div>`; }).join("") : `<p class="hint">還沒有公告。</p>`}`;
  }
  const doPush = async a => {
    const items = (a.unitIds || []).filter(id => { const u = units.find(x => x.id === id); return u && (window.__rented ? window.__rented(u) : u.tenant); })
      .map(id => ({ unitId: id, tag: "ann-" + a.id, title: "公告：" + a.title, body: (a.body || "").replace(/\s+/g, " ").slice(0, 150) || "請打開系統查看公告內容。" }));
    if (!items.length) return null;
    const res = await pushToUnits(items);
    if (res) window.__fb.setDoc("announcements/" + a.id, { pushed: Object.values(res).filter(r => r.sent > 0).length }, true).catch(() => {});
    return { res, names: Object.fromEntries(items.map(i => { const u = units.find(x => x.id === i.unitId); return [i.unitId, (u.room || "") + (u.tenant ? " " + u.tenant + (u.honor || "") : "")]; })) };
  };
  view.addEventListener("change", e => {
    if (e.target.id === "anAll") view.querySelectorAll("[data-anp]").forEach(c => c.checked = e.target.checked);
    else if (e.target.dataset.anp !== undefined){ const all = [...view.querySelectorAll("[data-anp]")]; $("anAll").checked = all.every(c => c.checked); }
  });
  view.addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "anCancel"){ editing = null; drawForm(); return; }
    if (b.dataset.anedit){ editing = anns.find(a => a.id === b.dataset.anedit) || null; drawForm(); view.scrollIntoView({ behavior: "smooth" }); return; }
    if (b.dataset.andel){
      if (b.dataset.armed !== "1"){ b.dataset.armed = "1"; b.textContent = "確定刪除？"; return; }
      await window.__fb.deleteDoc("announcements/" + b.dataset.andel).catch(() => toast("刪除失敗")); toast("已刪除公告"); return; }
    if (b.dataset.anpush){
      const a = anns.find(x => x.id === b.dataset.anpush); if (!a) return;
      b.disabled = true; b.textContent = "推播中…"; const r = await doPush(a);
      toastLong(r ? pushResultMsg(r.res, r.names) : "這些物件目前沒有出租中的房客"); b.disabled = false; b.textContent = "再推播"; return; }
    if (b.id === "anSave"){
      const err = m => { $("anErr").textContent = m; $("anErr").hidden = !m; };
      const ps = [...view.querySelectorAll("[data-anp]:checked")].map(c => c.dataset.anp), title = $("anTitle").value.trim(), body = $("anBody").value.trim(), until = $("anUntil").value || "";
      if (!ps.length) return err("請勾選要發給哪些物件。");
      if (!title) return err("請輸入標題。");
      err(""); b.disabled = true; b.textContent = "儲存中…";
      try{
        const d = { title, body, until, props: ps, unitIds: unitsOf(ps), updatedAt: nowISO() };
        let id = editing && editing.id;
        if (id) await window.__fb.setDoc("announcements/" + id, d, true);
        else id = await window.__fb.addDoc("announcements", { ...d, createdAt: nowISO() });
        const push = $("anPush").checked; editing = null; drawForm();
        if (push){ const r = await doPush({ id, ...d }); toastLong((r ? pushResultMsg(r.res, r.names) : "已發佈（這些物件目前沒有出租中的房客）")); }
        else toast("已儲存公告");
      }catch(_){ b.disabled = false; b.textContent = "發佈公告"; err("儲存失敗，請再試一次。"); }
    }
  });
  window.__fb.watch("announcements", l => { anns = l; draw(); });
  afterRender(() => { if (!view.hidden) drawList(); });
}

/* ======================= 續約詢問（管理員） ======================= */
function initRenewAdmin(){
  let rn = [];
  const ST = { asked: "已詢問，等房客回覆", yes: "房客：要續約", no: "房客：不續約", talk: "房客：想先聊聊" };
  const box = $("expiring"); if (!box) return;
  const deco = () => box.querySelectorAll("li[data-exunit]").forEach(li => {
    const uid = li.dataset.exunit, end = li.dataset.exend; if (!uid) return;
    const r = rn.find(x => x.id === uid + "_" + end);
    let el = li.querySelector(".ex-rn"); if (!el){ el = document.createElement("span"); el.className = "ex-rn"; li.append(el); }
    el.innerHTML = (r ? `<em class="rn-${E(r.status)}">${E(r.status === "asked" ? `已詢問${+r.askCount > 1 ? " " + r.askCount + " 次" : ""}，等房客回覆` : ST[r.status] || r.status)}${r.note ? "：" + E(r.note) : ""}</em>` : `<em>早上 10 點會自動推播詢問</em>`)
      + `<button type="button" data-rnask="${E(uid)}" data-rnend="${E(end)}">${r ? "再推播一次" : "推播詢問續約"}</button>`;
  });
  box.addEventListener("click", async e => {
    const b = e.target.closest("[data-rnask]"); if (!b) return;
    const u = units.find(x => x.id === b.dataset.rnask), end = b.dataset.rnend; if (!u) return;
    const id = u.id + "_" + end, old = rn.find(x => x.id === id);
    b.disabled = true; b.textContent = "推播中…";
    try{
      await window.__fb.setDoc("renewals/" + id, { unitId: u.id, property: u.property || "", room: u.room || "", leaseEnd: end, tenantName: (u.tenant || "") + (u.honor || ""),
        status: "asked", note: "", askedAt: nowISO(), askCount: ((old && +old.askCount) || 0) + 1, lastAskAt: nowISO(), lastAskDate: today(), ...(old ? {} : { createdAt: nowISO() }) }, true);
      const res = await pushToUnits([{ unitId: u.id, tag: "renew-" + id, title: `續約詢問・${u.room || ""}`,
        body: `您的租約將於 ${zhDate(end)} 到期，請問是否續約？請打開系統，在最上方回覆「我要續約」「想先聊聊」或「不續約」。` }]);
      toastLong(pushResultMsg(res, { [u.id]: (u.room || "") + (u.tenant ? " " + u.tenant + (u.honor || "") : "") }) + (res && res[u.id] && !res[u.id].devices ? "；房客打開系統時也會看到續約詢問" : ""));
    }catch(_){ toast("送出失敗，請再試一次"); }
    b.disabled = false; deco();
  });
  window.__fb.watch("renewals", l => { rn = l; deco(); });
  afterRender(deco);
}

/* ======================= 報表（管理員＋屋主） ======================= */
function initReport(acc){
  const isOwner = !!acc, ids = acc ? (acc.unitIds || []) : null;
  // 屋主只能看已結算的月份：當月要到次月 1 日才開放（例如 12 月報表 1/1 起才看得到）
  const capYM = () => isOwner ? addM(nowYM(), -1) : "9999-12", capEnd = () => capYM() + "-31";
  const lastDay = p => { const [y, m] = p.split("-").map(Number); return `${p}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`; };
  let rentPays = [], mReads = [], prop = "", mode = "month", ym = isOwner ? capYM() : nowYM(), yr = (isOwner ? capYM() : nowYM()).slice(0, 4), cFrom = (isOwner ? capYM() : nowYM()) + "-01", cTo = isOwner ? lastDay(capYM()) : today();
  const tab = document.createElement("button"); tab.type = "button"; tab.role = "tab"; tab.id = "vReport"; tab.dataset.view = "report"; tab.setAttribute("aria-selected", "false"); tab.textContent = "報表";
  document.querySelector("nav.views").appendChild(tab);
  const view = document.createElement("div"); view.className = "view"; view.id = "viewReport"; view.hidden = true;
  ($("viewRent") || $("viewMeter") || $("viewContracts")).after(view);
  const origSetView = window.setView;
  window.setView = function(v){ origSetView(v); view.hidden = v !== "report"; tab.setAttribute("aria-selected", v === "report"); if (v === "report") draw(); };
  tab.onclick = () => window.setView("report");
  const myUnits = () => isOwner ? units.filter(u => ids.includes(u.unitId || u.id)) : units;
  const uid = u => u.unitId || u.id;
  const props = () => [...new Set(myUnits().map(u => u.property))].filter(Boolean).sort();
  const mask = n => { n = String(n || ""); if (!n) return ""; const h = (n.match(/(先生|小姐|女士)$/) || [""])[0], b = n.slice(0, n.length - h.length); return b.slice(0, 1) + (b.length > 1 ? "○○" : "") + h; };
  const range = () => { const r = mode === "month" ? [ym + "-01", ym + "-31"] : mode === "year" ? [yr + "-01-01", yr + "-12-31"] : [cFrom, cTo];
    if (isOwner && r[1] > capEnd()) r[1] = lastDay(capYM());
    return r; };
  const months = (a, b) => { const out = []; for (let p = a.slice(0, 7); p <= b.slice(0, 7) && out.length < 60; p = addM(p, 1)) out.push(p); return out; };
  const inR = (d, a, b) => d && d >= a && d <= b;
  const n0 = v => Math.round(+v || 0);
  const fmt = v => n0(v).toLocaleString("zh-TW");
  const md = d => d ? d.slice(5).replace("-", "/") : "";
  const MG = { pct: "租金收入的百分比", fixed: "每月固定金額", room: "每間出租中房間每月" };
  function data(p){
    const [a, b] = range(), ms = months(a, b), us = myUnits().filter(u => u.property === p).sort((x, y) => String(x.room).localeCompare(String(y.room), "zh-Hant", { numeric: true }));
    const from = (us.find(u => u.rentFrom) || {}).rentFrom || window.__rentStart || "";
    const rentRows = us.filter(u => +u.rent > 0).map(u => {
      const due = ms.filter(m => coversM(u, m) && isDueM(u, m) && (!from || addM(m, cycAt(u, m) - 1) >= from) && (u.tenant || u.occ === "rented"));
      const paidM = due.filter(m => (rentPays.find(x => x.id === rentKey(uid(u), m)) || {}).paid);
      const amtOf = ms2 => ms2.reduce((t, m) => t + n0(billAmt(u, m)), 0);
      return { u, due, paidM, amt: n0(billAmt(u, due[due.length - 1] || ms[0])), dueAmt: amtOf(due), paidAmt: amtOf(paidM) }; }).filter(r => r.due.length);
    const rentDue = rentRows.reduce((t, r) => t + r.dueAmt, 0), rentGot = rentRows.reduce((t, r) => t + r.paidAmt, 0);
    const uids = new Set(us.map(uid));
    const reads = mReads.filter(r => uids.has(r.unitId) && inR(r.date, a, b)).sort((x, y) => String(x.date).localeCompare(String(y.date)) || String(x.room).localeCompare(String(y.room), "zh-Hant", { numeric: true }));
    const elecAll = reads.filter(r => r.settle !== "owner").reduce((t, r) => t + n0(r.amount), 0), elecGot = reads.filter(r => r.settle !== "owner" && r.paid).reduce((t, r) => t + n0(r.amount), 0);
    const recs = records.filter(r => r.property === p && inR(r.date, a, b));
    const repairs = recs.filter(r => ["repair", "purchase", "assist"].includes(r.type) && r.bearer === "landlord" && +r.amount > 0).sort((x, y) => x.date.localeCompare(y.date));
    const repTot = repairs.reduce((t, r) => t + n0(r.amount), 0);
    const deps = recs.filter(r => (r.type === "sign" && +r.deposit > 0) || (r.type === "moveout" && +r.deposit > 0)).sort((x, y) => x.date.localeCompare(y.date)).map(r => ({ r, v: r.type === "sign" ? n0(r.deposit) : -n0(r.deposit) }));
    const depTot = deps.reduce((t, d) => t + d.v, 0);
    const mg = (us.find(u => u.mgmt) || {}).mgmt || (properties && (properties.find(x => x.name === p) || {}).mgmt) || null;
    let mgTot = 0, mgTxt = "";
    if (mg && +mg.value > 0){
      if (mg.type === "pct"){ mgTot = Math.round(rentGot * mg.value / 100); mgTxt = `已收租金 ${fmt(rentGot)} × ${mg.value}%`; }
      else if (mg.type === "fixed"){ mgTot = n0(mg.value) * ms.length; mgTxt = `每月 ${fmt(mg.value)} 元 × ${ms.length} 個月`; }
      else if (mg.type === "room"){ const rm = ms.reduce((t, m) => t + us.filter(u => +u.rent > 0 && coversM(u, m) && (u.tenant || u.occ === "rented")).length, 0); mgTot = n0(mg.value) * rm; mgTxt = `每間每月 ${fmt(mg.value)} 元 × ${rm} 間月`; }
    }
    const income = rentGot + elecGot + depTot, cost = repTot + mgTot;
    const t0 = today(), soon = us.filter(u => (u.tenant || u.occ === "rented") && u.leaseEnd && u.leaseEnd >= t0 && u.leaseEnd <= (() => { const d = new Date(); d.setDate(d.getDate() + 60); return d.toLocaleDateString("sv-SE"); })());
    const events = recs.filter(r => ["sign", "renew", "moveout"].includes(r.type)).map(r => ({ room: r.room, txt: r.type === "sign" ? "新房客簽約" : r.type === "renew" ? "續約" : "退租", d: r.date }))
      .concat(soon.map(u => ({ room: u.room, txt: "租約即將到期", d: u.leaseEnd }))).sort((x, y) => String(x.d).localeCompare(String(y.d)));
    const rented = us.filter(u => u.tenant || u.occ === "rented").length;
    return { a, b, ms, us, rentRows, rentDue, rentGot, reads, elecAll, elecGot, repairs, repTot, deps, depTot, mg, mgTot, mgTxt, income, cost, net: income - cost, events, rented };
  }
  function html(p){
    const d = data(p), one = mode === "month", title = one ? "物件月報" : mode === "year" ? "物件年報" : "物件報表";
    const owners = [...new Set(d.us.map(u => u.owner).filter(Boolean))].join("、");
    const st = ok => `<span class="rp-c ${ok ? "ok" : "no"}">${ok ? "已收款" : "未收款"}</span>`;
    return `<div class="rp-page">
      <div class="rp-hd"><div><h1>${title}</h1><p>${E(p)}${owners ? "　・　屋主：" + E(owners) : ""}</p></div>
        <div class="rp-r">報表期間：${E(zhDate(d.a).replace(/（.）/, ""))}～${E(zhDate(d.b > today() && one ? d.b.slice(0, 8) + new Date(+d.b.slice(0, 4), +d.b.slice(5, 7), 0).getDate() : d.b).replace(/（.）/, ""))}<br>產出日期：${E(zhDate(today()).replace(/（.）/, ""))}</div></div>
      <div class="rp-tiles">
        <div><small>收入合計</small><b class="ok">$${fmt(d.income)}</b><small>租金 ${fmt(d.rentGot)}・電費 ${fmt(d.elecGot)}・押金 ${fmt(d.depTot)}</small></div>
        <div><small>房東負擔支出</small><b class="bad">$${fmt(d.repTot)}</b><small>修繕・代購 ${d.repairs.length} 筆</small></div>
        <div><small>代管費</small><b class="bad">$${fmt(d.mgTot)}</b><small>${E(d.mgTxt || "未設定")}</small></div>
        <div class="net"><small>本期淨額</small><b>$${fmt(d.net)}</b><small>收入－支出－代管費</small></div></div>
      <p class="rp-sub">出租狀況：共 ${d.us.length} 間，出租中 ${d.rented} 間、空房 ${d.us.length - d.rented} 間</p>
      <h2>租金</h2>${d.rentRows.length ? `<table><tr><th>房號</th><th>房客</th><th class="n">每期租金</th>${one ? "<th>狀態</th>" : `<th class="n">已收</th><th class="n">未收</th>`}</tr>
        ${d.rentRows.map(r => `<tr><td>${E(r.u.room)}</td><td>${E(mask((r.u.tenant || "") + (r.u.honor || "")))}</td><td class="n">${fmt(r.amt)}</td>${one ? `<td>${st(r.paidM.length === r.due.length)}</td>` : `<td class="n">${fmt(r.paidAmt)}</td><td class="n">${fmt(r.dueAmt - r.paidAmt)}</td>`}</tr>`).join("")}
        <tr class="tot"><td colspan="2">合計</td><td class="n">${fmt(d.rentDue)}</td>${one ? `<td>已收 ${fmt(d.rentGot)}・未收 ${fmt(d.rentDue - d.rentGot)}</td>` : `<td class="n">${fmt(d.rentGot)}</td><td class="n">${fmt(d.rentDue - d.rentGot)}</td>`}</tr></table>` : `<p class="rp-none">這段期間沒有租金紀錄。</p>`}
      <h2>押金</h2>${d.deps.length ? `<table><tr><th>日期</th><th>房號</th><th>項目</th><th class="n">金額</th></tr>${d.deps.map(x => `<tr><td>${md(x.r.date)}</td><td>${E(x.r.room)}</td><td>${x.v > 0 ? "收取押金" : "退還押金"}</td><td class="n">${x.v < 0 ? "－" : ""}${fmt(Math.abs(x.v))}</td></tr>`).join("")}<tr class="tot"><td colspan="3">合計</td><td class="n">${d.depTot < 0 ? "－" : ""}${fmt(Math.abs(d.depTot))}</td></tr></table>` : `<p class="rp-none">這段期間沒有收取或退還押金。</p>`}
      <h2>電費</h2>${d.reads.length ? `<table><tr><th>抄表日</th><th>房號</th><th class="n">用電</th><th class="n">電費</th><th>狀態</th></tr>${d.reads.map(r => `<tr><td>${md(r.date)}</td><td>${E(r.room)}</td><td class="n">${fmt(r.kwh)} 度</td><td class="n">${r.settle === "owner" ? "—" : fmt(r.amount)}</td><td>${r.settle === "owner" ? `<span class="rp-c pre">房東自行結算</span>` : st(r.paid)}</td></tr>`).join("")}<tr class="tot"><td colspan="3">合計</td><td class="n">${fmt(d.elecAll)}</td><td>已收 ${fmt(d.elecGot)}</td></tr></table>` : `<p class="rp-none">這段期間沒有抄表紀錄。</p>`}
      <h2>修繕・代購（房東負擔）</h2>${d.repairs.length ? `<table><tr><th>日期</th><th>房號</th><th>事項</th><th class="n">金額</th></tr>${d.repairs.map(r => `<tr><td>${md(r.date)}</td><td>${E(r.room)}</td><td>${E(r.title)}</td><td class="n">${fmt(r.amount)}</td></tr>`).join("")}<tr class="tot"><td colspan="3">合計</td><td class="n">${fmt(d.repTot)}</td></tr></table>` : `<p class="rp-none">這段期間沒有房東負擔的修繕或代購。</p>`}
      ${d.events.length ? `<h2>租約異動與提醒</h2><table><tr><th>房號</th><th>事項</th><th>日期</th></tr>${d.events.map(x => `<tr><td>${E(x.room)}</td><td>${E(x.txt)}</td><td>${E(String(x.d || "").replace(/-/g, "/"))}</td></tr>`).join("")}</table>` : ""}
      <div class="rp-foot">${E(APPNAME())}・${title}</div></div>`;
  }
  function draw(){
    if (view.hidden) return;
    const ps = props(); if (!ps.includes(prop)) prop = ps[0] || "";
    const pobj = !isOwner && typeof properties !== "undefined" ? properties.find(x => x.name === prop) : null, mg = (pobj && pobj.mgmt) || {};
    view.innerHTML = `<div class="rp-bar">
        ${ps.length > 1 ? `<label class="field"><span>物件</span><select id="rpProp">${ps.map(x => `<option ${x === prop ? "selected" : ""}>${E(x)}</option>`).join("")}</select></label>` : ""}
        <div class="field"><span>期間</span><div class="rp-seg">${[["month", "月報"], ["year", "年報"], ["custom", "自訂"]].map(([k, v]) => `<button type="button" data-rpmode="${k}" class="${mode === k ? "on" : ""}">${v}</button>`).join("")}</div></div>
        ${mode === "month" ? `<label class="field"><span>月份</span><input type="month" id="rpYM" value="${E(ym)}"${isOwner ? ` max="${capYM()}"` : ""}></label>` : mode === "year" ? `<label class="field"><span>年份</span><select id="rpYr">${Array.from({ length: 6 }, (_, i) => String(+(isOwner ? capYM() : nowYM()).slice(0, 4) - i)).map(y => `<option ${y === yr ? "selected" : ""}>${y}</option>`).join("")}</select></label>`
          : `<label class="field"><span>從</span><input type="date" id="rpFrom" value="${E(cFrom)}"${isOwner ? ` max="${lastDay(capYM())}"` : ""}></label><label class="field"><span>到</span><input type="date" id="rpTo" value="${E(cTo)}"${isOwner ? ` max="${lastDay(capYM())}"` : ""}></label>`}
        <button type="button" class="primary rp-dl" id="rpPdf">下載 PDF</button></div>
      ${isOwner ? `<p class="hint rp-cap">每月報表於次月 1 日結算後開放查看，目前可查看到 ${E(zhYM(capYM()))}。</p>` : ""}
      ${!isOwner && pobj ? `<div class="rp-mg"><b>代管費設定（${E(shortProp(prop))}）</b><select id="rpMgT"><option value="">不收代管費</option>${Object.entries(MG).map(([k, v]) => `<option value="${k}" ${mg.type === k ? "selected" : ""}>${v}</option>`).join("")}</select>
        <input id="rpMgV" inputmode="decimal" value="${E(mg.value ?? "")}" placeholder="${mg.type === "pct" ? "例如 8" : "金額"}"><span>${mg.type === "pct" ? "%" : "元"}</span><button type="button" id="rpMgSave">儲存</button></div>` : ""}
      ${prop ? html(prop) : `<p class="hint">還沒有物件資料。</p>`}`;
  }
  view.addEventListener("change", e => {
    const t = e.target;
    if (t.id === "rpMgT"){ const u = t.parentElement.querySelector("span"); if (u) u.textContent = t.value === "pct" ? "%" : "元"; return; }
    if (t.id === "rpProp") prop = t.value; else if (t.id === "rpYM" && /^\d{4}-\d{2}$/.test(t.value)) ym = t.value > capYM() ? capYM() : t.value; else if (t.id === "rpYr") yr = t.value;
    else if (t.id === "rpFrom") cFrom = t.value; else if (t.id === "rpTo") cTo = t.value; else return;
    if (isOwner){ const L = lastDay(capYM()); if (cTo > L) cTo = L; if (cFrom > L) cFrom = L; }
    draw();
  });
  view.addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.rpmode){ mode = b.dataset.rpmode; draw(); return; }
    if (b.id === "rpMgSave"){
      const p = properties.find(x => x.name === prop); if (!p) return;
      const type = $("rpMgT").value, value = parseFloat($("rpMgV").value);
      await window.__fb.setDoc("properties/" + p.id, { mgmt: type && value > 0 ? { type, value } : null }, true).catch(() => {});
      p.mgmt = type && value > 0 ? { type, value } : null; toast("已儲存代管費設定"); draw(); return;
    }
    if (b.id === "rpPdf") return reportPDF(b);
  });
  async function reportPDF(btn){
    if (typeof downloads === "undefined" || !downloads){ toast("目前無法下載，請重新整理後再試"); return; }
    btn.disabled = true; const lb = btn.textContent; btn.textContent = "產生中…";
    const host = document.createElement("div"); host.id = "rphost";
    host.style.cssText = "position:absolute;left:0;top:0;width:794px;z-index:-1;opacity:0;pointer-events:none;background:#fff";
    host.innerHTML = html(prop); document.body.appendChild(host);
    try{
      await loadScript("https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js");
      await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const pg = host.querySelector(".rp-page"), r0 = pg.getBoundingClientRect();
      const cuts = [...pg.querySelectorAll("tr,h2,.rp-tiles,.rp-sub,.rp-none,.rp-hd")].map(x => { const r = x.getBoundingClientRect(); return { t: r.top - r0.top, b: r.bottom - r0.top, h2: x.tagName === "H2" }; });
      const canvas = await window.html2canvas(pg, { scale: 1.7, backgroundColor: "#ffffff", logging: false, scrollX: 0, scrollY: -window.scrollY, onclone: d => { const h = d.getElementById("rphost"); if (h) h.style.opacity = "1"; } });
      const { jsPDF } = window.jspdf, pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
      const W = 210, k = canvas.width / r0.width, pageH = r0.width * 297 / 210;
      let y = 0, first = true;
      while (y < r0.height - 2){
        let end = r0.height - y <= pageH * 1.1 ? r0.height : Math.min(y + pageH, r0.height);   // 最後只剩一點點就縮小放同一頁
        if (end < r0.height){ const ok = cuts.filter(c => c.b <= end && c.b > y + 80); if (ok.length){ let c = ok[ok.length - 1]; const nx = cuts.find(z => z.t >= c.b - 1); if (nx && nx.h2 && ok.length > 1) c = ok[ok.length - 2]; end = c.b + 2; } }
        const pc = document.createElement("canvas"); pc.width = canvas.width; pc.height = Math.round((end - y) * k);
        const cx = pc.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, pc.width, pc.height); cx.drawImage(canvas, 0, Math.round(y * k), canvas.width, pc.height, 0, 0, pc.width, pc.height);
        if (!first) pdf.addPage(); first = false;
        let w = W, h = (end - y) * W / r0.width; if (h > 297){ w = W * 297 / h; h = 297; }
        pdf.addImage(pc.toDataURL("image/jpeg", 0.8), "JPEG", (W - w) / 2, 0, w, h);
        y = end;
      }
      const name = `${shortProp(prop)}_${mode === "month" ? zhYM(ym) + "月報" : mode === "year" ? yr + "年報" : cFrom + "至" + cTo + "報表"}.pdf`;
      await downloads.save({ filename: name, data: pdf.output("blob") });
    }catch(err){ console.error(err); toast("產生 PDF 失敗，請再試一次"); }
    finally{ host.remove(); btn.disabled = false; btn.textContent = lb; }
  }
  const filt = ids ? [["unitId", "in", ids.slice(0, 30)]] : null;
  if (!isOwner || ids.length){ window.__fb.watch("rentPays", l => { rentPays = l; draw(); }, filt); window.__fb.watch("meterReads", l => { mReads = l; draw(); }, filt); }
  afterRender(draw);
}

/* ======================= 電表 ======================= */
function initMeter(){
  let reads = [], meterCfg = { rate: 5 }, propFilter = "", lastSaved = [];
  const unlockedRows = new Set();   // 已抄過、按了「修改」的紀錄
  const num = v => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : null; };
  const fmtN = n => n == null ? "—" : (Math.round(n * 10) / 10).toLocaleString("zh-TW");
  // 分頁按鈕與頁面
  const tab = document.createElement("button"); tab.type = "button"; tab.role = "tab"; tab.id = "vMeter"; tab.dataset.view = "meter"; tab.setAttribute("aria-selected", "false"); tab.textContent = "電表";
  document.querySelector("nav.views").appendChild(tab);
  const view = document.createElement("div"); view.className = "view"; view.id = "viewMeter"; view.hidden = true;
  $("viewContracts").after(view);
  const origSetView = window.setView;
  window.setView = function(v){ origSetView(v); view.hidden = v !== "meter"; tab.setAttribute("aria-selected", v === "meter"); if (v === "meter") draw(); };
  tab.onclick = () => window.setView("meter");

  // 每間房的電表設定：依最新合約（分錶／110V・220V 分開／台電自繳）與費率
  const latestContract = u => contracts.filter(c => c.unitId === u.id && c.status === "signed").sort((a, b) => String(b.signDate || "").localeCompare(String(a.signDate || "")))[0];
  function setup(u){
    const c = latestContract(u), m = u.meter || {};
    // 電表型式：抄表頁直接選的（modeSel）優先，其次依合約／房號設定
    const mode = (c && c.elecMode === "self") || m.mode === "self" ? "self"
      : (m.modeSel === "split" || m.modeSel === "single") ? m.modeSel
      : ((c && c.meterMode === "split") || m.mode === "split" ? "split" : "single");
    // 計費方式：有簽約就照合約；系統裡沒有合約的房間，用房號上自己選的方式
    const avg = c ? c.elecMode === "avg" : m.price === "avg";
    const rate = avg ? "" : (num(c && c.elecRate) ?? num(meterCfg.rate) ?? 5);
    return { mode, rate, avg, fromContract: !!c, c };
  }
  const unitReads = u => reads.filter(r => r.unitId === u.id).sort((a, b) => String(b.date + b.createdAt).localeCompare(String(a.date + a.createdAt)));
  const curDate = () => view.dataset.date || today();
  // 抄過表的日期清單（依上方物件篩選），方便日後查詢
  const pastDates = () => { const ok = new Set(units.filter(u => !propFilter || u.property === propFilter).map(u => u.id)), m = {};
    reads.forEach(r => { if (r.date && ok.has(r.unitId)) m[r.date] = (m[r.date] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[0].localeCompare(a[0])); };
  // 選定抄表日期那天已存的紀錄（補登或回頭看某天時，直接帶入當天的度數）
  const readOn = (u, d) => unitReads(u).find(r => r.date === d);
  function prevOf(u, mode){
    const d = curDate(), last = unitReads(u).find(r => String(r.date) < d);   // 「上次」＝選定日期之前最近一次
    if (last) return { from: "上次抄表 " + last.date, v: last.cur || {} };
    const m = u.meter || {}, c = latestContract(u) || {};
    const v = mode === "split" ? { r110: num(m.start110 ?? c.elec110), r220: num(m.start220 ?? c.elec220) } : { r: num(m.start ?? c.elecStart) };
    const has = Object.values(v).some(x => x != null);
    return { from: has ? "起租度數" + (m.date ? " " + m.date : "") : "", v };
  }
  function calc(mode, prev, cur, rate){
    const keys = mode === "split" ? ["r110", "r220"] : ["r"];
    if (keys.some(k => cur[k] == null)) return null;
    if (keys.some(k => prev[k] == null)) return { err: "請填上次度數" };
    const parts = keys.map(k => cur[k] - prev[k]);
    if (parts.some(x => x < 0)) return { err: "本次度數比上次小，請確認" };
    const kwh = Math.round(parts.reduce((a, b) => a + b, 0) * 10) / 10;
    return { kwh, parts, amount: Math.floor(kwh * rate + 1e-9) };
  }
  const props = () => allProps().filter(p => units.some(u => u.property === p));
  const sortUnits = us => us.sort((a, b) => String(a.room).localeCompare(String(b.room), "zh-Hant", { numeric: true }));

  // 每個物件的台電帳單（依平均電價計費的房間共用）
  const billOf = p => ((meterCfg.bills || {})[p]) || {};
  function billBox(p){
    const b = billOf(p);
    return `<div class="mt-bill" data-billp="${E(p)}">
      <b>台電帳單（依平均電價計費的房間）</b>
      <div class="mt-bill-in">
        <label><small>帳單月份</small><input type="month" data-billm value="${E(b.month || "")}"></label>
        <label><small>計費期間至</small><input type="date" data-billto value="${E(b.to || "")}"></label>
        <label><small>本期平均每度電價</small><span class="mt-rate"><input data-billr inputmode="decimal" placeholder="總電費÷總度數" value="${E(b.rate ?? "")}"> 元</span></label>
      </div>
      ${b.month ? `<small class="mt-bill-last">上次填的是 ${E(ymZhM(b.month))} 帳單${b.rate ? `，每度 ${E(b.rate)} 元` : ""}；換新帳單時請更新</small>` : ""}
    </div>`;
  }
  const ymZhM = ym => { const [y, m] = String(ym).split("-").map(Number); return y ? `${y}年${m}月` : ""; };
  const billVals = p => { const box = view.querySelector(`.mt-bill[data-billp="${CSS.escape(p)}"]`); if (!box) return {};
    return { month: box.querySelector("[data-billm]").value, to: box.querySelector("[data-billto]").value, rate: num(box.querySelector("[data-billr]").value) }; };

  function draw(){
    // 重畫前先記住已輸入的度數，畫完再填回去（資料更新時不會把正在輸入的數字清掉）
    const keepBill = view.dataset.reset ? [] : [...view.querySelectorAll(".mt-bill input")].map(i => [i.closest(".mt-bill").dataset.billp, [...i.attributes].find(a => a.name.startsWith("data-bill")).name, i.value]);
    const keep = view.dataset.reset ? [] : [...view.querySelectorAll(".mt-row[data-uid] input")].filter(i => (!i.hasAttribute("data-prev") || i.dataset.touched) && (!i.closest(".mt-row").dataset.rid || i.closest(".mt-row").dataset.editing)).map(i => [i.closest(".mt-row").dataset.uid, i.getAttribute("data-cur") ? "c" + i.dataset.cur : i.getAttribute("data-prev") ? "p" + i.dataset.prev : "rate", i.value, i === document.activeElement]);
    const ps = props(); if (propFilter && !ps.includes(propFilter)) propFilter = "";
    const shown = propFilter ? [propFilter] : ps;
    const unpaid = reads.filter(r => !r.paid && r.amount > 0 && r.settle !== "owner");
    view.innerHTML = `
      <div class="mt-top">
        <label class="field"><span>抄表日期</span><input type="date" id="mtDate" value="${E(view.dataset.date || today())}"></label>
        ${pastDates().length ? `<label class="field"><span>查之前抄表的日期</span><select id="mtPast"><option value="">選擇日期…</option>${pastDates().map(([d, n]) => `<option value="${E(d)}" ${d === (view.dataset.date || "") ? "selected" : ""}>${E(zhDate(d))}（${n} 間）</option>`).join("")}</select></label>` : ""}
        <label class="field"><span>物件</span><select id="mtProp"><option value="">全部物件</option>${ps.map(p => `<option ${p === propFilter ? "selected" : ""}>${E(p)}</option>`).join("")}</select></label>
        <label class="field"><span>預設每度（合約沒寫時使用）</span><span class="mt-rate"><input id="mtDefRate" type="number" step="0.1" min="0" inputmode="decimal" value="${E(num(meterCfg.rate) ?? 5)}"> 元</span></label>
      </div>
      <p class="hint">輸入這次抄到的度數，系統會用上次度數自動算出用電度數和電費。每間房依合約的計費方式：「每度固定」用合約上的價格；「台電平均電價」請在該物件上方填台電帳單月份與本期平均電價。第一次抄表時，上次度數會帶入起租度數，也可以自己修改。</p>
      ${unpaid.length ? `<div class="mt-unpaid">尚未收款：${unpaid.length} 筆，共 ${money(unpaid.reduce((a, r) => a + r.amount, 0))}　<button type="button" id="mtShowUnpaid">查看</button><button type="button" id="mtCopyUnpaid">複製未繳名單</button><button type="button" id="mtPushUnpaid">推播提醒未繳</button></div>` : ""}
      ${shown.map(p => { const us = sortUnits(units.filter(u => u.property === p)), hasAvg = us.some(u => { const s0 = setup(u); return s0.avg && s0.mode !== "self"; });
        const canRead = us.some(u => setup(u).mode !== "self");
        return `<section class="mt-prop" data-sec="${E(p)}"><h3>${E(p)}</h3>${hasAvg ? billBox(p) : ""}${us.map(rowHTML).join("")}
          ${canRead ? `<p class="err" data-perr hidden></p><div class="mt-bar"><span data-psum></span><button type="button" class="primary" data-psave="${E(p)}">儲存「${E(shortProp(p))}」的抄表</button></div>` : ""}</section>`; }).join("")}
      <section class="mt-hist" id="mtHist">${histHTML()}</section>`;
    enhanceDates(view); delete view.dataset.reset;
    keepBill.forEach(([p, k, v]) => { const i = view.querySelector(`.mt-bill[data-billp="${CSS.escape(p)}"] [${k}]`); if (i && v !== "") i.value = v; });
    keep.forEach(([uid, k, v, focused]) => {
      const row = view.querySelector(`.mt-row[data-uid="${CSS.escape(uid)}"]`); if (!row) return;
      const i = k === "rate" ? row.querySelector("[data-rate]") : row.querySelector(k[0] === "c" ? `[data-cur="${k.slice(1)}"]` : `[data-prev="${k.slice(1)}"]`);
      if (i && (k[0] === "c" || v !== "")) { if (k[0] !== "c" || v) i.value = v; if (focused) i.focus(); }
    });
    view.querySelectorAll(".mt-row[data-uid]").forEach(updRow); updSum();
    if (doneShown) showDone(true);   // 資料更新重畫時，剛儲存的電費通知不要消失
  }
  function rowHTML(u){
    const { mode, rate, avg, fromContract } = setup(u);
    const tenant = (u.tenant ? `${E(u.tenant)}${E(u.honor || "")}` : "") + (window.__rented && !window.__rented(u) ? ` <span class="mt-vac">空房</span>` : (!u.tenant ? `<span class="mt-vac">出租中</span>` : ""));
    if (mode === "self") return `<div class="mt-row mt-self"><div class="mt-h"><b>${E(u.room)}</b>${tenant}</div><small>台電獨立電表，房客自行繳費，不需抄表</small></div>`;
    const ex = readOn(u, curDate()), unlocked = ex && unlockedRows.has(ex.id);
    const pv = ex ? { from: "這天已抄表", v: ex.prev || {} } : prevOf(u, mode);
    const keys = ((ex ? ex.mode : mode) === "split") ? [["r110", "110V"], ["r220", "220V"]] : [["r", ""]];
    const lock = ex && !unlocked ? " disabled" : "";
    const how = fromContract ? `<span class="mt-how">依合約：${avg ? "台電平均電價" : `每度 ${E(rate)} 元`}</span>`
      : `<label class="mt-how">系統沒有這間的合約，計費方式：<select data-price="${E(u.id)}"><option value="fixed" ${avg ? "" : "selected"}>每度固定</option><option value="avg" ${avg ? "selected" : ""}>台電平均電價</option></select></label>`;
    const own = ex ? ex.settle === "owner" : (u.meter || {}).settle === "owner";
    return `<div class="mt-row${ex ? " mt-has" : ""}${own ? " mt-own" : ""}"${own ? ' data-own="1"' : ""} data-uid="${E(u.id)}" data-mode="${ex ? ex.mode : mode}" data-prop="${E(u.property)}"${(ex ? ex.rateType === "avg" : avg) ? ' data-avg="1"' : ""}${ex ? ` data-rid="${E(ex.id)}"` : ""}${unlocked ? ' data-editing="1"' : ""}>
      <div class="mt-h"><b>${E(u.room)}</b>${tenant}<label class="mt-mode">電表：<select data-mmode="${E(u.id)}" aria-label="${E(u.room)} 電表型式"><option value="single" ${mode === "split" ? "" : "selected"}>單一電表</option><option value="split" ${mode === "split" ? "selected" : ""}>110V／220V 分開</option></select></label></div>
      ${keys.map(([k, lb]) => `<div class="mt-in">
        ${lb ? `<span class="mt-lb">${lb}</span>` : ""}
        <label><small>上次</small><input data-prev="${k}" inputmode="decimal" value="${pv.v[k] ?? ""}" placeholder="上次度數"${lock}></label>
        <span class="mt-arrow">→</span>
        <label><small>本次</small><input data-cur="${k}" inputmode="decimal" value="${ex ? E((ex.cur || {})[k] ?? "") : ""}" placeholder="輸入本次度數"${lock}></label>
      </div>`).join("")}
      ${how}
      <label class="mt-ownck"><input type="checkbox" data-settle="${E(u.id)}" ${own ? "checked" : ""}${lock}> 房東自行與房客結算（只記錄度數，不計電費）</label>
      ${ex ? `<div class="mt-exist">${unlocked ? "修改中：改完按下方儲存" : `✓ ${E(zhDate(ex.date))} 已抄表，度數已帶入`}${unlocked ? "" : `<button type="button" data-unlock="${E(ex.id)}">修改</button>`}</div>` : ""}
      <div class="mt-res"><small>${E(ex ? "" : (pv.from || "沒有上次紀錄，請填上次度數"))}</small>${(ex ? ex.rateType === "avg" : avg) ? `<span class="mt-rt">依上方台電帳單均價</span>` : `<span class="mt-rt">每度 <input data-rate inputmode="decimal" value="${E(ex ? ex.rate : rate)}"${lock}> 元</span>`}<b class="mt-amt"></b></div>
    </div>`;
  }
  function rowVals(row){
    const g = sel => { const o = {}; row.querySelectorAll(`[${sel}]`).forEach(i => o[i.getAttribute(sel)] = num(i.value)); return o; };
    const avg = row.dataset.avg === "1", bill = avg ? billVals(row.dataset.prop) : null;
    return { own: row.dataset.own === "1", mode: row.dataset.mode, prev: g("data-prev"), cur: g("data-cur"), avg, bill, rate: avg ? (bill.rate ?? 0) : (num(row.querySelector("[data-rate]").value) ?? 0) };
  }
  function updRow(row){
    const v = rowVals(row), r = calc(v.mode, v.prev, v.cur, v.rate), el = row.querySelector(".mt-amt");
    el.className = "mt-amt" + (r && r.err ? " bad" : "");
    el.textContent = !r ? "" : r.err ? r.err : v.own ? `${fmtN(r.kwh)} 度（房東自行結算）` : (v.avg && !(v.rate > 0)) ? `${fmtN(r.kwh)} 度，請在上方填本期平均電價` : `${fmtN(r.kwh)} 度 × ${v.rate} = ${money(r.amount)}`;
  }
  function updSum(){
    view.querySelectorAll(".mt-prop[data-sec]").forEach(sec => {
      let n = 0, tot = 0;
      sec.querySelectorAll(".mt-row[data-uid]").forEach(row => { if (row.dataset.rid && !row.dataset.editing) return; const v = rowVals(row), r = calc(v.mode, v.prev, v.cur, v.rate); if (r && !r.err){ n++; if (!v.own) tot += r.amount; } });
      const el = sec.querySelector("[data-psum]"); if (el) el.textContent = n ? `本次 ${n} 間，電費合計 ${money(tot)}` : "";
    });
  }
  view.addEventListener("input", e => {
    if (e.target.hasAttribute && e.target.hasAttribute("data-prev")) e.target.dataset.touched = "1";   // 自己改過的上次度數，重畫時才保留
    const bill = e.target.closest(".mt-bill");
    if (bill) view.querySelectorAll(`.mt-row[data-avg="1"][data-prop="${CSS.escape(bill.dataset.billp)}"]`).forEach(updRow);
    const row = e.target.closest(".mt-row[data-uid]"); if (row) updRow(row); updSum(); });
  view.addEventListener("change", async e => {
    if (e.target.id === "mtProp"){ propFilter = e.target.value; view.dataset.date = $("mtDate").value; draw(); }
    else if (e.target.id === "mtPast"){ if (!e.target.value) return; view.dataset.date = e.target.value; view.dataset.reset = "1"; unlockedRows.clear(); doneShown = false; lastSaved = []; sumDate = e.target.value; draw(); }
    else if (e.target.id === "mtDate"){ view.dataset.date = e.target.value; view.dataset.reset = "1"; unlockedRows.clear(); doneShown = false; lastSaved = []; draw(); }
    else if (e.target.id === "mtDefRate"){ const r = num(e.target.value); if (r != null){ await window.__fb.setDoc("settings/meter", { rate: r }, true); toast("已更新預設電費"); } }
    else if (e.target.dataset.settle){ const row = e.target.closest(".mt-row"), on = e.target.checked;
      if (on) row.dataset.own = "1"; else delete row.dataset.own; row.classList.toggle("mt-own", on); updRow(row); updSum();
      if (!row.dataset.rid) await window.__fb.setDoc("units/" + e.target.dataset.settle, { meter: { settle: on ? "owner" : "" } }, true); }
    else if (e.target.dataset.mmode){ await window.__fb.setDoc("units/" + e.target.dataset.mmode, { meter: { modeSel: e.target.value } }, true); toast(e.target.value === "split" ? "已改為 110V／220V 分開抄" : "已改為單一電表"); }
    else if (e.target.dataset.sumprop !== undefined){ sumProp = e.target.value; const box = e.target.closest(".mt-sum"); box.outerHTML = sumBox(); }
    else if (e.target.dataset.sumdate !== undefined){ sumDate = e.target.value; const box = e.target.closest(".mt-sum"); box.querySelector("pre").textContent = sumText(sumDate); }
    else if (e.target.dataset.price){ await window.__fb.setDoc("units/" + e.target.dataset.price, { meter: { price: e.target.value } }, true); toast("已更新這間的計費方式"); }
    else if (e.target.dataset.paid){ await window.__fb.setDoc("meterReads/" + e.target.dataset.paid, { paid: e.target.checked, paidDate: e.target.checked ? today() : "" }, true); }
  });
  view.addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.psave) return save(b, b.dataset.psave);
    if (b.dataset.unlock){ unlockedRows.add(b.dataset.unlock); const row = b.closest(".mt-row");
      row.dataset.editing = "1"; row.querySelectorAll("input:disabled").forEach(i => i.disabled = false);
      b.parentElement.textContent = "修改中：改完按下方儲存"; row.querySelector("[data-cur]")?.focus(); return; }
    if (b.id === "mtShowUnpaid"){ $("mtHist").scrollIntoView({ behavior: "smooth" }); return; }
    if (b.id === "mtPushUnpaid" || b.dataset.mpush){
      const l = b.dataset.mpush ? reads.filter(r => r.id === b.dataset.mpush)
        : reads.filter(r => !r.paid && r.amount > 0 && r.settle !== "owner" && !(r.payProof || []).length && (!propFilter || r.property === propFilter));
      if (!l.length){ toast("沒有需要提醒的電費（已回報繳費的不會再提醒）"); return; }
      if (b.id === "mtPushUnpaid" && b.dataset.armed !== "1"){ b.dataset.armed = "1"; b.textContent = `確定推播 ${l.length} 筆？`; return; }
      const t0 = b.textContent; b.disabled = true; b.textContent = "推播中…";
      const items = l.map(r => { const mo = Number(String(r.date).slice(5, 7));
        return { unitId: r.unitId, tag: "bill-" + r.id, title: `${mo}月電費繳費提醒・${r.room}`,
          body: `抄表日 ${zhDate(r.date)}，用電 ${fmtN(r.kwh)} 度，電費 ${money(r.amount)}。繳費後請到系統按「回報已繳費」並上傳截圖，謝謝！` }; });
      pushToUnits(items).then(res => {
        toastLong(pushResultMsg(res, Object.fromEntries(l.map(r => [r.unitId, r.room + (r.tenant ? " " + r.tenant : "")]))));
        b.disabled = false; delete b.dataset.armed; b.textContent = b.dataset.mpush ? "推播" : "推播提醒未繳"; });
      return; }
    if (b.id === "mtCopyUnpaid"){
      const l = reads.filter(r => !r.paid && r.amount > 0 && r.settle !== "owner" && (!propFilter || r.property === propFilter))
        .sort((a, c) => String(a.property).localeCompare(String(c.property)) || String(a.room).localeCompare(String(c.room), "zh-Hant", { numeric: true }) || String(a.date).localeCompare(String(c.date)));
      const txt = "【電費未繳名單】\n" + l.map(r => `${shortProp(r.property)} ${r.room}${r.tenant ? " " + r.tenant : ""}：${Number(String(r.date).slice(5, 7))}月 ${money(r.amount).replace("$", "")} 元（${Number(String(r.date).slice(5, 7))}/${Number(String(r.date).slice(8, 10))} 抄表）`).join("\n");
      copyText(txt, b); return; }
    if (b.dataset.sumpaid !== undefined){   // 這天（依總表的物件）全部標成已收
      const sel = view.querySelector("[data-sumdate]"), d = sel ? sel.value : sumDate, sp = sumP();
      const ok = new Set(units.filter(u => !sp || u.property === sp).map(u => u.id));
      const l = reads.filter(r => r.date === d && ok.has(r.unitId) && !r.paid && r.amount > 0 && r.settle !== "owner");
      if (!l.length){ toast("這天沒有未收款的電費"); return; }
      if (b.dataset.armed !== "1"){ b.dataset.armed = "1"; b.textContent = `確定把 ${l.length} 間標成已收？`; b.classList.add("solid"); return; }
      b.disabled = true;
      for (const r of l) await window.__fb.setDoc("meterReads/" + r.id, { paid: true, paidDate: today() }, true).catch(() => {});
      toast(`已把 ${l.length} 間標成已收款`); return; }
    if (b.dataset.copy === "sum"){ const sel = view.querySelector("[data-sumdate]"); copyText(sumText(sel ? sel.value : sumDate), b); return; }
    if (b.dataset.copy){ copyText(b.dataset.copy === "all" ? lastSaved.map(msg).join("\n\n") : msg(reads.find(r => r.id === b.dataset.copy) || lastSaved.find(r => r.id === b.dataset.copy)), b); return; }
    if (b.dataset.medit){   // 修改已儲存的抄表（日期、度數、電價打錯時）
      const r = reads.find(x => x.id === b.dataset.medit); if (!r) return;
      const row = b.closest(".mt-hrow"), keys = r.mode === "split" ? [["r110", "110V"], ["r220", "220V"]] : [["r", ""]];
      const ed = document.createElement("div"); ed.className = "mt-hedit"; ed.dataset.rid = r.id; ed.dataset.mode = r.mode;
      ed.innerHTML = `<b>修改 ${E(shortProp(r.property))} ${E(r.room)} 的抄表</b>
        <label><small>抄表日期</small><input type="date" data-e="date" value="${E(r.date || "")}"></label>
        ${keys.map(([k, lb]) => `<span class="mt-hek">${lb ? `<span class="mt-lb">${lb}</span>` : ""}<label><small>上次</small><input inputmode="decimal" data-ep="${k}" value="${E((r.prev || {})[k] ?? "")}"></label><span class="mt-arrow">→</span><label><small>本次</small><input inputmode="decimal" data-ec="${k}" value="${E((r.cur || {})[k] ?? "")}"></label></span>`).join("")}
        <label><small>${r.rateType === "avg" ? "台電平均每度" : "每度"}（元）</small><input inputmode="decimal" data-e="rate" value="${E(r.rate ?? "")}"></label>
        <span class="mt-heres"></span>
        <span class="mt-ha"><button type="button" class="primary" data-meditok>儲存修改</button><button type="button" data-meditcancel>取消</button></span>`;
      row.replaceWith(ed);
      const vals = () => { const g = a => { const o = {}; ed.querySelectorAll(`[${a}]`).forEach(i => o[i.getAttribute(a)] = num(i.value)); return o; };
        return { date: ed.querySelector('[data-e="date"]').value, prev: g("data-ep"), cur: g("data-ec"), rate: num(ed.querySelector('[data-e="rate"]').value) ?? 0 }; };
      const upd = () => { const v = vals(), c = calc(r.mode, v.prev, v.cur, v.rate), el = ed.querySelector(".mt-heres");
        el.className = "mt-heres" + (c && c.err ? " bad" : ""); el.textContent = !c ? "請填上次與本次度數" : c.err ? c.err : r.settle === "owner" ? `${fmtN(c.kwh)} 度（房東自行結算）` : `${fmtN(c.kwh)} 度 × ${v.rate} = ${money(c.amount)}`; };
      ed.addEventListener("input", upd); upd(); return;
    }
    if (b.dataset.meditcancel !== undefined){ draw(); return; }
    if (b.dataset.meditok !== undefined){
      const ed = b.closest(".mt-hedit"), r = reads.find(x => x.id === ed.dataset.rid); if (!r) return;
      const g = a => { const o = {}; ed.querySelectorAll(`[${a}]`).forEach(i => o[i.getAttribute(a)] = num(i.value)); return o; };
      const date = ed.querySelector('[data-e="date"]').value, prev = g("data-ep"), cur = g("data-ec"), rate = num(ed.querySelector('[data-e="rate"]').value) ?? 0;
      const c = calc(r.mode, prev, cur, rate);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)){ toast("請選擇抄表日期"); return; }
      if (!c || c.err){ toast(c && c.err ? c.err : "請填上次與本次度數"); return; }
      b.disabled = true;
      try{ await window.__fb.setDoc("meterReads/" + r.id, { date, prev, cur, rate, kwh: c.kwh, amount: r.settle === "owner" ? 0 : c.amount, updatedAt: new Date().toISOString() }, true); toast("已修改這筆抄表"); const i = reads.findIndex(x => x.id === r.id); if (i >= 0) reads[i] = { ...reads[i], date, prev, cur, rate, kwh: c.kwh, amount: r.settle === "owner" ? 0 : c.amount }; draw(); }
      catch(_){ toast("修改失敗，請再試一次"); b.disabled = false; }
      return;
    }
    if (b.dataset.mdel){
      if (b.dataset.armed !== "1"){ b.dataset.armed = "1"; b.textContent = "確定刪除"; b.classList.add("solid"); return; }
      await window.__fb.deleteDoc("meterReads/" + b.dataset.mdel); toast("已刪除這筆抄表");
    }
  });
  async function save(btn, prop){
    const sec = btn.closest(".mt-prop"), pe = sec.querySelector("[data-perr]");
    const err = m => { pe.textContent = m; pe.hidden = !m; };
    const date = $("mtDate").value || today(), list = [];
    let bad = 0, noAvg = 0, noMonth = 0; const bills = {}, warn = [];
    sec.querySelectorAll(".mt-row[data-uid]").forEach(row => {
      if (row.dataset.rid && !row.dataset.editing) return;   // 這天已抄、沒按修改的不重複存
      const v = rowVals(row), r = calc(v.mode, v.prev, v.cur, v.rate); if (!r) return;
      if (r.err){ bad++; return; }
      if (!v.own && v.avg && !(v.rate > 0)){ noAvg++; return; }
      if (!v.own && v.avg && !v.bill.month){ noMonth++; return; }
      if (v.avg) bills[row.dataset.prop] = { month: v.bill.month, to: v.bill.to || "", rate: v.rate };
      const u = units.find(x => x.id === row.dataset.uid);
      list.push({ _rid: row.dataset.rid || "", unitId: u.id, property: u.property, room: u.room, tenant: u.tenant ? u.tenant + (u.honor || "") : "", date, mode: v.mode,
        prev: v.prev, cur: v.cur, kwh: r.kwh, rate: v.rate, rateType: v.avg ? "avg" : "fixed", ...(v.avg ? { billMonth: v.bill.month, billTo: v.bill.to || "" } : {}), amount: v.own ? 0 : r.amount, settle: v.own ? "owner" : "", paid: false, shareTenant: !!u.tenant, createdAt: new Date().toISOString() });
      if (!v.own){ const pk = (unitReads(u).find(x => String(x.date) < date && x.settle !== "owner") || {}).kwh;   // 用電異常提醒
        if (r.kwh === 0) warn.push(`${u.room}：0 度`); else if (pk > 0 && r.kwh > pk * 2) warn.push(`${u.room}：${fmtN(r.kwh)} 度（上次 ${fmtN(pk)} 度）`); }
    });
    if (noAvg) return err(`有 ${noAvg} 間是依台電平均電價計算，請先在上方填本期平均每度電價。`);
    if (noMonth) return err(`有 ${noMonth} 間是依台電平均電價計算，請在上方填台電帳單月份。`);
    if (bad) return err(`有 ${bad} 間的度數有問題（紅字），請修正後再儲存。`);
    if (!list.length) return err("這個物件還沒有輸入任何一間的本次度數。");
    const wkey = warn.join("|");
    if (warn.length && btn.dataset.warned !== wkey){ btn.dataset.warned = wkey; btn.textContent = "確認無誤，仍要儲存";
      return err(`請確認度數：${warn.join("、")}。0 度或比上次多兩倍以上，可能抄錯；若是房東自行結算，請勾選該房的「房東自行與房客結算」。確認沒問題再按一次儲存。`); }
    delete btn.dataset.warned;
    err(""); btn.disabled = true; btn.textContent = "儲存中…";
    try{
      lastSaved = [];
      for (const x of list){ const { _rid, ...d } = x;
        if (_rid){ const old = reads.find(r => r.id === _rid) || {};
          const upd = { prev: d.prev, cur: d.cur, kwh: d.kwh, rate: d.rate, amount: d.amount, settle: d.settle, updatedAt: new Date().toISOString() };
          await window.__fb.setDoc("meterReads/" + _rid, upd, true); lastSaved.push({ ...old, ...upd, id: _rid }); unlockedRows.delete(_rid); }
        else { const id = await window.__fb.addDoc("meterReads", d); lastSaved.push({ id, ...d }); } }
      if (Object.keys(bills).length) window.__fb.setDoc("settings/meter", { bills }, true).catch(() => {});
      toast(`已儲存 ${list.length} 間的抄表`);
      { const ids = lastSaved.filter(x => x.shareTenant && x.settle !== "owner" && x.amount > 0 && !x.paid).map(x => x.id); if (ids.length) pushTenants("bill", { ids }); }
      lastProp = prop; sec.querySelectorAll(".mt-row[data-uid] [data-cur], .mt-row[data-uid] [data-prev]").forEach(i => i.value = "");
      view.dataset.date = date; sumDate = date; draw(); showDone();
    }catch(_){ err("儲存失敗，請再試一次。"); btn.disabled = false; btn.textContent = `儲存「${shortProp(prop)}」的抄表`; }
  }
  const msg = r => {
    if (!r) return "";
    const line = r.mode === "split"
      ? `110V：${fmtN(r.prev.r110)} → ${fmtN(r.cur.r110)}（${fmtN(r.cur.r110 - r.prev.r110)} 度）
220V：${fmtN(r.prev.r220)} → ${fmtN(r.cur.r220)}（${fmtN(r.cur.r220 - r.prev.r220)} 度）`
      : `上次 ${fmtN(r.prev.r)} 度 → 本次 ${fmtN(r.cur.r)} 度`;
    const mo = Number(String(r.date || "").split("-")[1]) || "";
    return `【${mo ? mo + "月" : ""}繳納電費通知】${shortProp(r.property)} ${r.room}${r.tenant ? " " + r.tenant : ""}
抄表日期：${zhDate(r.date)}
${line}
${r.rateType === "avg" && r.billMonth ? `電價：依台電 ${ymZhM(r.billMonth)} 帳單${r.billTo ? `（計費至 ${zhDate(r.billTo)}）` : ""}平均每度 ${r.rate} 元
` : ""}${r.settle === "owner" ? `用電 ${fmtN(r.kwh)} 度（房東自行結算）` : `用電 ${fmtN(r.kwh)} 度 × ${r.rateType === "avg" ? "台電平均每度" : "每度"} ${r.rate} 元 = ${money(r.amount).replace("$", "")} 元`}`;
  };
  async function copyText(t, b){
    let ok = false; try{ await navigator.clipboard.writeText(t); ok = true; }catch(_){}
    if (!ok){ const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); try{ ok = document.execCommand("copy"); }catch(_){} ta.remove(); }
    if (b){ const l = b.textContent; b.textContent = ok ? "已複製" : "複製失敗"; setTimeout(() => b.textContent = l, 1500); }
  }
  let doneShown = false, lastProp = "";
  function showDone(quiet){
    if (!lastSaved.length) return; doneShown = true;
    const box = document.createElement("section"); box.className = "mt-done";
    box.innerHTML = `<h3>這次電費（${lastSaved.length} 間）</h3>
      ${lastSaved.map(r => `<div class="mt-msg"><pre>${E(msg(r))}</pre><button type="button" data-copy="${E(r.id)}">複製</button></div>`).join("")}
      <button type="button" class="primary" data-copy="all">全部複製（貼到 LINE）</button>`;
    const sec = [...view.querySelectorAll(".mt-prop[data-sec]")].find(x => x.dataset.sec === lastProp);
    (sec ? sec.querySelector(".mt-bar") || sec : view.querySelector(".mt-prop") || view).after(box); if (!quiet) box.scrollIntoView({ behavior: "smooth" });
  }
  // 電費總表：選一個抄表日期，把那天所有房間的電費整理成一段可以複製的文字
  let sumDate = "", sumProp = null;   // sumProp：總表自己選的物件（null＝跟著上方物件篩選）
  const sumP = () => sumProp ?? propFilter;
  function sumText(date){
    const sp = sumP(), shownUnits = new Set(units.filter(u => !sp || u.property === sp).map(u => u.id));
    const l = reads.filter(r => r.date === date && shownUnits.has(r.unitId));
    if (!l.length) return "";
    const mo = Number(String(date).split("-")[1]) || "";
    const byP = {}; l.forEach(r => (byP[r.property] ||= []).push(r));
    let out = `【${mo ? mo + "月" : ""}電費總表】\n抄表日期：${zhDate(date)}`, tot = 0, kwh = 0;
    Object.keys(byP).sort().forEach(p => {
      const rs = sortUnits(byP[p].map(r => ({ ...r }))), sub = rs.reduce((a, r) => a + (r.amount || 0), 0);
      out += `\n\n＝ ${shortProp(p)} ＝`;
      rs.forEach(r => {
        const pc = r.mode === "split"
          ? `110V 上次 ${fmtN((r.prev || {}).r110)} 度 → 本次 ${fmtN((r.cur || {}).r110)} 度\n220V 上次 ${fmtN((r.prev || {}).r220)} 度 → 本次 ${fmtN((r.cur || {}).r220)} 度`
          : `上次 ${fmtN((r.prev || {}).r)} 度 → 本次 ${fmtN((r.cur || {}).r)} 度`;
        out += `\n\n${r.room}${r.tenant ? " " + r.tenant : ""}${r.paid ? "（已收）" : ""}\n${pc}\n${r.settle === "owner" ? `用電 ${fmtN(r.kwh)} 度（房東自行結算）` : `用電 ${fmtN(r.kwh)} 度 × 每度 ${r.rate} 元 = ${money(r.amount).replace("$", "")} 元`}`;
        kwh += r.kwh || 0; });
      tot += sub;
    });
    return out;
  }
  function sumBox(){
    const rp = [...new Set(reads.map(r => r.property))].filter(p => units.some(u => u.property === p)).sort();
    if (sumP() && !rp.includes(sumP())) sumProp = "";
    const sp = sumP(), shownUnits = new Set(units.filter(u => !sp || u.property === sp).map(u => u.id));
    const dates = [...new Set(reads.filter(r => shownUnits.has(r.unitId)).map(r => r.date))].filter(Boolean).sort().reverse();
    if (!rp.length) return "";
    const sd = dates.includes(sumDate) ? sumDate : (dates[0] || "");   // 想看的日期還沒有資料時先顯示最近一次，但不覆蓋選擇
    return `<div class="mt-sum"><div class="mt-sum-h"><b>電費總表</b><label>物件 <select data-sumprop><option value="">全部物件</option>${rp.map(p => `<option value="${E(p)}" ${p === sp ? "selected" : ""}>${E(shortProp(p))}</option>`).join("")}</select></label><label>抄表日期 <select data-sumdate>${dates.map(d => `<option value="${E(d)}" ${d === sd ? "selected" : ""}>${E(zhDate(d))}</option>`).join("")}</select></label><button type="button" data-sumpaid>這天全部標成已收</button><button type="button" class="primary" data-copy="sum">複製總表</button></div><pre>${E(sumText(sd) || "這個物件還沒有抄表紀錄。")}</pre></div>`;
  }
  function histHTML(){
    const shownUnits = new Set(units.filter(u => !propFilter || u.property === propFilter).map(u => u.id));
    const l = reads.filter(r => shownUnits.has(r.unitId)).sort((a, b) => String(b.date + b.createdAt).localeCompare(String(a.date + a.createdAt))).slice(0, 60);
    if (!l.length) return `<h3>抄表紀錄</h3><p class="hint">還沒有抄表紀錄。</p>`;
    return `<h3>抄表紀錄</h3>` + sumBox() + l.map(r => `<div class="mt-hrow${r.paid ? " paid" : ""}">
      <span class="mt-hd">${E(zhDate(r.date))}</span><b>${E(shortProp(r.property))} ${E(r.room)}</b><span>${E(r.tenant || "")}</span>
      <span class="mt-hk">${r.settle === "owner" ? `${fmtN(r.kwh)} 度・<small>房東自行結算</small>` : `${fmtN(r.kwh)} 度・${money(r.amount)}`}${r.settle !== "owner" && r.rateType === "avg" && r.billMonth ? `<small>（${E(ymZhM(r.billMonth))}帳單均價 ${E(r.rate)}）</small>` : ""}</span>
      ${r.settle === "owner" ? `<span class="mt-paid"></span>` : `<label class="mt-paid"><input type="checkbox" data-paid="${E(r.id)}" ${r.paid ? "checked" : ""}> 已收款</label>`}
      ${(r.payProof || []).length ? `<span class="mt-proof">${r.paid ? "房客回報已繳" : "房客曾回報"}${r.paidDate ? "（" + E(r.paidDate.slice(5).replace("-", "/")) + "）" : ""}：${r.payProof.map((f, i) => `<a href="${E(f.id)}" target="_blank" rel="noopener">證明${r.payProof.length > 1 ? i + 1 : ""}</a>`).join("、")}${r.payNote ? `<small>${E(r.payNote)}</small>` : ""}</span>` : ""}
      <span class="mt-ha"><button type="button" data-medit="${E(r.id)}">修改</button><button type="button" data-copy="${E(r.id)}">複製通知</button>${!r.paid && r.amount > 0 && r.settle !== "owner" ? `<button type="button" data-mpush="${E(r.id)}">推播</button>` : ""}<button type="button" class="danger" data-mdel="${E(r.id)}">刪除</button></span>
    </div>`).join("");
  }

  // 房客只看得到「目前住這間的房客」的抄表紀錄（前房客的不會給新房客看）
  const nm = x => String(x || "").replace(/\s/g, "");
  let shareTimer = null;
  const syncShare = () => { clearTimeout(shareTimer); shareTimer = setTimeout(() => {
    reads.forEach(r => { const u = units.find(x => x.id === r.unitId);
      const want = !!(u && u.tenant && nm(r.tenant).startsWith(nm(u.tenant)));
      if (!!r.shareTenant !== want) window.__fb.setDoc("meterReads/" + r.id, { shareTenant: want }, true).catch(() => {}); });
  }, 1500); };
  window.__fb.watch("meterReads", l => { reads = l; syncShare(); if (!view.hidden && !view.querySelector(".mt-hedit")) draw(); });
  afterRender(syncShare);
  db.doc("settings/meter").onSnapshot(d => { if (d.exists) meterCfg = { rate: 5, ...d.data() }; if (!view.hidden) draw(); }, () => {});
  afterRender(() => { if (!view.hidden) draw(); });
  try{ if (localStorage.getItem("rl-view") === "meter") window.setView("meter"); }catch(_){}
}

/* ======================= 管理員 ======================= */
function initAdmin(){
  let accList = [], reqList = [], mirrors = { ownerUnits: new Map(), ownerContracts: new Map() };
  window.__fb.watch("access", l => { accList = l; if (!$("accBox").hidden) drawAcc(); syncOwnerAccess(); });
  window.__fb.watch("requests", l => { reqList = l; drawInbox(); });
  window.__fb.watch("ownerUnits", l => { mirrors.ownerUnits = new Map(l.map(d => [d.id, d])); scheduleMirror(); });
  window.__fb.watch("ownerContracts", l => { mirrors.ownerContracts = new Map(l.map(d => [d.id, d])); scheduleMirror(); });
  afterRender(() => { scheduleMirror(); drawInbox(); });

  // ---- 屋主看的副本：去掉私人備註與實際簽署時間 ----
  const UNIT_KEYS = ["property", "floor", "room", "owner", "tenant", "honor", "phone", "tenant2", "honor2", "phone2", "leaseStart", "leaseEnd", "rent", "deposit", "keyDeposit", "payDay", "payCycle", "payCycleFrom", "photos", "handovers", "vacantSince", "lastTenant", "meter", "contractId", "createdAt"];
  const unitView = u => { const o = { unitId: u.id }; UNIT_KEYS.forEach(k => { if (u[k] !== undefined) o[k] = u[k]; });
    const pm = (properties.find(p => p.name === u.property) || {}).mgmt; if (pm) o.mgmt = pm;   // 屋主報表算代管費用
    if (window.__rentStart) o.rentFrom = window.__rentStart; return o; };
  const contractView = c => { const { id, actualStamps, actual, ...rest } = c; return rest; };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const strip = d => { if (!d) return d; const { id, ...r } = d; return r; };
  let mirrorTimer = null, mirrorBusy = false;
  function scheduleMirror(){ clearTimeout(mirrorTimer); mirrorTimer = setTimeout(syncMirrors, 1500); }
  async function syncMirrors(){
    if (mirrorBusy || typeof uLoaded === "undefined" || !uLoaded || !cLoaded) return;
    mirrorBusy = true;
    try{
      for (const u of units){ const v = unitView(u); if (!same(strip(mirrors.ownerUnits.get(u.id)), v)) await window.__fb.setDoc("ownerUnits/" + u.id, v); }
      for (const id of mirrors.ownerUnits.keys()) if (!units.some(u => u.id === id)) await window.__fb.deleteDoc("ownerUnits/" + id);
      const signed = contracts.filter(c => c.status === "signed");
      for (const c of signed){ const v = contractView(c); if (!same(strip(mirrors.ownerContracts.get(c.id)), JSON.parse(JSON.stringify(v)))) await window.__fb.setDoc("ownerContracts/" + c.id, v); }
      for (const id of mirrors.ownerContracts.keys()) if (!signed.some(c => c.id === id)) await window.__fb.deleteDoc("ownerContracts/" + id);
      // 房客只看得到「目前住在這間的房客」自己那份已簽合約（前房客的合約不會給新房客看）
      const nm = s => String(s || "").replace(/\s/g, "");
      const cur = new Set(units.filter(u => u.tenant && u.contractId).map(u => {
        const c = signed.find(x => x.id === u.contractId);
        return c && [nm(c.tenant && c.tenant.name), nm(c.tenant2 && c.tenant2.name)].includes(nm(u.tenant)) ? c.id : null;
      }).filter(Boolean));
      for (const c of signed){ const want = cur.has(c.id); if (!!c.shareTenant !== want) await window.__fb.setDoc("contracts/" + c.id, { shareTenant: want }, true); }
      syncOwnerAccess(); syncTenantRent();
    }catch(e){ console.warn("mirror", e); }
    finally{ mirrorBusy = false; }
  }
  // 屋主帳號的房號清單，跟著房號上的屋主欄位自動更新
  const ownerUnitIds = name => units.filter(u => (u.owner || "") === name || (!u.owner && (properties.find(p => p.name === u.property) || {}).owners?.length === 1 && properties.find(p => p.name === u.property).owners[0] === name)).map(u => u.id).sort();
  // 多位屋主（例如夫妻各自名下）的房號合在一起
  const namesUnitIds = names => [...new Set(names.flatMap(n => ownerUnitIds(n)))].sort();
  // 房客帳號上放一份租金資訊（月租、繳費日、租期），房客頁面的「租金繳費」用
  function syncTenantRent(){
    accList.filter(a => a.role === "tenant").forEach(a => {
      const info = {}; (a.unitIds || []).forEach(id => { const u = units.find(x => x.id === id); if (u) info[id] = { rent: +u.rent || 0, payDay: u.payDay || "", payCycle: cycOf(u), payCycleFrom: u.payCycleFrom || "", leaseStart: u.leaseStart || "", leaseEnd: u.leaseEnd || "", from: window.__rentStart || "" }; });
      if (!same(info, a.rentInfo || {})) window.__fb.setDoc("access/" + a.id, { rentInfo: info }, true).catch(() => {});
    });
  }
  window.__syncTenantRent = () => { if (typeof uLoaded !== "undefined" && uLoaded) syncTenantRent(); };
  function syncOwnerAccess(){
    if (typeof uLoaded === "undefined" || !uLoaded) return;
    accList.filter(a => a.role === "owner" && (a.ownerNames || a.ownerName)).forEach(a => {
      const ids = namesUnitIds(a.ownerNames || [a.ownerName]);
      if (!same(ids, [...(a.unitIds || [])].sort())) window.__fb.setDoc("access/" + a.id, { unitIds: ids }, true).catch(() => {});
    });
  }

  // ---- 物件改地址：電表紀錄、房客帳號上的房號名稱、台電帳單設定一起改 ----
  window.__afterPropRename = async (oldName, newName) => {
    const reads = await window.__fb.list("meterReads", [["property", "==", oldName]]).catch(() => []);
    for (const r of reads) await window.__fb.setDoc("meterReads/" + r.id, { property: newName }, true);
    for (const a of accList.filter(a => a.role === "tenant")){
      const rooms = { ...(a.rooms || {}) }; let changed = false;
      (a.unitIds || []).forEach(id => { const u = units.find(x => x.id === id); if (u && (u.property === newName || u.property === oldName)){ rooms[id] = unitLabel({ ...u, property: newName }); changed = true; } });
      if (changed) await window.__fb.setDoc("access/" + a.id, { rooms }, true);
    }
    try{
      const m = await window.__fb.get("settings/meter");
      if (m && m.bills && m.bills[oldName]){ const bills = { ...m.bills, [newName]: m.bills[oldName] }; delete bills[oldName]; await window.__fb.setDoc("settings/meter", { ...m, bills }, false); }
    }catch(_){}
  };

  // ---- 房號編輯時一併開通／更新房客帳號 ----
  window.__unitAccEmails = uid => accList.filter(a => a.role === "tenant" && (a.unitIds || []).includes(uid)).map(a => a.email || a.id);
  window.__afterUnitSave = async (uid, d) => {
    const u = { id: uid, ...d };
    const want = [[d.tenantEmail, d.tenant, d.honor, d.phone], [d.tenantEmail2, d.tenant2 || d.tenant, d.tenant2 ? d.honor2 : d.honor, d.tenant2 ? (d.phone2 || d.phone) : d.phone]].filter(x => x[0]);
    const emails = want.map(x => x[0]);
    const msgs = [];
    try{
      // 這間房原本開給、但已經拿掉的 Email → 取消這間房（沒有其他房間就刪除帳號）
      for (const a of accList.filter(a => a.role === "tenant" && (a.unitIds || []).includes(uid) && !emails.includes(a.email || a.id))){
        const left = a.unitIds.filter(i => i !== uid), rooms = { ...(a.rooms || {}) }; delete rooms[uid];
        if (left.length) await window.__fb.setDoc("access/" + a.id, { unitIds: left, rooms }, true); else await window.__fb.deleteDoc("access/" + a.id);
        msgs.push("已停用 " + (a.email || a.id));
      }
      for (const [email, name, honor, phone] of want){
        if (isAdminEmail(email)){ msgs.push("管理員帳號不用開通"); continue; }
        const ex = accList.find(a => (a.email || a.id) === email);
        if (ex && ex.role === "owner"){ msgs.push(email + " 已是屋主帳號，未改成房客"); continue; }
        const ids = [...new Set([...((ex && ex.unitIds) || []), uid])];
        const rooms = { ...((ex && ex.rooms) || {}), [uid]: unitLabel(u) };
        await window.__fb.setDoc("access/" + email, { role: "tenant", email, name: (name || "") + (honor || ""), phone: phone || "", unitIds: ids, rooms, ...(ex ? {} : { createdAt: nowISO() }) }, true);
        if (!ex) msgs.push("已開通房客帳號 " + email);
      }
      if (msgs.length) toast(msgs.join("；") + (msgs.some(m => m.startsWith("已開通")) ? "，請房客用這個 Email 到網站註冊" : ""));
    }catch(_){ toast("房號已存，但房客帳號更新失敗，請再存一次"); }
  };

  // ---- 紀錄存檔後：同步報修狀態、退租自動停用房客帳號 ----
  window.__afterRecordSave = data => {
    // 房客線上申請的紀錄：處理狀態、預約日期、處理方式、完成日期同步給房客看
    if (data.requestId) window.__fb.setDoc("requests/" + data.requestId, { status: data.status, due: data.due || "", handling: data.handling || "", doneDate: data.status === "done" ? (data.doneDate || "") : "", updatedAt: nowISO() }, true)
      .then(() => pushTenants("reqStatus", { requestId: data.requestId })).catch(() => {});
    if (data.type === "moveout" && data.unitId){
      accList.filter(a => a.role === "tenant" && (a.unitIds || []).includes(data.unitId)).forEach(a => {
        const left = a.unitIds.filter(i => i !== data.unitId);
        const p = left.length ? window.__fb.setDoc("access/" + a.id, { unitIds: left }, true) : window.__fb.deleteDoc("access/" + a.id);
        p.then(() => toast(`已停用房客帳號 ${a.email || a.id}`)).catch(() => {});
      });
    }
  };

  // ---- 房客線上簽完、等管理人確認的合約：每一頁上方都提醒 ----
  const signAlert = document.createElement("section"); signAlert.className = "sgn-alert"; signAlert.hidden = true;
  document.querySelector("nav.views").before(signAlert);
  const drawSignAlert = () => {
    const l = contracts.filter(c => c.status === "tenantSigned");
    signAlert.hidden = !l.length;
    signAlert.innerHTML = `<b>房客已完成線上簽約，等你確認（${l.length} 份）</b>` + l.map(c => `<div class="sgn-row"><span>${E(unitLabel(c))}${c.tenant && c.tenant.name ? "（" + E(c.tenant.name) + (c.hasCoTenant && c.tenant2 && c.tenant2.name ? "、" + E(c.tenant2.name) : "") + "）" : ""}${c.tenantSignedAt ? "・" + E(fmtTs(c.tenantSignedAt)) + " 送出" : ""}</span><button type="button" class="primary" data-sgngo="${E(c.id)}">前往確認</button></div>`).join("");
  };
  signAlert.onclick = e => {
    const b = e.target.closest("[data-sgngo]"); if (!b) return;
    window.setView("contracts");
    setTimeout(() => { const btn = document.querySelector(`[data-cfinal="${CSS.escape(b.dataset.sgngo)}"]`); if (btn){ btn.scrollIntoView({ block: "center", behavior: "smooth" }); btn.classList.add("sgn-flash"); setTimeout(() => btn.classList.remove("sgn-flash"), 2500); } }, 100);
  };
  afterRender(drawSignAlert);

  // ---- 報修收件匣（紀錄頁最上面） ----
  const inbox = document.createElement("section"); inbox.className = "rq"; inbox.id = "reqInbox"; inbox.hidden = true;
  $("viewRecords").prepend(inbox);
  function drawInbox(){
    const list = reqList.filter(r => r.status === "new").sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    inbox.hidden = !list.length;
    inbox.innerHTML = `<h2>房客線上申請 <span class="rq-n">${list.length} 件新申請</span></h2>` + list.map(r => `
      <div class="rq-item">
        <div class="rq-h"><span class="chip t-${r.type === "repair" ? "repair" : r.type === "purchase" ? "purchase" : "assist"}">${E(REQ_TYPE[r.type] || "申請")}</span><b>${E(r.room)}</b><span>${E(r.name)} ${E(r.phone)}</span><small>${E(fmtTs(r.createdAt))}</small></div>
        <p>${E(r.desc)}</p>${r.when ? `<small>方便時間：${E(r.when)}</small>` : ""}
        ${(r.photos || []).length ? `<div class="rq-ph">${r.photos.map(u => `<a href="${E(u)}" target="_blank" rel="noopener"><img src="${E(u)}" alt="房客附的照片"></a>`).join("")}</div>` : ""}
        <div class="rq-a"><button type="button" class="primary" data-rqok="${E(r.id)}">轉成紀錄</button><button type="button" data-rqno="${E(r.id)}">不處理</button></div>
      </div>`).join("");
  }
  inbox.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    const r = reqList.find(x => x.id === (b.dataset.rqok || b.dataset.rqno)); if (!r) return;
    b.disabled = true;
    try{
      if (b.dataset.rqno){ await window.__fb.setDoc("requests/" + r.id, { status: "rejected", updatedAt: nowISO() }, true); pushTenants("reqStatus", { requestId: r.id }); return; }
      const u = units.find(x => x.id === r.unitId) || {};
      const first = String(r.desc).split("\n")[0], now = nowISO();
      const rec = { type: r.type === "repair" ? "repair" : r.type === "purchase" ? "purchase" : "assist", date: String(r.createdAt).slice(0, 10) || today(), due: "",
        property: u.property || "", room: u.room || r.room || "", unitId: r.unitId || "", tenant: r.name || u.tenant || "", honor: r.name ? "" : (u.honor || ""), phone: r.phone || u.phone || "",
        title: first.length > 40 ? first.slice(0, 40) + "…" : first,
        detail: [r.desc, r.when ? "方便處理時間：" + r.when : "", ...(r.photos || []).map((p, i) => `照片${i + 1}：${p}`)].filter(Boolean).join("\n"),
        vendor: "", amount: 0, bearer: "landlord", billing: "none", status: "todo", doneDate: "", note: "房客線上申請",
        leaseStart: "", leaseEnd: "", rent: 0, deposit: 0, keyDeposit: 0, requestId: r.id, createdAt: now, updatedAt: now };
      const res = await col.add(rec);
      await window.__fb.setDoc("requests/" + r.id, { status: "todo", recordId: res.id, updatedAt: now }, true); pushTenants("reqStatus", { requestId: r.id });
      toast("已轉成紀錄，房客那邊會顯示「已受理」");
    }catch(_){ b.disabled = false; toast("沒有成功，請再試一次"); }
  };

  // ---- 已簽合約刪除（測試用的合約），要按兩次 ----
  let cdelArmed = null;
  $("contractList").addEventListener("click", async e => {
    const b = e.target.closest("button[data-cdel]"); if (!b) return;
    e.stopPropagation();
    const c = contracts.find(x => x.id === b.dataset.cdel); if (!c) return;
    if (cdelArmed !== c.id){ cdelArmed = c.id; b.textContent = "確定刪除這份合約？"; b.classList.add("solid"); setTimeout(() => { if (cdelArmed === c.id){ cdelArmed = null; b.textContent = "刪除"; b.classList.remove("solid"); } }, 5000); return; }
    cdelArmed = null;
    try{ await ccol.doc(c.id).delete(); toast(c.recordId ? "已刪除合約。對應的簽約紀錄請到「紀錄」頁另外刪除" : "已刪除合約"); }
    catch(_){ toast("刪除失敗，請再試一次"); }
  }, true);

  // ---- 合約：開放房客線上簽、代理人確認完成 ----
  $("contractList").addEventListener("click", async e => {
    const b = e.target.closest("button[data-cshare],button[data-cfinal]"); if (!b) return;
    const c = contracts.find(x => x.id === (b.dataset.cshare || b.dataset.cfinal)); if (!c) return;
    if (b.dataset.cshare){
      if (c.shareTenant){ await ccol.doc(c.id).update({ shareTenant: false, updatedAt: nowISO() }); toast("已取消房客線上簽"); return; }
      const has = accList.some(a => a.role === "tenant" && (a.unitIds || []).includes(c.unitId));
      const cc = remoteCopy(c), u = units.find(x => x.id === c.unitId), pc = prevContractOf(u);
      await ccol.doc(c.id).update({ shareTenant: true, tenant: cc.tenant, tenant2: cc.tenant2, guarantor: cc.guarantor, cleaning: cc.cleaning || "agent", floor: cc.floor || c.floor || "",
        seals: cc.seals, prevIdPhotos: (pc && pc.idPhotos) || [], updatedAt: nowISO() });
      if (!has){ toast("已開放。這間房還沒有房客帳號，請到「帳號權限」新增"); return; }
      // 推播通知房客來線上簽約
      const res = await pushToUnits([{ unitId: c.unitId, tag: "sign-" + c.id, title: `續約合約已準備好・${c.room || (u && u.room) || ""}`,
        body: `新的租約${c.leaseStart && c.leaseEnd ? `（${zhDate(c.leaseStart)} 至 ${zhDate(c.leaseEnd)}）` : ""}已經準備好，請打開系統，在「我的合約」先預覽內容，再線上簽名送出。` }]);
      toastLong("已開放線上簽；" + pushResultMsg(res, { [c.unitId]: (c.room || "") + (u && u.tenant ? " " + u.tenant + (u.honor || "") : "") }));
      return;
    }
    // 房客已簽 → 代理人確認
    S = { c: JSON.parse(JSON.stringify(c)), step: 3, sig: { tenant: "data:image/png;base64,", tenant2: "data:image/png;base64,", guarantor: "data:image/png;base64," },
      photos: {}, previews: {}, up: { sig_tenant: (c.sigs || {}).tenant, sig_tenant2: (c.sigs || {}).tenant2, sig_guarantor: (c.sigs || {}).guarantor },
      useOldIds: true, reuseIds: c.idPhotos || [], finalizeOnly: true, exitArmed: false };
    S.c.stamps = c.stamps || {}; S.c.actual = c.actualStamps || {};
    $("signWrap").hidden = false; document.body.style.overflow = "hidden";
    drawStep();
  }, true);

  // ---- 帳號權限 ----
  const accBox = document.createElement("div"); accBox.className = "mvbox"; accBox.id = "accBox"; accBox.hidden = true;
  accBox.innerHTML = `<div class="mvcard acc" role="dialog" aria-labelledby="accTitle">
    <h2 id="accTitle">帳號權限</h2>
    <p class="hint">新增房客或屋主的 Email，對方用這個 Email 在網站「註冊」並完成驗證後就能登入。房客只能報修、簽續約；屋主只能閱覽勾選的屋主名下的房間。要修改權限，用同一個 Email 再新增一次就會覆蓋。</p>
    <div id="accList"></div>
    <h3>新增帳號</h3>
    <div class="acc-seg"><label><input type="radio" name="accRole" value="tenant" checked> 房客</label><label><input type="radio" name="accRole" value="owner"> 屋主</label></div>
    <label class="field"><span>Email</span><input id="accEmail" type="email" inputmode="email" autocomplete="off" placeholder="對方註冊用的 Email"></label>
    <label class="field"><span>姓名／稱呼</span><input id="accName" placeholder="例：王小明先生"></label>
    <label class="field" id="accPhoneF"><span>電話（房客報修時自動帶入）</span><input id="accPhone" inputmode="tel"></label>
    <div class="field" id="accUnitsF"><span>房號（可複選）</span><div id="accUnits" class="acc-units"></div></div>
    <div class="field" id="accOwnerF" hidden><span>可以看哪些屋主名下的房間（可複選，例如夫妻各自名下的物件）</span><div id="accOwner" class="acc-owners"></div><small id="accOwnerHint" class="hint"></small></div>
    <p class="err" id="accErr" hidden></p>
    <div class="row"><button type="button" id="accClose">關閉</button><button type="button" class="primary" id="accAdd">新增帳號</button></div>
  </div>`;
  document.body.appendChild(accBox);
  const ownerNames = () => [...new Set([...units.map(u => u.owner).filter(Boolean), ...properties.flatMap(p => p.owners || [])])].sort();
  function drawAccForm(){
    const role = document.querySelector("input[name=accRole]:checked").value;
    $("accUnitsF").hidden = role !== "tenant"; $("accPhoneF").hidden = role !== "tenant"; $("accOwnerF").hidden = role !== "owner";
    if (role === "tenant"){
      const byProp = new Map(); units.forEach(u => { if (!byProp.has(u.property)) byProp.set(u.property, []); byProp.get(u.property).push(u); });
      $("accUnits").innerHTML = [...byProp].map(([p, us]) => `<div class="acc-p"><b>${E(shortProp(p))}</b><div>${us.sort((a, b) => String(a.room).localeCompare(String(b.room), "zh-Hant", { numeric: true })).map(u => `<label><input type="checkbox" value="${E(u.id)}"> ${E(u.room)}${u.tenant ? `<small>（${E(u.tenant)}）</small>` : ""}</label>`).join("")}</div></div>`).join("");
    } else {
      $("accOwner").innerHTML = ownerNames().map(n => `<label><input type="checkbox" value="${E(n)}"> ${E(n)}</label>`).join("");
      const upd = () => { const ns = pickedOwners(); $("accOwnerHint").textContent = ns.length ? `可看到的房號：${namesUnitIds(ns).map(id => unitLabel(units.find(u => u.id === id))).join("、") || "（沒有找到，請先在房號資料填寫屋主）"}` : ""; };
      $("accOwner").onchange = upd; upd();
    }
  }
  const pickedOwners = () => [...document.querySelectorAll("#accOwner input:checked")].map(i => i.value);
  function drawAcc(){
    const l = [...accList].sort((a, b) => (a.role + a.id).localeCompare(b.role + b.id));
    $("accList").innerHTML = l.length ? l.map(a => `<div class="acc-row"><span class="chip ${a.role === "owner" ? "t-purchase" : "t-assist"}">${a.role === "owner" ? "屋主" : "房客"}</span>
      <span class="acc-who"><b>${E(a.name || "")}</b> ${E(a.id)}<br><small>${E((a.unitIds || []).map(id => { const u = units.find(x => x.id === id); return u ? unitLabel(u) : "（已刪除的房號）"; }).join("、") || "（沒有房號）")}</small></span>
      <button type="button" class="danger" data-accdel="${E(a.id)}">刪除</button></div>`).join("") : `<p class="hint">目前還沒有房客或屋主帳號。</p>`;
  }
  const accBtn = document.createElement("button"); accBtn.type = "button"; accBtn.id = "accBtn"; accBtn.textContent = "帳號權限";
  $("whoBar").insertBefore(accBtn, $("backupBtn"));

  // ---- 預覽身分：用管理員帳號看屋主／房客的畫面 ----
  const pvBtn = document.createElement("button"); pvBtn.type = "button"; pvBtn.id = "pvBtn"; pvBtn.textContent = "預覽屋主／房客畫面";
  $("whoBar").insertBefore(pvBtn, accBtn);
  const pvBox = document.createElement("div"); pvBox.className = "mvbox"; pvBox.hidden = true;
  pvBox.innerHTML = `<div class="mvcard acc" role="dialog" aria-labelledby="pvTitle">
    <h2 id="pvTitle">預覽屋主／房客畫面</h2>
    <p class="hint">不用另外註冊帳號，直接用你自己的帳號看看屋主或房客登入後會看到什麼。預覽時送出的報修、簽名都是真的資料，測試完記得刪除。</p>
    <div class="acc-seg"><label><input type="radio" name="pvRole" value="owner" checked> 屋主</label><label><input type="radio" name="pvRole" value="tenant"> 房客</label></div>
    <label class="field" id="pvOwnerF"><span>以哪位屋主的身分</span><select id="pvOwner"></select></label>
    <label class="field" id="pvUnitF" hidden><span>以哪間房的房客身分</span><select id="pvUnit"></select></label>
    <div class="row"><button type="button" id="pvCancel">取消</button><button type="button" class="primary" id="pvGo">開始預覽</button></div>
  </div>`;
  document.body.appendChild(pvBox);
  const pvSync = () => { const r = document.querySelector("input[name=pvRole]:checked").value; $("pvOwnerF").hidden = r !== "owner"; $("pvUnitF").hidden = r !== "tenant"; };
  pvBtn.onclick = () => {
    const oacc = accList.filter(a => a.role === "owner");
    $("pvOwner").innerHTML = (oacc.length ? `<optgroup label="已開通的屋主帳號">${oacc.map(a => `<option value="acc:${E(a.id)}">${E(a.name || a.id)}（${E(a.id)}）</option>`).join("")}</optgroup>` : "")
      + `<optgroup label="單一屋主">${ownerNames().map(n => `<option value="name:${E(n)}">${E(n)}</option>`).join("")}</optgroup>`;
    $("pvUnit").innerHTML = [...units].sort((a, b) => unitLabel(a).localeCompare(unitLabel(b), "zh-Hant", { numeric: true })).map(u => `<option value="${E(u.id)}">${E(unitLabel(u))}${u.tenant ? "（" + E(u.tenant) + "）" : ""}</option>`).join("");
    pvSync(); pvBox.hidden = false;
  };
  pvBox.addEventListener("change", e => { if (e.target.name === "pvRole") pvSync(); });
  $("pvCancel").onclick = () => { pvBox.hidden = true; };
  $("pvGo").onclick = () => {
    const r = document.querySelector("input[name=pvRole]:checked").value;
    let acc;
    if (r === "owner"){
      const v = $("pvOwner").value, a = v.startsWith("acc:") ? accList.find(x => x.id === v.slice(4)) : null;
      const ns = a ? (a.ownerNames || [a.ownerName]) : [v.slice(5)];
      acc = { role: "owner", name: a ? (a.name || ns.join("、")) : ns[0], ownerNames: ns, unitIds: namesUnitIds(ns) };
    }
    else { const u = units.find(x => x.id === $("pvUnit").value); if (!u) return; acc = { role: "tenant", name: u.tenant ? u.tenant + (u.honor || "") : "測試房客", phone: u.phone || "", unitIds: [u.id], rooms: { [u.id]: unitLabel(u) },
      rentInfo: { [u.id]: { rent: +u.rent || 0, payDay: u.payDay || "", payCycle: cycOf(u), payCycleFrom: u.payCycleFrom || "", leaseStart: u.leaseStart || "", leaseEnd: u.leaseEnd || "", from: window.__rentStart || "" } } }; }
    sessionStorage.setItem("rolePreview", JSON.stringify({ role: r, acc }));
    location.reload();
  };
  accBtn.onclick = () => { $("accErr").hidden = true; drawAcc(); drawAccForm(); accBox.hidden = false; };
  $("accClose").onclick = () => { accBox.hidden = true; };
  accBox.addEventListener("change", e => { if (e.target.name === "accRole") drawAccForm(); });
  let delArmed = null;
  $("accList").onclick = async e => {
    const b = e.target.closest("[data-accdel]"); if (!b) return;
    if (delArmed !== b.dataset.accdel){ delArmed = b.dataset.accdel; b.textContent = "確定刪除"; b.classList.add("solid"); return; }
    try{ await window.__fb.deleteDoc("access/" + b.dataset.accdel); toast("已刪除，這個帳號之後無法再登入"); }catch(_){ toast("刪除失敗"); }
    delArmed = null;
  };
  $("accAdd").onclick = async () => {
    const err = m => { $("accErr").textContent = m; $("accErr").hidden = !m; };
    const role = document.querySelector("input[name=accRole]:checked").value;
    const email = $("accEmail").value.trim().toLowerCase(), name = $("accName").value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err("請輸入正確的 Email。");
    if (isAdminEmail(email)) return err("這是管理員帳號，不用另外新增。");
    let data;
    if (role === "tenant"){
      const ids = [...document.querySelectorAll("#accUnits input:checked")].map(i => i.value);
      if (!ids.length) return err("請勾選房客的房號。");
      const rooms = {}; ids.forEach(id => { rooms[id] = unitLabel(units.find(u => u.id === id)); });
      data = { role, email, name, phone: $("accPhone").value.trim(), unitIds: ids, rooms, createdAt: nowISO() };
    } else {
      const ns = pickedOwners(); if (!ns.length) return err("請勾選至少一位屋主。");
      data = { role, email, name: name || ns.join("、"), ownerNames: ns, unitIds: namesUnitIds(ns), createdAt: nowISO() };
    }
    err(""); $("accAdd").disabled = true;
    try{ await window.__fb.setDoc("access/" + email, data); toast("已新增帳號，請對方用這個 Email 到網站註冊");
      $("accEmail").value = ""; $("accName").value = ""; $("accPhone").value = ""; drawAccForm(); }
    catch(_){ err("新增失敗，請再試一次。"); }
    finally{ $("accAdd").disabled = false; }
  };
}
})();
