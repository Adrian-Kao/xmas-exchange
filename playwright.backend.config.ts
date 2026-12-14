import {defineConfig} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertTestDatabase} from './server/testing/cloudRun';
await assertTestDatabase();
// Supabase 測試 wrapper 注入已驗證的獨立資料庫；暫存目錄只隔離靜態檔案。
const dataDir=mkdtempSync(join(tmpdir(),'giftexchange-ui-'));
export default defineConfig({testDir:'./tests',testMatch:'backend-ui.spec.ts',fullyParallel:false,workers:1,timeout:120000,expect:{timeout:12000},reporter:[['list'],['json',{outputFile:join(process.env.TEST_ARTIFACT_DIR||'artifacts/backend','ui-results.json')}]],use:{launchOptions:{args:process.env.SNOW_GLOBE_HARDWARE_GPU?['--enable-gpu','--use-angle=d3d11']:[]},baseURL:'http://127.0.0.1:5174',viewport:{width:1280,height:900},screenshot:'only-on-failure',trace:'off'},
 webServer:[
  {command:'node --no-warnings server/index.ts',url:'http://127.0.0.1:2568/healthz',reuseExistingServer:false,env:{PORT:'2568',HOST:'127.0.0.1',DATA_DIR:dataDir,DIST_DIR:join(dataDir,'no-dist')}},
  {command:'npx vite --host 127.0.0.1 --port 5174 --strictPort',url:'http://127.0.0.1:5174',reuseExistingServer:false,
    env:{XMAS_TEST_UI:'1',VITE_SERVER_URL:'http://127.0.0.1:2568',VITE_SUPABASE_URL:process.env.SUPABASE_URL!,VITE_SUPABASE_PUBLISHABLE_KEY:process.env.SUPABASE_ANON_KEY!}},
 ]});
