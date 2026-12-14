# Vercel 與 Supabase 設定

Vercel 代管網頁及同源 API。遊戲規則執行在 [Vercel Node.js Function](https://vercel.com/docs/functions/runtimes/node-js)，沿用現有 TypeScript 與圖片處理程式。Supabase 負責交易、Storage、匿名裝置授權和即時通知。正式環境不需要自行常駐 Node、管理 WebSocket 伺服器或啟動容器。

## 資料庫和身分

1. 先核對 [SQL 版本](SUPABASE_MIGRATION.md)。如果已開啟 [Supabase GitHub 自動部署](https://supabase.com/docs/guides/deployment/branching/github-integration)，讓整合服務依序套用 migration，避免先在 SQL Editor 手動執行相同版本。建議先在獨立測試專案演練，升級前備份。
2. 採用手動部署時，已完成前三份的專案只執行 [20261214052747_private_room_signals.sql](supabase/migrations/20261214052747_private_room_signals.sql)。**只有全新空白專案**才用 `npm run supabase:sql` 產生 `.context/supabase-init.sql` 並執行整份。
3. 在 Supabase 的 Authentication 設定啟用 [Anonymous Sign-Ins](https://supabase.com/docs/guides/auth/auth-anonymous)。玩家仍使用原有暱稱與身分碼，首次進入有權限的房間時才建立匿名裝置工作階段。多人共用同一出口 IP 時請先檢查 Auth 的匿名註冊限額。
4. 在 [Realtime 設定](https://supabase.com/docs/guides/realtime/authorization) 確認可使用私有頻道。專用專案建議關閉 Allow public access。若與其他網站共用，先確認其他頻道用途。不要將含未揭曉內容的 `activities` 加入前端的資料表變動訂閱。

## 環境變數

從同一專案的 Connect 及 [API Keys](https://supabase.com/docs/guides/getting-started/api-keys) 取得下列值。開發使用 `.env.local`，Vercel 則在 Settings → Environment Variables 設定。範本見 [.env.example](.env.example)。

| 名稱 | 用途 |
|---|---|
| `SUPABASE_URL` | 伺服器使用的 `https://<project-ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | 僅供函式使用。舊版可用 `SUPABASE_SERVICE_ROLE_KEY` |
| `SUPABASE_MEDIA_BUCKET` | 私密圖片儲存區，預設為 `media` |
| `VITE_SUPABASE_URL` | 和 `SUPABASE_URL` 完全相同的雲端網址 |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | 該專案的 `sb_publishable_` 公開金鑰，用於匿名 Auth 及私有頻道 |

伺服器金鑰與資料庫密碼不得設定為 `VITE_*`。Vercel 使用同源 API，留空 `VITE_SERVER_URL`。更改瀏覽器變數後需重新建置。

## 本機與部署

```sh
npm ci
npm run supabase:check
npm run dev
```

需 Node.js 22.18 以上。開啟 [本機首頁](http://127.0.0.1:5173)。`supabase:check` 只讀檢查原有結構、Storage、授權表、共享限流 RPC、金鑰設定與匿名登入。若專案停用了 OpenAPI，須在 SQL Editor 另外核對 `backend_take_slot`。此檢查不會寫入資料或替代實機同步驗證。

Vercel 使用 [vercel.json](vercel.json) 的 Vite 建置、`dist` 和 [api/gift.ts](api/gift.ts)。以獨立 Supabase 專案供 Preview 使用。上線前驗收 `/api/healthz`、邀請連結重新整理、兩台裝置即時同步、非房主權限、畫板上傳、投影、搖手機和重連。健康檢查只表示 API 能啟動。

在升級完成前，本機預覽可暫用原有資料表與程序內限流。Vercel 與整合測試必須有新版 SQL。瀏覽器缺少正確的公開設定、網路阻擋 WebSocket 或匿名登入失敗時會顯示「定期同步中」，前景每兩秒查詢一次。正常私有頻道顯示「即時同步中」。

## 整合測試

水晶球 `npm test`、試玩 `npm run test:demo` 和單元測試 `npm run test:unit` 不需要雲端測試專案。瀏覽器測試初次使用請先執行 `npx playwright install chromium`。

`npm run test:server` 與 `npm run test:ui` 會建立真實房間與檔案。請使用獨立、空白且可丟棄的測試專案，或具備獨立網址、金鑰和資料庫的 [Supabase 分支](https://supabase.com/docs/guides/deployment/branching)。

1. 只在測試專案套用網站使用的四份 migration 並啟用匿名登入。已由分支套用的版本不必重複執行。
2. 在**測試專案**的 SQL Editor 另外執行一次 [enable-cloud-tests.sql](server/testing/enable-cloud-tests.sql)。這會啟用測試鎖，阻止未帶本輪測試識別碼的新增操作。請勿在日常使用或正式專案執行。
3. 複製 [.env.test.example](.env.test.example) 為 `.env.test.local`，填入 `TEST_SUPABASE_URL`、`TEST_SUPABASE_SECRET_KEY`、`TEST_SUPABASE_PUBLISHABLE_KEY` 與 `TEST_DATABASE_URL`。也可由 CI 注入同名變數。測試瀏覽器需使用公開金鑰。舊版伺服器可使用 `TEST_SUPABASE_SERVICE_ROLE_KEY`。
4. 從測試專案的 [Connect](https://supabase.com/docs/guides/database/connecting-to-postgres) 選 Session pooler 或 Direct connection，使用 5432 埠、`postgres` 資料庫，密碼要做 URL 編碼。保留原始主機與使用者名稱，移除連線字串中的查詢參數。程式強制驗證 TLS 憑證。若直連需要專案的根憑證，下載後將 `TEST_DATABASE_CA_FILE` 設為憑證檔路徑。
5. 先執行 `npm run test:server`，完成後再執行 `npm run test:ui`。兩者共用同一測試鎖。

測試程式會拒絕網站正在使用的專案、金鑰和非空白環境。它不會重設資料庫，結束後只清理自己建立的資料。測試被中斷時請見[隔離與復原說明](SUPABASE_MIGRATION.md#隔離測試)。
