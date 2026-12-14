# Supabase 遷移實作與驗證

## 2026-12-14 移除 Colyseus，改用 Vercel 與 Supabase

本次已完成程式遷移及隔離驗證。未部署 Vercel、修改現有雲端資料或推送 GitHub。以下為本次驗證結果，後段保留早期版本的紀錄。

- Vercel 提供網頁與同源 [Node.js Function](api/gift.ts)。沿用 TypeScript 遊戲規則、身分碼及圖片驗證，七種玩法的抽籤、配對和揭曉仍由後端決定。移除原有遊戲伺服器與 SDK 依賴。正式部署不需要自行管理常駐程序。
- Supabase 儲存房間進度、筆畫和私密圖片。交易以資料庫版本控制併發修改，加入與上傳限流可跨多個函式執行個體共用。
- Supabase Auth 匿名工作階段只授權裝置訂閱。私有頻道通知只含空物件，玩家與投影畫面各自向 API 取回有權查看的內容。重連、返回前景及訂閱成功時會補讀。頻道不可用時前景每兩秒補讀，並顯示「定期同步中」。

| 本次檢查 | 結果與範圍 |
|---|---|
| 單元測試 | 14／14 通過，包含通知重連、遊戲規則與測試環境隔離 |
| Playwright 房間及試玩 | 16／16 通過，涵蓋七種玩法、開關信件、模擬搖手機、50 人掛件、多人同步與投影、跨裝置恢復、匿名商品連結、PNG 畫板和離線期間被移除成員的權限更新 |
| Playwright 水晶球重點回歸 | 6／6 通過，涵蓋七種物件、遮擋、視角鎖定、拖曳與點選區分、觸控及鍵盤 |
| 函式與 API | 使用 Vercel Node 建置器本機打包，啟動產物並驗證路由、私有回應、重複建房、最後名額、草稿衝突、房主與投影權限、限流 |
| 資料庫 | 在暫存 PGlite 執行四份 migration。驗證交易回滾不發通知、通知內容、訂閱資格、非成員與用戶端寫入限制、去重及版本衝突 |
| 建置 | TypeScript、ESLint、Vite 正式建置及 Git 差異格式檢查通過。使用目前設定與模擬雲端公開設定分別建置，均確認瀏覽器程式碼不含伺服器金鑰與舊本機連線資訊。原有 Three.js 檔案仍有大於 500 kB 的建置提示 |

上述房間與 API 驗證使用隔離的 PostgreSQL 測試資料、實際前後端程式及本機模擬的 Auth、PostgREST、Realtime 與 Storage。沒有量測真實雲端延遲、驗證實體手機感測器或在 Vercel 線上環境執行測試。未設定獨立雲端測試專案，正式的 `test:server` 和 `test:ui` 均由隔離檢查在連線前停止。

**上線前待辦**　現有 Supabase 專案的唯讀檢查通過原有資料表、讀取 RPC 及私密 Storage。仍缺少 `room_listeners` 與 `backend_take_slot`，匿名登入尚未啟用，瀏覽器設定仍指向舊環境。請依[雲端設定](BACKEND_SETUP.md)先在獨立測試專案驗證，既有專案只須套用[新增的 migration](supabase/migrations/20261214052747_private_room_signals.sql)，啟用匿名登入並設定同專案網址與公開金鑰，再建置部署、驗證真實裝置同步。

## 2026-12-14 早期雲端連線紀錄

- 既有雲端專案的 7 張表、2 個唯讀 RPC 及私密 Storage 檢查通過。另以隨機無效身分碼經由 Express 查詢，確認收到預期的 401。未建立玩家、房間或物件。
- 11 項單元測試、4 項試玩 UI 測試及 5 項水晶球操作回歸通過。型別檢查、ESLint、正式建置與 Node 啟動通過。建置仍提示 Three.js 檔案大於 500 kB。
- 在暫存 PostgreSQL 執行三份 migration 和測試隔離 SQL，驗證建房去重、版本衝突、回滾、測試鎖與依照測試識別碼清理。這次 SQL 驗證使用模擬的 API 和 Storage 回應。
- 目前無獨立雲端測試專案設定，`test:server` 和 `test:ui` 均在連線前停止。完整雲端寫入、併發和多人操作仍待驗證。

## 2026-12-13 遷移初版

