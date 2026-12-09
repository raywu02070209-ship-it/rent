"""同業客戶開通工具（在 rent 資料夾執行）

新增客戶：
  python3 tools/clients.py new <代號> --name "XX包租代管" --admin boss@xx.com [--admin b@xx.com] --firebase firebase-config.txt
    <代號>：小寫英數與 -，會變成網址 https://raywu02070209-ship-it.github.io/rent/c/<代號>/
    --firebase：從 Firebase 控制台「專案設定 → 您的應用程式 → SDK 設定」複製的 firebaseConfig 那段文字存成的檔案
  會建立 c/<代號>/（入口頁、設定檔、圖示），並在 out/<代號>/ 產生資料庫規則、檔案規則、CORS 設定與開通清單（out/ 不會上傳）

更新所有客戶入口頁（每次改 index.html 後都要跑；tools/release.py 會自動跑）：
  python3 tools/clients.py sync

暫停／恢復客戶（例如沒有續約）：
  python3 tools/clients.py disable <代號>   /   python3 tools/clients.py enable <代號>

列出客戶、產生 Apps Script 的客戶清單：
  python3 tools/clients.py list
  python3 tools/clients.py gas
"""
import argparse, json, pathlib, re, secrets, shutil, sys, datetime
R = pathlib.Path(__file__).resolve().parent.parent
SITE = "https://raywu02070209-ship-it.github.io/rent/"

def client_ids():
    d = R / "c"
    return sorted(p.name for p in d.iterdir() if (p / "config.js").exists()) if d.exists() else []

def read_cfg(cid):
    s = (R / "c" / cid / "config.js").read_text(encoding="utf8")
    return json.loads(s[s.index("{"): s.rindex("}") + 1])

def write_cfg(cid, cfg):
    (R / "c" / cid / "config.js").write_text(
        "// 由 tools/clients.py 產生。這是同業客戶「" + cfg["name"] + "」的設定（公開資訊，不含密碼）\nexport default "
        + json.dumps(cfg, ensure_ascii=False, indent=2) + ";\n", encoding="utf8")

def entry_html(cid, cfg):
    """把根目錄 index.html 轉成 c/<代號>/index.html：資源改指向上兩層，系統名稱換成客戶名稱"""
    h = (R / "index.html").read_text(encoding="utf8")
    for a, b in [('src="js/', 'src="../../js/'), ('href="css/', 'href="../../css/'), ('import "./js/', 'import "../../js/')]:
        assert a in h, a
        h = h.replace(a, b)
    name = cfg["name"]
    h = h.replace("<title>套房管理系統</title>", f"<title>{name}</title>", 1)
    h = h.replace("<h1>套房管理系統</h1>", f"<h1>{name}</h1>")
    return "<!-- 由 tools/clients.py 從 index.html 自動產生，請勿手動修改 -->\n" + h

def write_entry(cid):
    cfg = read_cfg(cid); d = R / "c" / cid
    (d / "index.html").write_text(entry_html(cid, cfg), encoding="utf8")
    for ic in R.glob("icon*.png"): shutil.copy(ic, d / ic.name)
    m = json.loads((R / "manifest.webmanifest").read_text(encoding="utf8"))
    m["name"] = cfg["name"]; m["short_name"] = cfg.get("short") or cfg["name"][:8]
    (d / "manifest.webmanifest").write_text(json.dumps(m, ensure_ascii=False), encoding="utf8")

def kit(cid):
    """產生要貼到客戶 Firebase 專案的規則、CORS 與開通清單（放在 out/，不上傳）"""
    cfg = read_cfg(cid); out = R / "out" / cid; out.mkdir(parents=True, exist_ok=True)
    admins = ", ".join("'" + a + "'" for a in cfg["admins"])
    for f in ("firestore.rules", "storage.rules"):
        s = (R / f).read_text(encoding="utf8")
        s2 = re.sub(r"request\.auth\.token\.email in \[[^\]]*\]", "request.auth.token.email in [" + admins + "]", s)
        assert s2 != s or admins in s, f
        (out / f).write_text(s2, encoding="utf8")
    (out / "cors.json").write_text((R / "cors.json").read_text(encoding="utf8"), encoding="utf8")
    pid = cfg["firebase"]["projectId"]; url = SITE + "c/" + cid + "/"
    (out / "開通清單.md").write_text(f"""# {cfg['name']} 開通清單（代號 {cid}）

網址：{url}
Firebase 專案：{pid}
管理員：{', '.join(cfg['admins'])}

1. [ ] Firebase 控制台 → Authentication → 登入方式：啟用「電子郵件/密碼」
2. [ ] Authentication → 設定 → 授權網域：加入 raywu02070209-ship-it.github.io
3. [ ] Firestore Database → 建立資料庫（地區選 asia-east1 台灣）→ 規則：貼上 firestore.rules 並發布
4. [ ] Storage → 建立（同地區）→ 規則：貼上 storage.rules 並發布
5. [ ] Storage CORS：在 Google Cloud Shell 執行
       gcloud storage buckets update gs://{cfg['firebase']['storageBucket']} --cors-file=cors.json
6. [ ] Firebase 控制台 → 專案設定 → Cloud Messaging → 網路推播憑證 →「產生金鑰組」，把金鑰貼到 c/{cid}/config.js 的 vapidKey
7. [ ] Apps Script「套房管理通知」：執行 python3 tools/clients.py gas，把輸出貼到 CLIENTS 區塊，
       然後「部署 → 管理部署作業 → 編輯 → 新版本」（網址不變）
8. [ ] 用管理員 Email 註冊、收驗證信，登入確認看得到管理員畫面
9. [ ] 把網址交給客戶，提醒他用 {cfg['admins'][0]} 註冊
""", encoding="utf8")
    return out

