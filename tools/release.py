"""改完程式後執行：換新版本號（讓大家看到「系統有新版本」）、重產示範版與所有同業入口頁。
用法：python3 tools/release.py"""
import re, pathlib, datetime, subprocess, sys
R = pathlib.Path(__file__).resolve().parent.parent
idx = R / "index.html"; h = idx.read_text(encoding="utf8")
old = re.search(r'roles\.js\?v=(\w+)', h).group(1)
base = datetime.date.today().strftime("%Y%m%d")
suf = old[8:] if old.startswith(base) else ""
new = base + ("a" if not suf else suf[:-1] + chr(ord(suf[-1]) + 1) if suf[-1] < "z" else suf + "a")
idx.write_text(h.replace(old, new), encoding="utf8")
for cmd in (["tools/make_demo.py"], ["tools/clients.py", "sync"]):
    subprocess.run([sys.executable, str(R / cmd[0]), *cmd[1:]], check=True)
print("版本", old, "→", new)
