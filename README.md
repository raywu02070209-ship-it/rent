# 包租代管紀錄簿（網站版）

網址：https://raywu02070209-ship-it.github.io/rent/

- `index.html`：網站本體（最初由 `tools/build.py` 從 Claude 版紀錄簿轉換，之後直接修改這個檔案）
- `js/roles.js`、`css/roles.css`：房客、屋主、管理員各自的功能（報修、線上簽續約、帳號權限）
- `js/fb.js`：登入、資料庫、檔案儲存（Firebase）
- `firestore.rules`、`storage.rules`：資料權限規則（貼到 Firebase 控制台）
- `cors.json`：檔案儲存的跨網域設定（產生合約 PDF 需要）

資料（房客、合約、照片）都存在 Firebase，需登入才能存取，不在這個公開的程式碼倉庫裡。

## 出租給同業（多客戶）

- 每家同業一個 **自己的 Firebase 專案**（資料完全分開），程式共用這一份，改版一次全部生效。
- 同業的網址：`https://raywu02070209-ship-it.github.io/rent/c/<代號>/`，設定在 `c/<代號>/config.js`。
- `tools/clients.py`：`new` 新增客戶、`list` 列出、`disable`/`enable` 暫停/恢復、`kit` 重產規則與開通清單、`gas` 產生 Apps Script 客戶清單。
- `tools/release.py`：每次改完 `index.html` 或程式後執行，換版本號並重產示範版與所有同業入口頁。
- `tools/apps-script/notify-multi.gs`：「套房管理通知」Apps Script 的完整內容（Email 通知＋每週租約到期提醒，所有客戶共用）。
