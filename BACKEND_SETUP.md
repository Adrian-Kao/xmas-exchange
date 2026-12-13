# 後端本機設定

目前後端是 Express／Colyseus + Supabase PostgreSQL／私密 Storage，自有訪客身分碼機制保留。

完整安裝、設定、migration 升級、唯讀 SQLite 匯入、圖片補償清理與隔離測試指令見 [SUPABASE_MIGRATION.md](SUPABASE_MIGRATION.md)。日常開發與首頁測試見 [README.md](README.md)。

開發 API 在 55321、DB 在 55322；測試使用完全分開的 56321／56322。不要在 `xmas-codex-tests` 中儲存需要保留的活動。現有 `.env.local`、543xx 堆疊與正式遠端資料未被此變更改寫。
