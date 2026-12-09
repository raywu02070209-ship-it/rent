// 示範版的假資料（日期以今天為基準自動產生，永遠看起來是最新的）
(function(){
  const pad = n => String(n).padStart(2,"0");
  const D = (days, base) => { const t = base ? new Date(base) : new Date(); t.setDate(t.getDate()+days); return `${t.getFullYear()}-${pad(t.getMonth()+1)}-${pad(t.getDate())}`; };
  const M = (months, day) => { const t = new Date(); t.setDate(1); t.setMonth(t.getMonth()+months); t.setDate(day===undefined?1:day); return D(0, t); };
  const now = new Date().toISOString();
  const A = "台中市西屯區示範路100號", B = "台中市北屯區範例街8號";
  const S = {};
  S["properties/pA"] = {name:A, owners:["林示範"], mgmt:{type:"pct", value:8}, createdAt:now};
  S["properties/pB"] = {name:B, owners:["範例建設有限公司"], mgmt:{type:"room", value:500}, createdAt:now};
  const U = [
    ["uA1",A,"101","1F","陳","小姐","0912-000-101",M(-11,1),M(1,0),9500,19000,5],
    ["uA2",A,"102","1F","王","先生","0912-000-102",M(-5,15),M(7,14),9800,19600,15],
    ["uA3",A,"201","2F","李","小姐","0912-000-201",M(-20,1),M(4,0),10500,21000,1],
    ["uA4",A,"202","2F","","","","","",10500,21000,""],
    ["uA5",A,"301","3F","張","先生","0912-000-301",M(-2,10),M(10,9),11000,22000,10],
    ["uB1",B,"A1","2F","黃","小姐","0912-000-811",M(-9,1),M(3,0),12000,24000,1],
    ["uB2",B,"A2","2F","吳","先生","0912-000-812",M(-1,20),M(11,19),12500,25000,20],
    ["uB3",B,"B1","3F","","","","","",13000,26000,""],
    ["uB4",B,"B2","3F","周","小姐","0912-000-822",M(-23,5),D(18),12800,25600,5],
  ];
  U.forEach(([id,p,room,floor,t,h,ph,ls,le,rent,dep,payDay]) => {
    S["units/"+id] = {property:p, room, floor, owner:p===A?"林示範":"範例建設有限公司", tenant:t?t+"○○":"", honor:h, phone:ph, tenantEmail:"",
      tenant2:"", honor2:"", phone2:"", leaseStart:ls, leaseEnd:le, rent, deposit:dep, keyDeposit:t?500:0, emergency:t?"家人 0922-000-000":"",
      payDay:payDay?String(payDay):"", note:"", lastTenant:t?"":"前房客○○", vacantSince:t?"":D(-12), createdAt:now, updatedAt:now};
  });
  const R = [
    ["r1","repair",D(-2),D(3),A,"102","王○○","先生","冷氣不冷","客廳冷氣吹出來不冷，方便處理時間：平日晚上","大台中冷氣行",1800,"landlord","unbilled","doing"],
    ["r2","assist",D(-1),"",B,"A2","吳○○","先生","包裹代收","網購包裹寄到管理室，請協助代收","",0,"none","none","todo"],
    ["r3","purchase",D(-4),D(2),A,"301","張○○","先生","代購電風扇","房客請代購立扇一台","量販店",1290,"tenant","billed","done"],
    ["r4","repair",D(-6),D(1),B,"B2","周○○","小姐","浴室排水慢","浴室地板排水很慢","通管師傅",1500,"landlord","unbilled","todo"],
    ["r5","repair",D(-15),"",A,"201","李○○","小姐","熱水器點不著","熱水器偶爾點不著火","瓦斯行",800,"landlord","paid","done"],
    ["r6","assist",D(-20),"",A,"101","陳○○","小姐","新電視安裝","協助安裝壁掛電視","",0,"none","none","done"],
    ["r7","moveout",D(-12),"",A,"202","前房客○○","先生","202 退租點交","退租點交完成，押金已退","",0,"none","none","done"],
    ["r8","purchase",D(-30),"",B,"A1","黃○○","小姐","更換門鎖","更換電子門鎖","鎖匠",3200,"landlord","paid","done"],
  ];
  R.forEach(([id,type,date,due,p,room,t,h,title,detail,vendor,amount,bearer,billing,status]) => {
    const u = U.find(x=>x[1]===p && x[2]===room);
    S["records/"+id] = {type,date,due,property:p,room,unitId:u?u[0]:"",tenant:t,honor:h,phone:"",title,detail,vendor,amount,bearer,billing,status,
      doneDate:status==="done"?D(1,date):"",note:"",handling:"",leaseStart:"",leaseEnd:"",rent:0,deposit:0,keyDeposit:0,createdAt:now,updatedAt:now};
  });
  S["records/r3"].handling = "已代購立扇並送到房間，收據已附"; S["records/r5"].handling = "瓦斯行到府更換點火器，保固半年";
  S["records/r7"].deposit = 21000;   // 退租退還押金
  S["records/r9"] = {type:"sign",date:D(-8),due:"",property:B,room:"A2",unitId:"uB2",tenant:"吳○○",honor:"先生",phone:"",title:"A2 新房客簽約",detail:"",vendor:"",amount:0,bearer:"none",billing:"none",status:"done",
    doneDate:D(-8),note:"",handling:"",leaseStart:M(-1,20),leaseEnd:M(11,19),rent:12500,deposit:25000,keyDeposit:500,createdAt:now,updatedAt:now};
  // 租金：系統從上個月開始收租；上個月全部已收，這個月部分已收（有房客自己回報、有現金、有預繳）
  const ym = n => M(n,1).slice(0,7);
  // 示範用的「匯款截圖」（點開可看）
  const proof = [{ id: "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="560"><rect width="360" height="560" fill="#f3f6f4"/><rect x="20" y="20" width="320" height="520" rx="18" fill="#fff" stroke="#d6d9d1"/><text x="180" y="90" font-size="22" text-anchor="middle" font-family="sans-serif" fill="#2b5d52">轉帳成功（示範）</text><text x="180" y="170" font-size="40" text-anchor="middle" font-family="sans-serif" font-weight="700" fill="#1d2420">NT$ 9,500</text><text x="50" y="250" font-size="16" font-family="sans-serif" fill="#626b64">轉出帳號　*****12345</text><text x="50" y="290" font-size="16" font-family="sans-serif" fill="#626b64">轉入帳號　*****67890</text><text x="50" y="330" font-size="16" font-family="sans-serif" fill="#626b64">備註　　　房租</text></svg>'), name: "轉帳截圖.png", type: "image/svg+xml" }];
  S["settings/rent"] = {startMonth: ym(-1)};
  const occ = U.filter(x => x[4]);
  occ.forEach(([id,p,room,fl,t,h], i) => {
    const R = U.find(x => x[0]===id)[9];
    S[`rentPays/${id}_${ym(-1)}`] = {unitId:id, period:ym(-1), amount:R, property:p, room, tenantName:t+"○○"+h, paid:true, paidDate:M(-1,5), paidBy: i%2 ? "admin" : "tenant", ...(i%2 ? {} : {payProof: proof}), payNote: i%2 ? "" : "帳號後五碼 12345", createdAt:now, updatedAt:now};
    if (i % 3 !== 2) S[`rentPays/${id}_${ym(0)}`] = {unitId:id, period:ym(0), amount:R, property:p, room, tenantName:t+"○○"+h, paid:true, paidDate:M(0,4), paidBy: i===1 ? "pre" : i%2 ? "admin" : "tenant", ...(i!==1 && !(i%2) ? {payProof: proof} : {}), payNote: i===1 ? "預繳（系統啟用前已收）" : i%2 ? "" : "帳號後五碼 12345", createdAt:now, updatedAt:now};
  });
  // 電費：上個月 1 號、這個月 1 號各抄一次
  occ.forEach(([id,p,room,fl,t,h], i) => {
    const base = 10000 + i * 3137, k1 = 180 + (i * 47) % 260, k2 = 200 + (i * 61) % 300, own = id === "uA3";
    const mk = (n, prev, kwh, paid) => ({unitId:id, property:p, room, tenant:t+"○○"+h, date:M(n,1), mode:"single", prev:{r:prev}, cur:{r:prev+kwh}, kwh, rate:5, rateType:"fixed",
      amount: own ? 0 : kwh*5, settle: own ? "owner" : "", paid, shareTenant:true, createdAt:M(n,1)+"T09:00:00Z"});
    S[`meterReads/e${i}a`] = mk(-1, base, k1, true);
    S[`meterReads/e${i}b`] = mk(0, base + k1, k2, i % 2 === 0);
  });
  // 兩份待簽合約：參觀者可以直接試簽
  S["contracts/cA4"] = {unitId:"uA4",property:A,room:"202",floor:"2F",status:"draft",kind:"sign",rent:10500,deposit:21000,
    leaseStart:M(0,15),leaseEnd:M(12,14),tenant:{},owner:"林示範",createdAt:now,updatedAt:now};
  S["contracts/cB3"] = {unitId:"uB3",property:B,room:"B1",floor:"3F",status:"draft",kind:"sign",rent:13000,deposit:26000,
    leaseStart:M(1,1),leaseEnd:M(13,0),tenant:{},owner:"範例建設有限公司",createdAt:now,updatedAt:now};
  window.__seed = S;
})();
