import { defineConfig } from 'vite';

/**
 * GitHub Pages 专用构建配置（不影响本地开发）
 *   npx vite build -c vite.pages.config.js
 *
 * base 从 CI 环境变量 GITHUB_REPOSITORY 推导（形如 owner/repo），
 * 这样仓库改名后无需改配置；本地构建时退回根路径。
 * 同时打包两个入口：桌面版 index.html、手机版 mobile.html。
 */
const repoName = (process.env.GITHUB_REPOSITORY || '').split('/')[1];

export default defineConfig({
  base: repoName ? `/${repoName}/` : '/',
  build: {
    outDir: 'dist-pages',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: 'index.html',
        mobile: 'mobile.html',
      },
    },
  },
});
