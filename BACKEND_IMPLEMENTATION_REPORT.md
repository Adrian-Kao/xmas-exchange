# Supabase 遷移實作與驗證

日期：2026-12-13（Asia/Taipei）。變更保留於本機工作區，未 commit、push 或部署；未變更現有 `.env.local`、543xx Supabase 堆疊或正式遠端資料庫。

## 完成內容

- 完成現有 Express／Colyseus 後端的 Supabase 持久化。保留自有訪客身分碼、前端服務介面及七種玩法，不改為 Supabase Auth。
- 新增 forward migration：房間內部 `lock_version`、原子建房與去重、活動／成員／筆畫／圖片提交狀態的單一交易。Node 內依房間排列，跨程序以列鎖與 CAS 防止覆蓋，失敗重讀並重新驗證規則。
- 移除長期活動快取，按資料庫快照執行遊戲規則；私人草稿亦受版本保護。跨程序以 750 ms 版本輪詢通知，仍只推送各成員可看的 DTO，排除過期的非同步推送。
- 圖片採不可覆寫路徑與 pending／committed／abandoned 狀態。提交與資源引用同交易；補償先檢查狀態，避免回應逾時後誤刪已提交圖片。提供預覽／執行兩種模式的過期上傳清理工具。
- RLS、明確 table grants、service-only `SECURITY INVOKER` RPC 與固定 search path。Storage 使用私密 bucket 及 restrictive policy，阻擋其他寬鬆 policy 意外公開活動圖片。
- SQLite 匯入以唯讀交易取得一致快照，先驗證所有身分、活動、筆畫、圖片參照及檔案。預設只預覽；明確 `--apply` 才寫入。資料庫整批原子匯入，內容 digest 支援重跑，拒絕覆寫已使用的房間；圖片用雜湊路徑並驗證重用內容。
- 新增隔離 Supabase 測試 wrapper：獨立 project ID／連接埠、清除繼承的目的設定、專屬執行鎖、私有 run ID guard。測試資料與 guard 不進入正式 migrations。首頁測試只啟動 Vite，不需要後端。
- 產生並接入 `server/database.types.ts`，Supabase client 使用資料表及 RPC 的 TypeScript 契約。更新 README、本機設定與遷移維護文件。

水晶球首頁、3D 模型與旋轉控制原始碼保留。遷移初版沒有修改玩法規則；後續 review 僅修正 `server/game/logic.ts` 的匿名貼標順序、公開欄位白名單與圖片版本驗證，七種玩法保留。審查細節與最新驗證見 [SUPABASE_REVIEW.md](SUPABASE_REVIEW.md)。

## 驗證結果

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

初版 UI 結果與首頁效能快照收錄於 `artifacts/supabase-migration/`；後續審查證據在 `artifacts/supabase-review/`，保留原有驗收證據。測試用 Docker 堆疊留在 56321／56322 供除錯，下次 suite 會重建資料。

## 邊界與後續操作

正式資料與遠端 migrations 尚未套用，等待本機程式審查；本次匯入驗證只用合成 SQLite fixture，沒有讀取或搬移正式使用者資料。開發環境請依 [設定文件](SUPABASE_MIGRATION.md) 選用 55321 堆疊並設定 server-only key，現有 `.env.local` 保留原值。

SQL 與 Storage 無法形成共同交易。一般上傳的過期暫存由 `npm run media:cleanup` 處理；未排程自動清理。若 legacy 匯入在檔案上傳後、DB 提交前中斷，私密物件會留待同一來源重跑；放棄匯入需人工核對引用後清理。匯入 JSON 單次上限 16 MiB，尚未自動分批。

資料庫跨程序一致性與個人狀態通知已測試；多主機 Colyseus routing、Redis presence／driver 與共享限流尚未配置。正式預設仍為單一 Node 程序。完整命令與限制見 [SUPABASE_MIGRATION.md](SUPABASE_MIGRATION.md)。
