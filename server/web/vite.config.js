import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const { devDependencies } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))

export default defineConfig({
  plugins: [react()],
  // 仓库根目录 src/ 里的共用文件也用 server/ 下安装的依赖，不要求先装整个桌面版
  resolve: { dedupe: Object.keys(devDependencies) },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'safari16',
    chunkSizeWarningLimit: 1200,
    // 内联成 data: 的字体会被页面的 CSP 拦下
    assetsInlineLimit: 0,
  },
})
