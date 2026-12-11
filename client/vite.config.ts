import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { execSync } from 'node:child_process';

// 构建版本戳：启动屏显示短 hash，用于排查 PWA 缓存旧版本问题
let BUILD = 'dev';
try {
  BUILD = execSync('git rev-parse --short HEAD').toString().trim();
} catch { /* 非 git 环境 */ }

export default defineConfig({
  plugins: [tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  define: {
    __TB_BUILD__: JSON.stringify(BUILD),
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
    rollupOptions: {
      output: {
        // three/react 体积大且稳定，单独分包后业务代码迭代不会使用户重新下载它们
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('three')) return 'three';
          if (id.includes('/react') || id.includes('/scheduler')) return 'react';
        },
      },
    },
  },
});