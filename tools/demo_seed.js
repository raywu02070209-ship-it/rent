// 示範版的假資料（日期以今天為基準自動產生，永遠看起來是最新的）
(function(){
  const pad = n => String(n).padStart(2,"0");
  const D = (days, base) => { const t = base ? new Date(base) : new Date(); t.setDate(t.getDate()+days); return `${t.getFullYear()}-${pad(t.getMonth()+1)}-${pad(t.getDate())}`; };
  const M = (months, day) => { const t = new Date(); t.setDate(1); t.setMonth(t.getMonth()+months); t.setDate(day===undefined?1:day); return D(0, t); };
  const now = new Date().toISOString();
  const A = "台中市西屯區示範路100號", B = "台中市北屯區範例街8號";
  const S = {};
  S["properties/pA"] = {name:A, owners:["林示範"], createdAt:now};
  S["properties/pB"] = {name:B, owners:["範例建設有限公司"], createdAt:now};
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
      doneDate:status==="done"?D(1,date):"",note:"",leaseStart:"",leaseEnd:"",rent:0,deposit:0,keyDeposit:0,createdAt:now,updatedAt:now};
  });
  // 兩份待簽合約：參觀者可以直接試簽
  S["contracts/cA4"] = {unitId:"uA4",property:A,room:"202",floor:"2F",status:"draft",kind:"sign",rent:10500,deposit:21000,
    leaseStart:M(0,15),leaseEnd:M(12,14),tenant:{},owner:"林示範",createdAt:now,updatedAt:now};
  S["contracts/cB3"] = {unitId:"uB3",property:B,room:"B1",floor:"3F",status:"draft",kind:"sign",rent:13000,deposit:26000,
    leaseStart:M(1,1),leaseEnd:M(13,0),tenant:{},owner:"範例建設有限公司",createdAt:now,updatedAt:now};
  window.__seed = S;
})();
