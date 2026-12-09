"""產生示範版 demo.html（給人參觀用，假資料在 tools/demo_seed.js（用正式版 index.html 與 js/fb.js 轉出，資料不會寫入 Firebase）。
修改 index.html 或 js/fb.js 之後，執行：python3 tools/make_demo.py"""
import json, re, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
fb = (R/"js/fb.js").read_text(encoding="utf8")
for mod in ("app", "auth", "firestore", "storage"):
    short = {"firestore": "fs", "storage": "st"}.get(mod, mod)
    fb = fb.replace(f'"https://www.gstatic.com/firebasejs/12.17.0/firebase-{mod}.js"', f'"./fake-{short}.js"')
fb = fb.replace('import { firebaseConfig, ADMIN_EMAILS, APP } from "./firebase-config.js";',
                'const firebaseConfig = {}; const ADMIN_EMAILS = ["示範帳號"]; const APP = { id: "demo", name: "套房管理系統", notifyUrl: "", notifyKey: "" };')
assert "gstatic" not in fb and "firebase-config" not in fb
(R/"js/demo/fb-demo.js").write_text("// 由 tools/make_demo.py 自動產生，請勿手動修改\n" + fb, encoding="utf8")

SEED_JS = (R/"tools/demo_seed.js").read_text(encoding="utf8")
html = (R/"index.html").read_text(encoding="utf8")
v = re.search(r'js/fb\.js\?v=([\w]+)', html).group(1)
html = html.replace(f'import "./js/fb.js?v={v}";', f'import "./js/demo/fb-demo.js?v={v}";')
html = html.replace('const BL = id => /^https?:/.test(id||"")', 'const BL = id => /^(https?:|blob:)/.test(id||"")')
banner = ('<div id="demoBanner" style="position:sticky;top:0;z-index:9999;background:#b45309;color:#fff;'
          'text-align:center;font:600 14px/1.4 system-ui,sans-serif;padding:8px 12px">'
          '示範版：以下都是虛構的範例資料，可以隨意點選、新增、簽約試用；不會存檔，重新整理就恢復原狀。</div>')
seed = ("<script>" + SEED_JS + "</script><script>"
        "(function(){const m={};const ls={getItem:k=>k in m?m[k]:null,setItem:(k,v)=>{m[k]=String(v)},removeItem:k=>{delete m[k]},clear:()=>{for(const k in m)delete m[k]},key:i=>Object.keys(m)[i]||null,get length(){return Object.keys(m).length}};"
        "try{Object.defineProperty(window,'localStorage',{value:ls,configurable:true})}catch(e){}})();"
        "(function(){const f=window.fetch;window.fetch=function(u,o){if(String(u).includes('script.google.com'))return Promise.resolve(new Response(''));return f.apply(this,arguments)}})();</script>")
html = html.replace("<head>", "<head>\n" + seed, 1)
html = re.sub(r"(<body[^>]*>)", r"\1" + banner, html, count=1)
html = html.replace("<title>", "<title>【示範】", 1)
(R/"demo.html").write_text(html, encoding="utf8")
print("demo.html ok, v=", v)
