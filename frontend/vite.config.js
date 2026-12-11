import { defineConfig } from 'vite'

// 纯前端原型：ES 模块直接由 Vite 打包，无框架。
// base 用相对路径，dist 可直接放到任意静态目录或本地文件服务器。
export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    open: false,
    // 后端骨架跑在 8000，前端用 /api 前缀联调
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      }
    },
    // Windows 上编辑文件时偶尔出现 EBUSY（临时文件被占用），
    // 轮询 + 忽略非源码文件可以让 dev server 稳定运行。
    watch: {
      usePolling: true,
      interval: 400,
      ignored: ['**/dist/**', '**/*.md', '**/.*.tmp', '**/.*.tmpdir/**', '**/package-lock.json']
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
})
