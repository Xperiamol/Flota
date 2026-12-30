import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync } from 'fs'
import { resolve } from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'jsx-mime-type',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url && req.url.endsWith('.jsx')) {
            res.setHeader('Content-Type', 'application/javascript')
          }
          next()
        })
      }
    },
    {
      // 画布字体随应用带着，否则 Excalidraw 会去 CDN 取、被安全策略拦下。
      // 中文手写体有 12MB，不带，中文照旧用系统字体。
      name: 'excalidraw-fonts',
      writeBundle() {
        cpSync(resolve(__dirname, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts'), resolve(__dirname, 'dist/excalidraw/fonts'), {
          recursive: true, filter: source => !source.includes('Xiaolai')
        })
      }
    }
  ],
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    cssCodeSplit: false,
    minify: 'esbuild',
    esbuildOptions: {
      drop: ['console', 'debugger'],
    },
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        standalone: resolve(__dirname, 'standalone.html')
      }
    }
  },
  server: {
    port: 5174,
    strictPort: true,
    fs: {
      strict: false
    }
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src')
    }
  },
  optimizeDeps: {
    include: ['react', 'react-dom']
  }
})