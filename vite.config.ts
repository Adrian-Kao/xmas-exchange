import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const testing = process.env.XMAS_TEST_UI === '1';
  const env = testing ? process.env : loadEnv(mode, process.cwd(), ['VITE_', 'SUPABASE_URL']);
  const url = env.VITE_SUPABASE_URL?.replace(/\/$/, '');
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  // Never connect a hosted app to a stale loopback URL or publish a server credential.
  const enabled = url && key?.startsWith('sb_publishable_') && (testing ||
    (/^https:\/\/[a-z0-9]+\.supabase\.co$/i.test(url) && (!env.SUPABASE_URL || url === env.SUPABASE_URL.replace(/\/$/, ''))));
  return {
    plugins: [react()],
    envPrefix: 'VITE_SERVER_',
    ...(testing && { cacheDir: 'node_modules/.vite-backend-ui', envDir: false as const }),
    define: {
      'import.meta.env.VITE_SERVER_URL': JSON.stringify(env.VITE_SERVER_URL || ''),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(enabled ? url : ''),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(enabled ? key : ''),
    },
    build: { rollupOptions: { output: { manualChunks: id => id.includes('/node_modules/three/') ? 'three' : undefined } } },
  };
});
