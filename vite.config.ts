import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/** The config runs in Node, but this project does not depend on @types/node. */
declare const process: { env: Record<string, string | undefined> };

/**
 * خدمة fatwa-rag تعمل على `localhost:3000` أثناء التطوير، والمتصفح لا يقرأها
 * من نطاق Vite مباشرة. نمرّر `/fatwa-api/*` إليها هنا؛ الإنتاج يستخدم
 * VITE_FATWA_API_URL (انظر .env.example).
 */

export default defineConfig({
  base: './',
  define: {
    __BUILD_ID__: JSON.stringify(
      (process.env.GITHUB_SHA ?? '').slice(0, 7) ||
        new Date().toISOString().slice(0, 10),
    ),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['fonts/*.woff2', 'icon.svg'],
      manifest: {
        name: 'تدبّر — رفيق الحفظ',
        short_name: 'تدبّر',
        description: 'حفظ القرآن: إخفاء الآيات، التلاوة من الذاكرة، وتتبّع الأخطاء.',
        lang: 'ar',
        dir: 'rtl',
        theme_color: '#1e6b4a',
        background_color: '#f7f4ec',
        display: 'standalone',
        start_url: './',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2,json}'],
        // التفسير ١٨ ميغابايت: لا يُحمَّل مع أول فتح للتطبيق. كل سورة تُجلب
        // عند فتحها ثم يخزّنها عامل الخدمة، فلا يدفع القارئ ثمن ما لم يقرأه.
        globIgnores: ['tafsir/**', '**/tafsir/**'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
        // A new deployment must replace the old cache instead of waiting for
        // every tab to close: readers keep this app open for long sessions.
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // ملفات التفسير في `tafsir/ibn-kathir/<رقم>.json`، فالمسار فيه
            // مجلدان بعد tafsir؛ النمط القديم كان يقبل مقطعاً واحداً فلا يطابق.
            urlPattern: /\/tafsir\/.+\.json$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'tafsir',
              expiration: {
                maxEntries: 240,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5174,
    proxy: {
      '/fatwa-api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/fatwa-api/, ''),
      },
    },
  },
});
