import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// Build base path. Defaults to /kaio/ for dev/preview and the production build.
// Override at build time for the beta subfolder: BASE_PATH=/kaio/beta/ npm run build
const BASE = (process.env.BASE_PATH || '/kaio/').replace(/\/+$/, '') + '/'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['kaio-mark.svg', 'kaio-logo.svg', 'kaio-logo-dark.svg', 'kaio-icon.svg'],
      manifest: {
        name: 'Kaio — Food Safety, Sorted',
        short_name: 'Kaio',
        description: 'Free MPI food safety compliance app for NZ cafes and restaurants',
        theme_color: '#0a5e5e',
        background_color: '#F6F8FB',
        display: 'standalone',
        orientation: 'any',
        start_url: `${BASE}#/app/today`,
        scope: BASE,
        icons: [
          {
            src: `${BASE}kaio-icon.svg`,
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: `${BASE}kaio-icon.svg`,
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Heavy export libraries (exceljs ~0.9 MB, jspdf + autotable and its
        // html2canvas/DOMPurify/canvg helpers ~0.8 MB) are only loaded via
        // dynamic import() when a user actually exports. Precaching them
        // would more than double the PWA install download for every cafe,
        // so they are excluded from the precache and runtime-cached
        // (CacheFirst; filenames are content-hashed) after their first
        // online use — exports then keep working offline. Trade-off: the
        // very first export on a device needs a network connection.
        globIgnores: [
          '**/exceljs*.js',
          '**/jspdf*.js',
          '**/html2canvas*.js',
          '**/purify*.js',
          '**/index.es-*.js',
        ],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/(exceljs|jspdf|html2canvas|purify|index\.es)[^/]*\.js$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'kaio-export-libs',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year; hashed names self-bust
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  base: BASE,
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    open: '/kaio/',
  },
  preview: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          date: ['date-fns'],
          // Named so the Workbox globIgnores/runtimeCaching patterns above
          // match stable chunk names instead of library-internal filenames.
          exceljs: ['exceljs'],
          jspdf: ['jspdf', 'jspdf-autotable'],
        },
      },
    },
  },
})
