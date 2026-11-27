import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: { assetsInlineLimit: 100_000_000, cssCodeSplit: false, modulePreload: false },
  server: { proxy: { '/api': { target: 'https://najaf-transport.tmoosabhoy6.workers.dev', changeOrigin: true } } },
});
