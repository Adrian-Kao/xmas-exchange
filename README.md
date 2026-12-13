# GiftExchange · 3D Snow Globe

可旋轉的聖誕微縮村首頁。七種交換禮物玩法都是位於同一座 3D 村落中的實體物件，沿完整圓周分布；初始只顯示天堂地獄、注音猜謎及你畫我猜，其餘玩法必須旋轉發現。

首頁目前採置中水晶球與房間入口，已依後續需求移除左側文案、左右控制列、頁尾及點擊開啟的玩法介紹。下方效能報告記錄的是最佳化當時的版本；本次介面調整保留相同的 3D 模型、旋轉控制與遮擋判定。

點選玩法物件、名稱或「玩法一覽」會鎖定視角，以最短角度轉到正面並平滑拉近鏡頭。放大依實際物件範圍與 viewport 比例構圖，使用真正 3D 相機並保留精確遮擋。拖曳、方向鍵、Esc、點擊空白處或「返回全景」可解除鎖定；不開啟介紹卡片。

## 旋轉效能更新

保留原有模型、玻璃 shader、材質、光照、版面與 DPR 上限。新增精確 BVH 三角形選取、拖曳中略過原本已隱藏的標籤遮擋工作、每幀至多一次／最高 30 Hz 的 hover 查詢，以及靜態矩陣快取。控制採拖曳 damping 30、放手 damping 11，搭配有界慣性 impulse、35 ms 速度濾波與過期輸入保護。

手動 A/B 可加上 `?rotation=legacy` 或 `?rotation=antigravity`，預設為 `responsive`。`?cpu=legacy` 僅用於重現未加速的 CPU 路徑。這些參數不改變場景美術；不需要 WebGPU。

新的完整比較見 [ROTATION_OPTIMIZATION_REPORT.md](ROTATION_OPTIMIZATION_REPORT.md)，原始樣本、五輪數據與前後截圖位於 `artifacts/rotation-optimization/`。原本 `artifacts/` 根目錄及旋轉最佳化的驗收證據保留不覆寫；現在 `npm test` 的截圖與效能回歸資料寫入 `artifacts/homepage-layout/regression/`，正式版 smoke test 寫入 `artifacts/homepage-layout/production/`。

### 重跑正式版 benchmark

```sh
npm run build -- --mode benchmark --outDir .context/rotation/final-dist
npm run preview -- --outDir .context/rotation/final-dist --port 4177 --bypass-lock
```

另開終端機：

```sh
npm run benchmark -- --url=http://127.0.0.1:4177 --out=artifacts/rotation-optimization/local-retest.json --label=local-retest --trials=5
```

`--dpr=2` 重測高 DPR；`--scenarios=drag,swipe,reverse` 僅執行控制情境。benchmark 使用真實 CDP pointer/touch 輸入，收集每輪原始 frame interval、CPU 分段、有效時的非同步 GPU timestamp queries、輸入軌跡及追蹤誤差。Windows 測試瀏覽器使用硬體 ANGLE D3D11，輸出包含實際 renderer。硬體不可用時應依輸出的 GPU 字串判讀。

只有明確的 `--mode benchmark` 建置會啟用 `window.__GLOBE_BENCH__`，一般正式建置不包含全域診斷入口。`ablation=labels-off`／`ablation=bvh` 亦僅供 benchmark build 隔離瓶頸；正常預設畫面保留雪花、玻璃與陰影。`benchmark:visual` 比較既存 before/after 四角度 PNG，不修改圖片。

## 啟動

需要 Node.js 22.18 以上（本機使用 24）、Docker Desktop，以及本機 Supabase。完整設定與舊資料匯入見 [SUPABASE_MIGRATION.md](SUPABASE_MIGRATION.md)。

```sh
npm install
npm run supabase:start
# 複製 .env.example 為 .env.local，填入本機 URL 與 server-only key
# npx supabase status 可查閱本機資訊；不要把 secret key 放進 VITE_*。
npm run dev
```

`npm run dev` 會同時啟動遊戲伺服器（http://127.0.0.1:2567）與前端（http://127.0.0.1:5173/），打開 5173 即可使用。按 Ctrl+C 一起關閉。

正式模式（一個程式同時提供網頁、API 與即時房間）：

```sh
npm run build
npm start          # http://127.0.0.1:2567
```