- 完成當時 HTTP 與即時房間後端的 Supabase 持久化。保留自有訪客身分碼、前端服務介面及七種玩法。
- 新增 forward migration：房間內部 `lock_version`、原子建房與去重、活動／成員／筆畫／圖片提交狀態的單一交易。Node 內依房間排列，跨程序以列鎖與 CAS 防止覆蓋，失敗重讀並重新驗證規則。
- 移除長期活動快取，按資料庫快照執行遊戲規則；私人草稿亦受版本保護。跨程序以 750 ms 版本輪詢通知，仍只推送各成員可看的 DTO，排除過期的非同步推送。
- 圖片採不可覆寫路徑與 pending／committed／abandoned 狀態。提交與資源引用同交易；補償先檢查狀態，避免回應逾時後誤刪已提交圖片。提供預覽／執行兩種模式的過期上傳清理工具。
- RLS、明確 table grants、service-only `SECURITY INVOKER` RPC 與固定 search path。Storage 使用私密 bucket 及 restrictive policy，阻擋其他寬鬆 policy 意外公開活動圖片。
- SQLite 匯入以唯讀交易取得一致快照，先驗證所有身分、活動、筆畫、圖片參照及檔案。預設只預覽；明確 `--apply` 才寫入。資料庫整批原子匯入，內容 digest 支援重跑，拒絕覆寫已使用的房間；圖片用雜湊路徑並驗證重用內容。
- 新增隔離 Supabase 測試 wrapper：獨立專案、清除繼承的目的設定、專屬執行鎖、私有 run ID guard。測試資料與 guard 不進入正式 migrations。首頁測試只啟動 Vite，不需要後端。
- 產生並接入 `server/database.types.ts`，Supabase client 使用資料表及 RPC 的 TypeScript 契約。更新 README、本機設定與遷移維護文件。

水晶球首頁、3D 模型與旋轉控制原始碼保留。遷移初版沒有修改玩法規則；後續 review 僅修正 `server/game/logic.ts` 的匿名貼標順序、公開欄位白名單與圖片版本驗證，七種玩法保留。審查細節與最新驗證見 [SUPABASE_REVIEW.md](SUPABASE_REVIEW.md)。

## 2026-12-13 初版驗證結果

| 檢查 | 結果 |
|---|---|
| `npm run test:server` | 初版 25／25；後續新增 review 回歸測試，最新結果見審查報告 |
| `npm run test:ui` | 8／8 通過；獨立瀏覽器及手機 viewport |
| 首頁 `npm test`（既有硬體 GPU 選項） | 22／22 通過 |
| `npm run typecheck` | 通過，包含前後端及生成的資料庫型別 |
| `npm run lint` | 通過；排除工具產生的 `.github/modernize/.runtime`，未改動該工具 |
| `npm run build` | 通過；保留既有 Three.js 大型 chunk 提示 |
| Supabase `db advisors --type security` | 無問題 |
| Supabase `db lint --schema public` | 無 schema errors |

後端 25 項包含：既有七種玩法流程；12 個跨伺服器相同建房請求只產生一間房；競爭最後一個名額；相同願望版本僅一個成功、不同成員草稿都保留；成員／筆畫／圖片提交任一步失敗整筆回滾；去重紀錄失敗沒有孤兒房間；跨程序狀態通知；重抽與同時揭曉結果穩定；同時上傳圖片的補償；實際清理 CLI 預覽不修改、執行才刪除；anon／authenticated 無法存取秘密資料或 RPC；寬鬆 Storage policy 下仍不能下載活動圖片；Node 重啟後身分、列表與私人草稿恢復；匯入重跑、缺檔、目的衝突及整批 SQL 回滾；測試 guard 拒絕遠端、開發目的端、缺失或過期 run ID。

介面測試涵蓋建立／加入、多人成員同步、斷線重連、七種玩法表單、手機 Canvas、Undo／Redo、JSON autosave、跨裝置恢復、revision conflict、真實 PNG、匿名商品圖片權限與揭曉歷史。首頁 22 項包含旋轉、慣性、七種 mesh／標籤、遮擋、放大構圖、手機觸控、context loss 與 reduced motion。

首頁測試使用既有 `SNOW_GLOBE_HARDWARE_GPU=1` 選項，實際 renderer 為 Intel Iris Xe／ANGLE D3D11。本次取樣 106 幀，平均約 60.0 FPS、P95 16.7 ms，82 draw calls／129,460 triangles；僅為此機器的回歸取樣，不代表所有裝置效能。初次同時跑資料庫與軟體 GPU 測試時，可用記憶體降至約 0.5 GiB 並發生逾時；改為依序執行及使用硬體 GPU 後完整通過，沒有調降畫質或放寬斷言。

初版 UI 結果與首頁效能快照收錄於 `artifacts/supabase-migration/`；後續審查證據在 `artifacts/supabase-review/`，保留原有驗收證據。

## 邊界與後續操作

遷移初版的匯入驗證只用合成 SQLite fixture，沒有搬移正式使用者資料。目前開發環境請依[設定文件](BACKEND_SETUP.md)填入雲端專案網址與伺服器金鑰。

SQL 與 Storage 無法形成共同交易。一般上傳的過期暫存由 `npm run media:cleanup` 處理；未排程自動清理。若 legacy 匯入在檔案上傳後、DB 提交前中斷，私密物件會留待同一來源重跑；放棄匯入需人工核對引用後清理。匯入 JSON 單次上限 16 MiB，尚未自動分批。

初版報告涵蓋當時的跨程序一致性與通知驗收。目前部署步驟和限制見[雲端設定](BACKEND_SETUP.md)。
