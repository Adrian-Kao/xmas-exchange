# Supabase 遷移與維護

目前採 Vercel Functions、Supabase PostgreSQL、私密 Storage、Auth 與 Realtime。七種玩法仍由 `server/game/logic.ts` 執行。既有暱稱、身分碼與玩家 ID 仍可使用，Supabase 匿名登入負責授權裝置接收房間通知。

## 雲端設定與 SQL 升級

依照[後端設定](BACKEND_SETUP.md)準備 Supabase Cloud 專案、伺服器金鑰與 Node 服務。瀏覽器只使用公開金鑰接收通知，伺服器金鑰只在函式內使用。開發、正式啟動、舊資料匯入與圖片清理共用 [server/supabase.ts](server/supabase.ts) 的連線驗證。啟動網站不會建立資料表或搬移資料。

使用 Supabase GitHub 自動部署時，由整合服務套用版本並記錄進度。若選擇手動初始化全新空白專案，可執行 `npm run supabase:sql`，審核 `.context/supabase-init.sql` 後在該專案 SQL Editor 執行一次。產生器會按檔名排序並以一筆交易包住下列正式 SQL，不包含測試專用設定。

| 版本 | 內容 |
|---|---|
| [20261213000000](supabase/migrations/20261213000000_supabase_backend.sql) | 身分、房間、筆畫、圖片、請求紀錄及私密 bucket |
| [20261213095805](supabase/migrations/20261213095805_atomic_persistence.sql) | 交易、版本檢查、權限、圖片狀態及舊資料匯入 |
| [20261213111201](supabase/migrations/20261213111201_review_consistency_guards.sql) | 成員房間清單與游標分頁 RPC |
| [20261214052747](supabase/migrations/20261214052747_private_room_signals.sql) | 裝置授權、私有廣播、成員權限與共享限流 |

既有專案請先備份，在 SQL Editor 核對已套用版本及實際結構，只依序執行尚未套用的 SQL。使用 SQL Editor 時請另外記錄套用版本。不要將整份初始化 SQL 重複貼入。完成後執行 `npm run supabase:check` 驗證連線。這項只讀檢查不涵蓋所有寫入權限與交易。

若已手動執行第四份，Supabase Preview 又在相同版本回報 `room_listeners already exists`（42P07），請以包含修正的版本重新部署。該份 SQL 可在相同結構上重跑，保留既有授權和限流紀錄，只更新本專案的政策、函式和觸發器。無須刪表、重設資料庫或重跑前三份 SQL。

新增 `lock_version` 與 media 狀態欄位皆為 forward migration；既有圖片會標成 `committed`。SQL RPC 用 `SECURITY INVOKER`、固定空 search path，明確撤銷 PUBLIC／anon／authenticated 的執行權。所有秘密資料表啟用 RLS，僅 service_role 存取。Storage bucket 為私密，另以 restrictive policy 阻擋 anon／authenticated 存取 `media`，即使目的專案原本有其他寬鬆政策也不會開放圖片。

## 交易與併發

`backend_commit_activity` 在同一 PostgreSQL 交易內鎖定房間、比較 `lock_version`、更新 JSONB、同步成員索引、儲存變更的筆畫，並提交圖片狀態。任何一步失敗整筆回滾。公開 `revision` 用於產品狀態，`lock_version` 用於所有持久化修改，兩者分開，避免私人草稿互相覆蓋。

Node 內依房間排列寫入；多個程序使用資料庫 CAS，最多重試 16 次，重新讀取最新資料後重跑同步且無外部副作用的遊戲 callback。玩家提供的願望／畫作 revision 仍需符合，不會因重試而忽略過期草稿。衝突耗盡回傳 `REVISION_CONFLICT`。同一建房 request ID 由交易 advisory lock 排序，房間、成員與去重紀錄同時提交；不同內容重用 ID 會拒絕。

