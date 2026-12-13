# Supabase 遷移 Code Review

日期：2026-12-13（Asia/Taipei）。審查對象為本機未提交的 Supabase 遷移，涵蓋 SQL、Node 持久化／HTTP／Colyseus、匿名 DTO、SQLite 匯入及測試工具。以下問題已在程式中修正；不推送 GitHub、不操作正式遠端資料庫。

## 發現與修正

| 等級 | 問題與觸發條件 | 修正位置與行為 |
|---|---|---|
| P1 | 天堂地獄鎖定時依公開 member ID 排序分配 H01／D01，玩家能由公開名單推回提供者。這是審查時發現的既有匿名性缺口。 | [logic.ts](server/game/logic.ts#L221)：各類禮物獨立隨機排列提供者，再配對收禮者。仍保證禁止自抽、每人各一份及重抽結果固定。 |
| P1 | 所有 checkout 共用同一 Docker project／ports，原本的鎖卻各自在 checkout 目錄；兩個工作區可同時 reset 對方正在測試的資料。 | [suiteLock.ts](server/testing/suiteLock.ts)：系統暫存目錄共用原子鎖，取消時處理本次程序樹；異常殘留鎖不自動搶走。無效 suite 參數在取得鎖與 CLI 操作前拒絕。 |
| P1 | 願望池直接回傳整個 item，匯入來源的額外 owner／answer 欄位會外洩；匯入也只檢查圖片 member 存在，未確認該成員就是資源擁有者，可把私密圖片授權給同房間錯誤成員。 | [logic.ts](server/game/logic.ts#L491) 改為公開欄位白名單。[import-legacy.mjs](scripts/import-legacy.mjs) 驗證每個目前圖片引用的 activity／member／resource／purpose，矛盾資料在目的端寫入前拒絕。未引用的舊檔保留既有讀取限制。 |
| P2 | 測試 guard 只驗證 SQL marker，未證明 API 指向同一資料庫；也沒有拒絕 API 子路徑或 PostgreSQL URL 的 query override。`pg-connection-string` 的 `?host=...` 可覆蓋 URL authority host。 | [guard.ts](server/tests/guard.ts)：檢查協定、完整 base path／DB 名稱、拒絕 query／fragment，透過 service-only 測試 RPC 與 SQL 比對同一 run ID。測試模式的 Node server 啟動也驗證。CLI 前另核對 project／ports 並拒絕 dotenv／替代 config 覆寫。 |
| P2 | 畫作與商品圖上傳可省略 revision，導致舊 PNG 在另一裝置更新草稿後仍能綁到新版本。 | [logic.ts](server/game/logic.ts#L704)：兩類版本化資源必須帶有效 revision；原有提交時版本檢查與資料庫 CAS 一併保留。gift-image 不套用願望版本。 |
| P2 | Storage 上傳回應逾時／失敗時立即刪除 metadata；若物件稍後成功，會變成清理工具找不到的孤兒檔案。 | [http.ts](server/http.ts#L115)：只有確認上傳完成後的提交失敗才立即補償；不確定上傳結果時保留到期 pending 紀錄，供後續清理。已提交圖片仍由交易鎖保護。 |
| P2 | 房間列表先讀全部 memberships，遭 Data API 1,000 列上限截斷；逐房讀 JSON 也不共用同一快照。 | 新增 [review migration](supabase/migrations/20261213111201_review_consistency_guards.sql)：`backend_list_rooms` 在單一 SQL 快照內 join、篩選及 keyset 分頁，只回傳列表 DTO、只授權 service_role。同步更新產生的 Database 型別。 |

## 交易與權限檢查

保留活動交易的列鎖與獨立 `lock_version`。讀取快照與寫入之間若有其他程序提交，CAS 失敗會重讀並重新驗證人數、phase、呼叫者資格及使用者 revision；不會把失敗交易的隨機配對回傳給使用者。房間、成員索引、筆畫與圖片狀態的寫入仍在同一 PostgreSQL 交易，建房與 request ledger 亦同。

回歸測試實際觸發 UPDATE 後的 FK 失敗及筆畫寫入後的 media 失敗，確認整筆回滾；涵蓋跨伺服器最後名額、同一草稿競爭、不同玩家同時儲存、建房去重、抽籤／揭曉重送與 Node 重啟恢復。不存在以公開 room revision 代替私人草稿版本的情況。

`anon`／`authenticated` 仍無秘密資料表或任何 `backend_*` RPC 的存取權，新增列表函式也包含在權限斷言中。Storage restrictive policy 在另外存在寬鬆 policy 時仍拒絕活動圖片下載。前端不持有 service-role key，正式結果仍由後端產生；一般玩家與房主只能取得各自有權限的 DTO。

## 驗證

| 指令／檢查 | 結果 |
|---|---|
| `npm run test:server` | 36／36 通過；包含既有七種玩法及新增 review 回歸 |
| `npm run test:ui` | 8／8 通過；包含實際貼標、重連、匿名圖片、手機畫板與揭曉 |
| `npm run typecheck`、`npm run lint` | 通過 |
| `npm run build` | 通過；既有 Three.js chunk 大小提示仍在 |
| Supabase security advisors、public schema lint | 無問題／無 schema errors |
| `git diff -- src` | 空；本輪沒有修改水晶球或其他前端產品程式 |

本輪先以新增測試重現問題，再修正重跑。禮物編號測試固定熵來源，避免機率式斷言；遲到上傳測試模擬丟失回應後再完成 Storage 寫入；分頁測試插入超過 1,000 間同身分活動；匯入測試確認錯誤圖片擁有者在任何目的端資料寫入前失敗。隔離測試涵蓋 URL 覆寫、API／SQL marker 不同、不同 checkout 共用鎖、crash 殘留鎖與 CLI dotenv 覆寫。

原始結果在 [server-results.txt](artifacts/supabase-review/server-results.txt)、[UI JSON](artifacts/supabase-review/ui-results.json)，截圖也放在 `artifacts/supabase-review/`。先前 22 項首頁 3D 驗證保留於遷移初版報告；本輪集中驗證後端與介面，未重跑 3D 效能量測。

## 保留邊界

- 新的隨機貼標適用於之後鎖定的房間。**既有已鎖定／已分發實體標籤的房間不會自動改號**，以免破壞遊戲進度；若需要消除舊排序的推導風險，需重新建房或協調重新貼標。正式資料此次未被讀取或改寫。
- SQL 與 Storage 仍以提交／補償協調，沒有跨服務分散式原子交易。到期清理需執行維護工具；未加入排程。更換過的已提交舊圖與失敗 legacy 匯入暫存，依原文件核對後清理。
- 正式部署仍以單一 Colyseus 程序為預設，Redis presence、跨主機路由及共享限流未配置。資料庫跨程序一致性測試不能視為整套多主機部署驗收。
- 現有 `.env.local`、正式遠端 Supabase、原有 543xx 堆疊及水晶球視覺均保持原狀；全部程式變更留在本機待審，未 commit／push。
