import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  plugins: [tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    proxy: {
      // 本地开发：把 WebSocket 代理到 wrangler dev
      '/ws': { target: 'http://localhost:8787', ws: true },
    },
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
  },
});