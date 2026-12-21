import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

// 同一份构建产物同时用于：Web/PWA 部署 与 Capacitor 打包进 APK。
// base 使用相对路径，保证在 Android WebView（https://localhost）和任意子目录托管下都能加载。
export default defineConfig({
  base: './',
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks: (id) => (id.includes('node_modules/phaser') ? 'phaser' : undefined),
      },
    },
  },
  plugins: [
    VitePWA({
      registerType: 'prompt', // 新版本由游戏内提示更新，避免游戏进行中被强制刷新
      injectRegister: false,  // 由 WebAdapter 手动注册（Android 端不注册 SW）
      includeAssets: ['icons/*.png', 'assets/**/*'],
      manifest: {
        name: 'Project Kingdom 王国物语',
        short_name: '王国物语',
        description: '单机中世纪王国经营与塔防游戏',
        lang: 'zh-CN',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#1d2a1a',
        theme_color: '#2f4a2a',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 预缓存全部静态资源，保证离线启动；新 SW 安装失败时旧缓存保持可用（回滚）
        globPatterns: ['**/*.{js,css,html,png,webp,json,ogg,mp3,webmanifest}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