開發 Supabase 專案為 `xmas-codex-dev-supabase`，API 使用 55321、資料庫使用 55322、Studio 使用 55323，與原有 543xx 專案分開。房間、身分碼雜湊、筆畫與歷史存於 PostgreSQL，圖片存於私密 Storage bucket。`data/` 只供舊 SQLite 匯入，不再是執行時資料來源；刪除它不會清空 Supabase。

只開發 3D 首頁可用 `npm run dev:web`，不需要啟動後端。既有 Supabase 資料庫升級請使用 `npx supabase migration up`，不要用 `db reset`。本次修改不會自動操作遠端專案。

## 回房、任務信與開箱

首頁選「直接試玩」可用四位範例玩家體驗任務信或扭蛋和叫號，不需登入，也不會儲存進度。

選「回到房間」會進入「我的聖誕樹林」。每間你已加入且仍進行中的房間都有一棵掛著星星的樹，只有一間時也會顯示樹林。樹上的吊飾對應參加者。點樹或名牌即可回房。已完成的房間在「我的活動」裡。換裝置時，從「回到房間」選擇「以身分碼恢復」，驗證後會直接回到樹林。

- 拖曳可在雪地移動，雙指或滾輪可縮放。點選場景後也能用方向鍵或 WASD 移動，Q、E 轉向。按準星回到森林入口。
- 右上角清單可以定位聖誕樹或直接進房。沒有 WebGL 2 時會自動顯示清單。
- 房主在創建房間時填寫「聖誕樹名稱」，鎖定名單前還能從「房間設定」修改。樹名沿用原本的活動名稱欄位，舊房間保留原名。

1. 房主建立房間時指定開箱日期，再透過邀請碼、連結或 QR Code 邀請朋友。每個人加入後都有自己的聖誕樹吊飾。可用手指、滑鼠或左右鍵旋轉樹，也能展開完整名單。
2. 房主鎖定名單後，注音、Emoji、關鍵字、你畫我猜與匿名願望池只需提交對應的線索、畫作或商品。小天使可選擇是否事先收集喜好。收到所有線索後，房主寄出任務信。沒有收集喜好的小天使房間會直接寄信。新信會在聖誕紅的全螢幕畫面送達，送禮人拆信查看對象與線索，無須填寫答案或猜測。點「收起信件」回房，隨時可按「再讀任務信」。已讀的信在重新進房時會保持收起，開始開箱後畫面會切到當輪揭曉。匿名願望池只填商品名稱和選填的商品連結。拆信後，點有箭頭的卡片會在新分頁開啟對應商品，沒有連結的卡片只顯示名稱。
3. 天堂地獄由後端在鎖定名單時分配兩份禮物。每人用手機輕搖五次抽出天堂扭蛋，再搖五次抽出地獄扭蛋。掉出的扭蛋會自動打開。已抽出的扭蛋和編號會保留，尚未累積到五次的燈號只留在當前頁面。
4. 以台灣日期（Asia/Taipei）為準，當天由房主按「開始開箱」。天堂地獄要等全員抽完兩顆。每輪同步叫一位送禮人，顯示收禮人與本輪的公開線索，或兩份禮物各自的編號和收禮人。小天使和匿名願望池只公布送禮人與收禮人。匿名願望池在開箱後停止提供商品清單，投影畫面與活動紀錄都不顯示商品或歸屬。房主按「下一位送禮人」推進，最後按「完成開箱」。重新整理會回到目前的叫號，跨午夜也能繼續。若錯過開箱日，房主可以重新指定日期。
5. 成員可另開「投影畫面」查看當輪資訊。配對、信件已讀狀態及開箱進度使用原有的 Supabase 活動資料與版本檢查。舊版已進入揭曉、尚未完成的活動會保留配對，改由房主重新從第一位送禮人開始叫號。

**手機感應**需要可使用動作感應的手機瀏覽器及安全連線。請使用 HTTPS 網址，依瀏覽器提示授權。開發電腦的 localhost 只代表這台電腦，在手機開啟一般 HTTP 區網位址無法取代 HTTPS。按鈕、拉桿與鍵盤都不會累積搖動次數。自動化測試使用模擬感應事件，真機驗收請測試連續搖動、授權遭拒、重新整理後續抽和另一位參加者的同步畫面。

## 架構

