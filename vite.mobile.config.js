import { defineConfig } from 'vite';

/**
 * 手机版单独打包配置（不影响桌面版）
 * 用法： npx vite build -c vite.mobile.config.js
 * 产物在 dist-mobile/
 */
export default defineConfig({
  build: {
    outDir: 'dist-mobile',
    emptyOutDir: true,
    rollupOptions: {
      input: { mobile: 'mobile.html' },
    },
  },
});
