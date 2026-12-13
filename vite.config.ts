import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Keep the isolated room test server independent of an open development tab.
  ...(process.env.XMAS_TEST_UI === '1' && { cacheDir: 'node_modules/.vite-backend-ui', envDir: false as const }),
  build: { rollupOptions: { output: { manualChunks: id => id.includes('/node_modules/three/') ? 'three' : undefined } } },
});
