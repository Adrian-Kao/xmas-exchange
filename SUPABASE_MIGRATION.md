# Supabase 遷移與維護

目前採 Express／Colyseus + Supabase PostgreSQL／Storage。七種玩法仍由 `server/game/logic.ts` 執行，前端繼續使用原本 HTTP 與 Colyseus 服務層；水晶球、旋轉、選取及場景模型未更動。審查另修正天堂地獄貼標的可推導性及願望池公開欄位白名單。暱稱與身分碼仍是自有訪客驗證，不使用 Supabase Auth。`service_role`／secret key 僅放在 Node 環境。

## 本機設定

需要 Node ≥22.18、Docker Desktop（Linux containers）。CLI 固定為 3.4.0，SDK 固定為 2.119.2，依 lockfile 安裝。

```sh
npm install
npm run supabase:start
npx supabase status
```

將 `.env.example` 複製為 `.env.local`，填入 status 顯示的本機 service-role key：

```dotenv
SUPABASE_URL=http://127.0.0.1:55321
SUPABASE_SERVICE_ROLE_KEY=<本機 server-only key>
SUPABASE_MEDIA_BUCKET=media
```

`npm run dev` 同時啟動前端 5173 與 Node 2567；正式 bundle 用 `npm run build`、`npm start`。僅開發首頁可用 `npm run dev:web`。停止本機 Supabase 用 `npm run supabase:stop`，預設保留本機資料，不要加刪除備份參數。

| 用途 | Supabase project ID | API / PostgreSQL / Studio |
|---|---|---|
| 開發 | `xmas-codex-dev-supabase` | 55321 / 55322 / 55323 |
| 自動測試，資料可丟棄 | `xmas-codex-tests` | 56321 / 56322 / 停用 Studio |
| 既有 543xx 堆疊 | 不自動修改 | 不 reset、不匯入、不清理 |

設定沒有變更使用者現有的 `.env.local`，也沒有連結或修改正式遠端專案。切換環境請自行選用上方新堆疊的 URL/key；不要把測試設定用於正式活動。

## SQL 升級

依序套用 `supabase/migrations/` 的 baseline 與 `atomic_persistence` migration。新堆疊 `supabase start` 會自動套用；既有且與本專案 migration history 相符的資料庫使用：

```sh
npx supabase migration up
```

上述指令預設使用本機。不要對有資料的開發／正式專案使用 `db reset`。若舊版本曾手動貼入 baseline SQL，先核對 migration history，勿直接重複套用或將其他版本的 schema 當成此 baseline。本次未自動進行遠端 migration。

新增 `lock_version` 與 media 狀態欄位皆為 forward migration；既有圖片會標成 `committed`。SQL RPC 用 `SECURITY INVOKER`、固定空 search path，明確撤銷 PUBLIC／anon／authenticated 的執行權。所有秘密資料表啟用 RLS，僅 service_role 存取。Storage bucket 為私密，另以 restrictive policy 阻擋 anon／authenticated 存取 `media`，即使目的專案原本有其他寬鬆政策也不會開放圖片。

## 交易與併發

`backend_commit_activity` 在同一 PostgreSQL 交易內鎖定房間、比較 `lock_version`、更新 JSONB、同步成員索引、儲存變更的筆畫，並提交圖片狀態。任何一步失敗整筆回滾。公開 `revision` 用於產品狀態，`lock_version` 用於所有持久化修改，兩者分開，避免私人草稿互相覆蓋。

Node 內依房間排列寫入；多個程序使用資料庫 CAS，最多重試 16 次，重新讀取最新資料後重跑同步且無外部副作用的遊戲 callback。玩家提供的願望／畫作 revision 仍需符合，不會因重試而忽略過期草稿。衝突耗盡回傳 `REVISION_CONFLICT`。同一建房 request ID 由交易 advisory lock 排序，房間、成員與去重紀錄同時提交；不同內容重用 ID 會拒絕。

移除長期房間快取，讀取使用資料庫快照。狀態廣播不讀取全部筆畫；需要筆畫的儲存、驗證或本人草稿讀取才載入。不同 Node 程序的已連線活動每 750 ms 輪詢版本，仍按每個人的權限產生 DTO，不廣播原始 aggregate。非預期的暫時讀取錯誤不會直接踢出玩家。

`backend_list_rooms` 在單一快照 join 成員索引與活動，於 SQL 端套用篩選、游標與筆數上限；不再先讀全部 memberships 再逐一讀活動，因此不受 Data API 的 1,000 列上限截斷。此函式同樣只開放 service_role，前端仍呼叫原有 `get_my_rooms`。

正式預設仍為單一 Colyseus 程序。資料庫多寫入者一致性已測試；跨主機 WebSocket 路由、Colyseus Redis presence／driver、共享限流尚未配置。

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

```sh
npm run test:server
npm run test:ui
npm test
npm run typecheck
npm run lint
npm run build
```

前兩個指令使用 `.context/supabase-tests/` 專用設定，清除繼承的 SUPABASE／VITE／PG／DATABASE 目的設定，不讀 `.env.local`。每次 CLI 呼叫先核對 project ID／固定 ports，拒絕測試目錄的 dotenv／替代 config 覆寫；檢查 status 的 loopback URL 與固定連接埠後，只重設 `xmas-codex-tests`。保持 CLI 3.4 的傳統穩定堆疊，不使用僅支援實驗後端的 `--stack`。

測試開始前會從 PostgreSQL 的私有 `xmas_test.guard` 與僅 service_role 可呼叫的 HTTP RPC `xmas_test_run_id` 比對相同 run ID；測試模式的 Node server 啟動時也會檢查。測試專用 RPC 不進入正式 migration 或產生的正式 Database 型別。這能拒絕 API 與 SQL 指向不同資料庫的情況。

guard 也限制 URL 的協定與完整路徑，拒絕 query／fragment：PostgreSQL 連線字串中的 `?host=...` 可以覆蓋 authority，不能只看 URL.hostname 就認定是本機。

系統暫存目錄的 `xmas-codex-tests.suite.lock` 由所有 checkout 共用，阻止 server／UI suite 同時 reset 共用 Docker project。取消測試會終止本次子程序樹後才釋放鎖；runner 若被強制中止，殘留鎖不會自動被竊取。遇到 stale lock 請先確認該次測試的子伺服器已停止，再刪除錯誤訊息列出的確切鎖檔。不要刪除正在使用的鎖。

每次 suite 從零重播 migrations，fixtures 使用獨立 UUID；雙伺服器測試刻意共享這個隔離資料庫。SQLite 匯入測試只用暫存合成來源。所有 fixture 與 test guard 都不放在正式 migrations。保留堆疊可除錯，下次執行會重設。停止測試堆疊可用 `npx supabase stop --workdir .context/supabase-tests`。

可設定 `TEST_ARTIFACT_DIR` 指定 UI JSON 與截圖的輸出目錄；本輪 review 使用 `artifacts/supabase-review/`，不覆寫初版驗收證據。

資料庫檢查：

```sh
npx supabase db advisors --workdir .context/supabase-tests --type security --fail-on error
npx supabase db lint --workdir .context/supabase-tests --schema public --fail-on error
npx supabase gen types --workdir .context/supabase-tests --schema public
```

Supabase 權限設計依官方 [Database functions](https://supabase.com/docs/guides/database/functions) 與 [Storage access control](https://supabase.com/docs/guides/storage/security/access-control) 文件；這裡的 service-only RPC 是 Node 內部 API，不能直接開給瀏覽器。