def main():
    ap = argparse.ArgumentParser(); sp = ap.add_subparsers(dest="cmd", required=True)
    n = sp.add_parser("new"); n.add_argument("cid"); n.add_argument("--name", required=True)
    n.add_argument("--admin", action="append", required=True); n.add_argument("--firebase", required=True); n.add_argument("--short")
    sp.add_parser("sync"); sp.add_parser("list"); sp.add_parser("gas")
    for c in ("disable", "enable", "kit"): sp.add_parser(c).add_argument("cid")
    a = ap.parse_args()
    if a.cmd == "new":
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,30}", a.cid): sys.exit("代號只能用小寫英文、數字和 -（2～31 字）")
        if (R / "c" / a.cid).exists(): sys.exit("這個代號已經有了")
        txt = pathlib.Path(a.firebase).read_text(encoding="utf8")
        fb = {k: re.search(k + r'\s*:\s*"([^"]+)"', txt).group(1) for k in ("apiKey", "authDomain", "projectId", "storageBucket", "messagingSenderId", "appId")}
        if fb["projectId"] == "rent-chengrui": sys.exit("這是承睿自己的 Firebase 專案，客戶要用新的專案")
        admins = [x.strip().lower() for x in a.admin]
        if not all(re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", x) for x in admins): sys.exit("管理員 Email 格式不對")
        cfg = {"name": a.name, "short": a.short or "", "admins": admins, "notifyKey": "n-" + secrets.token_hex(8), "vapidKey": "",
               "firebase": fb, "created": datetime.date.today().isoformat(), "disabled": False}
        (R / "c" / a.cid).mkdir(parents=True); write_cfg(a.cid, cfg); write_entry(a.cid)
        print("已建立", SITE + "c/" + a.cid + "/"); print("開通資料：", kit(a.cid))
    elif a.cmd == "sync":
        for cid in client_ids(): write_entry(cid)
        print("已更新", len(client_ids()), "個客戶入口")
    elif a.cmd == "kit": print(kit(a.cid))
    elif a.cmd in ("disable", "enable"):
        cfg = read_cfg(a.cid); cfg["disabled"] = a.cmd == "disable"; write_cfg(a.cid, cfg)
        print(a.cid, "已暫停" if cfg["disabled"] else "已恢復")
    elif a.cmd == "list":
        for cid in client_ids():
            c = read_cfg(cid); print(f"{cid}\t{c['name']}\t{', '.join(c['admins'])}\t{c['firebase']['projectId']}\t{'暫停' if c.get('disabled') else '使用中'}\t{SITE}c/{cid}/")
    elif a.cmd == "gas":
        line = lambda key, name, admins, fb, site: f'  "{key}": {{ name: {json.dumps(name, ensure_ascii=False)}, admins: {json.dumps(admins)}, project: "{fb["projectId"]}", apiKey: "{fb["apiKey"]}", site: "{site}" }},'
        own = (R / "js/firebase-config.js").read_text(encoding="utf8")
        ofb = {k: re.search(k + r'\s*:\s*"([^"]+)"', own).group(1) for k in ("projectId", "apiKey")}
        rows = [line("rent-chengrui-notify", "套房管理系統", ["raywu02070209@gmail.com"], ofb, SITE)]
        for c in client_ids():
            cfg = read_cfg(c)
            if not cfg.get("disabled"): rows.append(line(cfg["notifyKey"], cfg["name"], cfg["admins"], cfg["firebase"], SITE + "c/" + c + "/"))
        print("const CLIENTS = {\n" + "\n".join(rows) + "\n};")

if __name__ == "__main__": main()