| 部分 | 做法 |
|---|---|
| 即時房間 | [Colyseus](https://colyseus.io) 0.18：一個活動對應一個房間；依成員權限產生個人狀態，跨 Node 程序的變動由版本輪詢同步 |
| HTTP | Express：建立身分、建立／加入活動、我的活動列表、圖片上傳與下載 |
| 資料 | Supabase PostgreSQL；JSONB 活動、成員索引、筆畫與圖片提交狀態透過 SQL RPC 原子寫入 |
| 身分 | 輸入暱稱即建立；瀏覽器保存身分碼，可在「我的身分」複製到其他裝置恢復 |
| 圖片 | 伺服器檢查格式與大小，重新編碼去除 EXIF 等中繼資料；只有有權限的人能讀取 |

主要程式：`server/game/logic.ts`（七種玩法規則）、`server/GiftRoom.ts`（Colyseus 房間）、`server/http.ts`（HTTP 路由）、`server/store.ts`（Supabase 持久化）、`supabase/migrations/`（資料庫交易與權限）、`src/lib/server.ts`（前端連線）。

每次寫入都有獨立 `lock_version`，包含私人草稿。Node 程序內依房間排序，跨程序以資料庫列鎖與 compare-and-swap 防止覆蓋；衝突時重新讀取並重新驗證人數、階段與草稿版本。正式抽籤仍由後端決定，只會保存成功提交的結果。建房請求的去重紀錄與房間在同一個交易中建立。

瀏覽器不直接讀寫 Supabase；`anon`／`authenticated` 無權存取含秘密的資料表或後端 RPC。現有暱稱與身分碼機制保留，**沒有改成 Supabase Auth**。未揭曉答案、願望擁有者與其他人的配對仍由既有個人 DTO 控制。

## 部署給朋友使用

使用可提供 Node.js 與 WebSocket 的平台，並設定 Supabase：

- Build 指令：`npm install && npm run build`
- Start 指令：`npm start`
- 設定 `SUPABASE_URL` 與 `SUPABASE_SERVICE_ROLE_KEY`（或 `SUPABASE_SECRET_KEY`），僅供 Node 使用
- 先備份資料，再將 migrations 套用到已審核的目的資料庫；私密 `media` bucket 由 migration 建立
- 平台會自動設定 `PORT`

部署後的網址就是邀請連結的網址，朋友直接打開即可。

持久化不再依賴 Node 的永久磁碟。資料庫可協調多個 Node 寫入者，但正式部署預設仍為單一 Colyseus 程序；跨機房間路由、Redis presence／driver 與負載平衡尚未配置。跨程序版本通知約每 750 ms 檢查一次，不廣播整份秘密 JSON。

## 測試

```sh
npm run test:server   # 獨立 Supabase + 真實 API/Colyseus、七種玩法、交易、併發與舊資料匯入
npm run test:ui       # 同一隔離策略，執行真實桌面/手機表單及畫板測試
npm test              # 首頁 3D 測試
npm run typecheck
npm run lint
npm run build
```

後端與 UI 測試各自先重設專用 `xmas-codex-tests` 堆疊（API 56321、DB 56322），不讀 `.env.local`，並清除繼承的資料庫設定。主機共用鎖避免不同 checkout 同時重設同一堆疊；CLI 呼叫前驗證 project／ports，並拒絕測試目錄內的 dotenv 覆寫。啟動應用前會同時驗證 API 與 PostgreSQL 的本次 run ID。測試 fixture 只寫入這個專用資料庫，直接繞過 wrapper 執行會拒絕開始。測試堆疊保留供除錯，下次執行會重建資料；不要在其中存正式活動。若 runner 異常中止，先確認子伺服器已停止，再清除錯誤訊息列出的系統暫存鎖。

圖片採 `pending → committed` 提交；SQL 與物件儲存無法共用一個交易，因此逾時補償先鎖定並檢查提交狀態，已提交的圖片不會被刪除。中斷遺留的暫存上傳可先 `npm run media:cleanup` 預覽，再加 `-- --apply` 清理，詳見遷移文件。

畫作上傳必須提供 revision。無法確認 Storage 是否完成時會保留 pending 清理紀錄。新版願望池不收集商品圖片或價格，舊房間保留的圖片只有原上傳者可以讀取。天堂地獄新活動的提供者貼標順序使用獨立隨機排列，願望池只回傳明列的公開欄位。這次審查的發現、修正與回歸驗證見 [SUPABASE_REVIEW.md](SUPABASE_REVIEW.md)。

## 操作

- 滑鼠／手指水平拖曳，可連續向兩側旋轉多圈；放開有短暫慣性。
- 聚焦雪景球時，左右方向鍵每次旋轉 360/7 度。
- 點選可見物件或物件下方標籤，轉到正面並放大，同時記錄探索進度。拖曳超過 8 CSS px 不會誤觸點選。
- 頂部「玩法一覽」是可用 Tab／Enter 操作的輔助入口，選取時球體平滑轉向對應物件。
- 「如何開始」提供操作說明。手機仍可在球體上垂直捲動頁面。
- 下方保留奶油白「加入房間」與深綠「創建房間」入口，連接目前的建立／加入流程。
- 放大後可用「返回全景」、Esc、方向鍵或直接拖曳解除鎖定；減少動態模式立即定位。
- 系統開啟「減少動態效果」時，關閉雪花、慣性與非必要動畫；仍能主動旋轉及選取。

## Renderer 與 vgpu 決策

已執行使用者指定的 `npx skills add vercel-labs/vgpu`。受限制網路中的初次下載未完成，之後以 `npx --yes skills add vercel-labs/vgpu --yes --agent codex` 成功安裝於 `.agents/skills/vgpu/`。

已閱讀 `SKILL.md`、`scene.md`，並安裝專案本機的 **vgpu 0.6.0**，透過鎖定版本 CLI 查閱 getting started、scene composition、camera、instances/picking、two-pass rendering 與 Three.js TSL 文件：

```sh
npm exec --no -- vgpu --version
npm exec --no -- vgpu docs --help
npm exec --no -- vgpu docs ls
npm exec --no -- vgpu docs cat getting-started.md
npm exec --no -- vgpu docs cat /guides/scene-composition.docs.md
npm exec --no -- vgpu docs cat /guides/threejs.docs.md
npm exec --no -- vgpu docs cat /guides/two-pass-rendering.docs.md
npm exec --no -- vgpu docs find camera
npm exec --no -- vgpu docs find picking
```

該版本的 `vgpu/scene` 提供 CPU 場景階層、相機、instance transforms；`vgpu/scene/gpu` 提供 GPU publication。官方文件明確由應用程式負責 WGSL、材質、光照、混合、picking 與 render loop，沒有可直接採用的完整 PBR 材質／玻璃／射線選取 renderer。原生路線可自行開發這些系統，但對本階段的七種模型、透明玻璃與可靠遮擋選取需要額外建立整套 renderer。

依規格允許的替代路線，採用 **Three.js 0.187.0 / WebGL 2** 作為唯一 runtime renderer；vgpu 僅保留為開發文件工具，沒有匯入瀏覽器 bundle，也沒有第二個渲染迴圈。沒有實質 WGSL 擴充需求，因此未形式性加入 TSL adapter。使用 WebGL 2，故 WebGPU 不可用時仍可使用完整 3D；若 WebGL 2 也不可用，顯示錯誤訊息、重試及同一份玩法資料驅動的無障礙選單。

`@modelcontextprotocol/server` override 使用修補版本，修復 vgpu CLI 間接依賴的已知公告；未啟動 MCP server，也不需要允許其選用 Node GPU postinstall scripts。

## 場景與互動實作

- `src/data/gameModes.ts`：七種玩法、ID、規則與環形角度的單一資料來源。
- `src/scene/models.ts`：完全自製的程式化幾何，包括樹、木屋、郵筒、雪人、注音積木、畫架、聖誕老人、路牌、天使／惡魔禮盒、底座、玻璃、雪花。沒有將參考圖當背景或 sprite。
- `src/scene/GlobeEngine.ts`：固定鏡頭、村落 Y 軸旋轉、delta-time damping、慣性、pointer capture、ray picking、標籤投影及遮擋判定。
- 對所有實際不透明村落幾何 raycast，只有最近命中的 mesh 可觸發。玻璃、雪花與選取光圈不加入 picking 集合。七個物件的身分與座標在旋轉中保持不變。
- 不透明幾何按材質及 mode 合併以減少 draw calls，保留每個 mode 的獨立座標、幾何及 picking ID。
- `src/scene/SnowGlobeCanvas.tsx`：React 與 renderer 的生命週期、初始化／context loss 錯誤、重試及 loading。
- `src/App.tsx`：置中水晶球首頁、房間入口、操作說明、可存取選單與探索進度；不顯示玩法介紹面板。
- ResizeObserver 依容器比例重新構圖；DPR 桌面上限 1.75、手機上限 1.5；陰影 1024²；球內雪花桌面 210、手機 110。減少動態效果時採按需繪製，背景頁籤暫停 animation frame。
- unmount 清理 listeners、observer、animation frame、幾何、材質、貼圖、環境圖與 renderer。開發時使用 React StrictMode 檢查重複掛載。

## 驗收測試與證據

```sh
npx --no-install playwright install chromium
npm test
```

也可在 `npm run preview -- --port 4173` 執行時，另開終端機執行 `npm run test:production`，驗證正式 bundle 的實際 3D、探索進度、點擊不開啟介紹、房間入口、console errors 與診斷介面未外洩。

預設 Chromium headless shell 可能使用 SwiftShader 軟體 GPU。Windows 如需嘗試硬體量測，可在 PowerShell 執行 `$env:SNOW_GLOBE_HARDWARE_GPU='1'`，再執行 `npm test -- --grep "measure actual"`。此時僅為測試瀏覽器加入 `--enable-gpu --use-angle=d3d11`；以輸出的實際 GPU 字串判斷是否成功，測試完成可執行 `Remove-Item Env:SNOW_GLOBE_HARDWARE_GPU`。

Playwright 會啟動／沿用 5173 上的開發伺服器，操作真正的 canvas，並產生 `artifacts/` 證據；需要執行環境允許本機 HTTP 及 Chromium 子程序。診斷介面 `window.__globe` 僅存在於開發／測試環境，供測試讀取實際世界座標與可見性，沒有寫入角度的測試捷徑。

- `artifacts/homepage-layout/regression/angle-*.png`：同一場景以實際 pointer 拖曳旋轉的四角度。
- `artifacts/homepage-layout/regression/angles.json`：截圖時的真實 yaw、各 mode 世界座標、可見入口。
- `artifacts/homepage-layout/regression/viewport-*.png`、`explored-*.png`：1920×1080、390×844、320×740 的首頁及探索後畫面。
- `artifacts/homepage-layout/regression/performance.json`：實際瀏覽器、GPU、draw calls、triangles、幀時間樣本與 P95。這是當前測試機數據，不能推論所有桌面或實體手機都達標。
- `tests/globe.spec.ts`：七種 mesh 及標籤點擊不開啟介紹、背面遮擋、拖曳不誤點、多圈跨零、方向鍵、減少動態、GPU 初始化失敗及 context loss 恢復、不同尺寸與效能量測。
- `tests/focus-view.spec.ts`：正面置中與放大、七個物件構圖、最短旋轉、快速切換、放大後 picking parity、返回全景、手機觸控解除及尺寸切換；截圖位於 `artifacts/focus-view/`。

詳細結果見 `IMPLEMENTATION_REPORT.md`。截圖測試以 reduced motion 凍結非必要雪花及慣性，確保記錄精確角度；一般使用者預設仍有雪花及慣性。

## 資產與授權

- 所有模型、程序紋理及玻璃高光均由本專案程式生成，沒有下載第三方模型或使用參考圖裁切素材。
- `snow_globe_reference.png` 是使用者提供的視覺參考，未打包進網站。
- Noto Sans TC Variable、Noto Serif TC Variable 經 Fontsource 本地打包，SIL Open Font License 1.1；完整授權隨附於 `public/licenses/`，亦包含在正式 `dist/licenses/`。不需要 Google Fonts CDN。
- Three.js、React、Vite 使用 MIT；Lucide icons 使用 ISC。詳見套件隨附授權。

## 範圍與限制

首頁的 3D 探索、旋轉與聚焦沿用原本實作。後端為 Express／Colyseus + Supabase PostgreSQL／私密 Storage，支援暱稱身分與身分碼恢復、持久化房間、七種玩法、匿名配對、畫板、圖片上傳、即時同步與揭曉歷史。玻璃採 Fresnel shader 與曲面反光，玩法卡使用微縮模型渲染的 WebP 圖片。大廳共用首頁的 3D 聖誕樹模型和旋轉控制器，沒有 WebGL 2 時以樹圖和可旋轉的姓名掛件替代。