[私有廣播](https://supabase.com/docs/guides/realtime/broadcast) 在房間版本更新的交易內發出。通知只有 `changed` 事件及空物件，不傳送房間 JSON。交易失敗不會發布該次更新。每個裝置先以身分碼通過 API 成員檢查，再以 Supabase Auth 驗證的使用者 ID 綁定 `room_listeners`。資料表 RLS 只開放讀取本人有效授權的活動 ID。成員被移除時外鍵連動刪除授權。訂閱期間每小時續期，授權兩小時到期。

玩家與投影分開讀取 `get_room_state` 和 `get_stage_view`。每次 API 操作都重新驗證身分和權限，投影路由只允許取得公開舞台。通知中斷時網頁定期讀取，重新訂閱時會補讀一次。

`backend_list_rooms` 在單一快照 join 成員索引與活動，於 SQL 端套用篩選、游標與筆數上限；不再先讀全部 memberships 再逐一讀活動，因此不受 Data API 的 1,000 列上限截斷。此函式同樣只開放 service_role，前端仍呼叫原有 `get_my_rooms`。

加入房間與上傳由 `backend_take_slot` 在資料庫內按玩家與操作鎖定一行，分別限制每分鐘 20 次、每小時 30 次。函式實例不需共用程序記憶體。

## 舊 SQLite 資料匯入

先停止 SQLite 版本寫入並備份 `data/giftexchange.db`（若存在 WAL，使用 SQLite backup 或關閉寫入程式後取得一致副本）及整個 `data/media/`。程式以唯讀方式開啟來源，不刪除或改寫它。

```sh
npm run migrate:supabase             # 預覽、完整來源驗證，不呼叫目的端 API
npm run migrate:supabase -- --apply  # 明確執行；目的端由 .env.local 的 server 設定決定
```

可用 `SQLITE_PATH`／`SQLITE_MEDIA_DIR` 指定備份來源。來源缺檔、無效 JSON、缺失身分／圖片參照、不安全路徑，或目前圖片引用的房間／擁有者／資源／用途不一致，都會在任何目的端寫入之前失敗。成員索引由活動的 active members 重建。身分 token 雜湊保留，因此原本的身分碼仍可恢復。

圖片先以包含 SHA-256 的 `legacy/<asset-id>/<hash>.<ext>` 路徑不可覆寫上傳；重跑遇到同名物件會下載比對內容。所有關聯資料與匯入 digest receipt 在單一 SQL 交易提交。相同來源重跑只讀取 receipt，不覆蓋後來的遊戲進度；更改過的來源若碰到既有房間會拒絕。不同身分 token 雜湊不能覆蓋目的身分。

資料庫與物件儲存無法共用交易。匯入若在上傳圖片後、資料庫提交前中斷，會留下私密 `legacy/` 物件；保留原備份並重跑同一來源可續用。**不要盲目刪除該前綴**，可能已被成功匯入引用。若放棄匯入，需人工核對 receipt、media.file 與物件清單再清理。單次 JSON 匯入上限 16 MiB，大型舊資料須先設計分批匯出，不會自動拆開破壞交易邊界。

## 圖片上傳與補償

HTTP 層保留既有解碼／尺寸／非空畫作／EXIF 清理驗證。畫作與願望池商品圖必須提供有效 revision；gift-image 不使用願望版本。先建立一小時到期的 `pending` metadata，使用不可覆寫的 UUID 路徑上傳，最後在活動交易內確認資源擁有者與引用並標成 `committed`。讀取只接受 committed 且仍被正確資源引用的圖片。

失敗時 `backend_abandon_media` 先按與提交相同的鎖定順序檢查狀態；已提交的圖片永不因補償被刪除。因此即使 SQL 已成功、HTTP 回應逾時，也不會破壞進度。確認可清理後才透過 Storage API 刪檔，不直接修改 `storage.objects`。

只有確認 Storage 上傳完成後發生的提交失敗才立即補償。若上傳本身回應不明確，metadata 保留 pending 至到期，避免稍後才成功的物件變成無紀錄可清理的檔案。這仍是跨服務的補償機制，不代表 SQL 與 Storage 形成分散式原子交易。

```sh
npm run media:cleanup              # 預覽已過期 pending／abandoned，最多 100 筆
npm run media:cleanup -- --apply   # 清理後可重複執行
```

程序中斷留下的暫存檔由此工具處理；尚未配置排程。已提交但後來被替換的舊圖片及匯入暫存物件不在這個清理器範圍，避免錯刪歷史資料。

## 隔離測試

依照[整合測試設定](BACKEND_SETUP.md#整合測試)建立專用環境。測試流程不建立雲端專案，不在測試啟動時套用正式 migration。

- [cloud.ts](server/testing/cloud.ts) 只從 `.env.test.local` 或明確的 `TEST_*` 變數取得測試目標。一般環境中的網址和金鑰只用於排除網站專案。測試前清除子程序繼承的 Supabase、Vite、PostgreSQL 與匯入來源設定，拒絕 URL 路徑、查詢覆寫與未經驗證的 TLS。
- [cloudRun.ts](server/testing/cloudRun.ts) 在任何寫入前透過 PostgreSQL 與僅限伺服器的 RPC 比對同一測試專案識別碼，確認資料庫和 `media` 為空後才以條件更新取得本輪鎖。測試程式、Node 子程序與匯入／清理工具會驗證本輪識別碼。
- [測試專用 SQL](server/testing/enable-cloud-tests.sql) 追蹤本輪新增的玩家、房間及匯入收據。結束後透過 Storage API 移除本輪房間引用的物件，再依追蹤的主鍵清除資料。成員、筆畫、圖片紀錄與請求由外鍵連動清除。只有本輪開始後建立、且透過測試 API 綁定的匿名 Auth 身分才會由管理 API 清理。找不到所屬測試輪次的物件會保留並阻擋下一次執行。
- 同一主機的多個工作區共用暫存目錄下的 `xmas-codex-tests.suite.lock`，不同機器另由資料庫的 `xmas_test.guard.run_id` 防止同時使用。若程序異常中斷，先確認所有子程序已停止，再移除該次遺留的本機鎖檔。若雲端還有鎖或資料，請先保留紀錄供檢查，改用新的空白測試分支，勿直接清空資料表或共用儲存區。

可設定 `TEST_ARTIFACT_DIR` 指定 UI 測試結果與截圖目錄。日常指令見 [README](README.md#測試)。

Supabase 權限設計依官方 [Database functions](https://supabase.com/docs/guides/database/functions) 與 [Storage access control](https://supabase.com/docs/guides/storage/security/access-control) 文件；這裡的 service-only RPC 是 Node 內部 API，不能直接開給瀏覽器。

