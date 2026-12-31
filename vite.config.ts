import { createHash } from 'node:crypto'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// Build base path. Defaults to /kaio/ for dev/preview and the production build.
// Override at build time for the beta subfolder: BASE_PATH=/kaio/beta/ npm run build
const BASE = (process.env.BASE_PATH || '/kaio/').replace(/\/+$/, '') + '/'

// Beta marking: a build is "beta" when served from the /kaio/beta/ subfolder
// or when VITE_KAIO_BETA=1 is set explicitly. Beta builds get a "(Beta)"
// title/manifest name and import.meta.env.VITE_KAIO_BETA === '1' (see
// src/components/BetaBadge.tsx). The live build is completely unchanged.
const IS_BETA = BASE.includes('/beta/') || process.env.VITE_KAIO_BETA === '1'
if (IS_BETA) process.env.VITE_KAIO_BETA = '1'

// Build-time only: suffix the page title in beta so tabs/history/bookmarks
// can never be confused with live. No-op for the live build.
const betaTitlePlugin: Plugin = {
  name: 'kaio-beta-title',
  transformIndexHtml(html) {
    if (!IS_BETA) return html
    return html
      .replace('<title>Kaio', '<title>Kaio (Beta)')
      .replace('property="og:title" content="Kaio', 'property="og:title" content="Kaio (Beta)')
  },
}

// SW kill switch (28 Dec 2026): browsers stuck on the old teal shell have a
// precaching worker registered as sw.js whose HTTP cache (GitHub Pages
// max-age=600) + prompt-to-reload era kept serving the old index. The real
// worker now ships under a versioned filename; dist/sw.js is a
// self-unregistering kill switch. When a stuck browser's update check
// fetches it, it deletes every cache, unregisters, and reloads clients
// from the network — the fresh index then registers the versioned worker.
const SW_VERSION = 'ocean-glassneo-20261231-30'
const killSwitchPlugin: Plugin = {
  name: 'kaio-sw-kill-switch',
  apply: 'build',
  generateBundle() {
    if (IS_BETA) return
    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: [
        '/* Kaio SW kill switch ' + SW_VERSION + ' — see vite.config.ts */',
        "self.addEventListener('install', () => { self.skipWaiting(); });",
        "self.addEventListener('activate', (event) => {",
        '  event.waitUntil((async () => {',
        '    const keys = await caches.keys();',
        '    await Promise.all(keys.map((k) => caches.delete(k)));',
        '    await self.registration.unregister();',
        "    const clients = await self.clients.matchAll({ type: 'window' });",
        '    for (const client of clients) {',
        '      const url = new URL(client.url);',
        "      if (url.pathname.indexOf('/beta/') !== -1) continue;",
        "      url.searchParams.set('v', '" + SW_VERSION + "');",
        '      client.navigate(url.href);',
        '    }',
        '  })());',
        '});',
        '// No fetch handler: everything goes to the network.',
        '',
      ].join('\n'),
    })
    this.emitFile({
      type: 'asset',
      fileName: 'version.json',
      source: JSON.stringify({ build: SW_VERSION }),
    })
  },
}

// CSP script hashes (S3): index.html's meta-CSP allows script-src 'self'
// only. The inline bootstrap scripts (design flag, version check, deep
// link restore — plus Vite/React's dev HMR preamble when serving) are
// allow-listed by sha256 hash computed from the exact bytes being
// served, so editing a bootstrap can never silently break boot and
// 'unsafe-inline' is never needed for scripts.
const cspHashPlugin: Plugin = {
  name: 'kaio-csp-script-hashes',
  enforce: 'post',
  transformIndexHtml(html) {
    const hashes: string[] = []
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      const attrs = match[1]
      const body = match[2]
      if (/\bsrc\s*=/.test(attrs) || !body) continue
      const type = /\btype\s*=\s*["']([^"']*)["']/.exec(attrs)?.[1]?.toLowerCase()
      if (type && !['text/javascript', 'application/javascript', 'module'].includes(type)) continue
      const hash = createHash('sha256').update(body).digest('base64')
      hashes.push(`'sha256-${hash}'`)
    }
    if (!hashes.length) return html
    return html.replace(
      /script-src 'self'(?:\s+'sha256-[^']+')*/,
      `script-src 'self' ${[...new Set(hashes)].join(' ')}`,
    )
  },
}

// Response headers for dev/preview. Production is GitHub Pages, which
// cannot set headers — frame-ancestors/clickjacking protection there
// still needs a host that can (see index.html CSP comment).
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
}

export default defineConfig({
  // Build-time literal so beta-only design/transition branches fold away
  // completely in live builds (dead-code eliminated, not just unused).
  define: { __KAIO_BETA__: JSON.stringify(IS_BETA) },
  plugins: [
    react(),
    tailwindcss(),
    betaTitlePlugin,
    cspHashPlugin,
    killSwitchPlugin,
    VitePWA({
      // Live: prompt-to-reload (main.tsx registers via virtual:pwa-register
      // and SwUpdatePrompt offers the reload) so a new shell never swaps
      // mid-shift. Beta keeps autoUpdate so fresh deploys are visible.
      registerType: 'autoUpdate',
      injectRegister: false,
      // Versioned worker filename on live so the old sw.js registration
      // can be killed (see killSwitchPlugin) without touching the new one.
      filename: IS_BETA ? 'sw.js' : 'sw-lime-20261228.js',
      manifest: {
        // Beta installs as a visibly separate PWA ("Kaio Beta"); live unchanged.
        name: IS_BETA ? 'Kaio (Beta) — Food Safety, Sorted' : 'Kaio — Food Safety, Sorted',
        short_name: IS_BETA ? 'Kaio Beta' : 'Kaio',
        description: 'Free MPI food safety compliance app for NZ cafes and restaurants',
        theme_color: '#a3e635',
        background_color: '#F6F8FB',
        display: 'standalone',
        orientation: 'any',
        // Beta opens on the new website landing (Shubh previewing it);
        // live still opens straight into the app. Landing has Open app.
        start_url: IS_BETA ? `${BASE}#/` : `${BASE}#/app/today`,
        scope: BASE,
        // E5: real PNG icons generated from the existing mark by
        // scripts/generate-pwa-icons.py. Browsers require PNG 192/512
        // for installability and a padded maskable variant; the SVG
        // alone (previous manifest) failed those checks on Android.
        icons: [
          {
            src: `${BASE}kaio-icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${BASE}kaio-icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${BASE}kaio-icon-maskable-192.png`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: `${BASE}kaio-icon-maskable-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: `${BASE}kaio-icon.svg`,
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        // Main SW scope /kaio/ must never serve the main shell for
        // /kaio/beta/ navigations (cloud browser saw old main hero at
        // beta URL, 2026-12-27). Beta build needs no denylist.
        navigateFallbackDenylist: IS_BETA ? [] : [/^\/kaio\/beta\//],
        // Prompt mode (live) must not skipWaiting: the new worker waits
        // until the user taps Reload in SwUpdatePrompt. Beta auto-updates.
        skipWaiting: true,
        clientsClaim: true,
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
          // E5 precache diet: export libs stay lazy (dynamic import only)
          // and out of the precache; runtime-cached below after first use.
          '**/exceljs*.js',
          '**/exceljs.min-*.js',
          '**/jspdf*.js',
          '**/jspdf.es.min-*.js',
          '**/jspdf.plugin.autotable-*.js',
          // Install icons are fetched by the browser/OS from the
          // manifest; precaching ~200 KB of PNGs in the app shell
          // would tax every café phone for no offline benefit.
          '**/kaio-icon-*.png',
          '**/kaio-icon-maskable-*.png',
          '**/html2canvas*.js',
          '**/purify*.js',
          '**/index.es-*.js',
          '**/canvg*.js',
          // Website background video chunk: only fetched when motion/data
          // settings allow it, so never precache it for app installs.
          '**/kaioBgVideo*.js',
          // Marketing landing chunks (incl. beta screenshots inlined into
          // BetaLanding and the website-logo chunk): the installed app
          // opens on #/app/today, so café phones should not precache the
          // website. Runtime-cached below after first online view, so
          // repeat/offline landing visits still work.
          '**/LandingPage-*.js',
          '**/BetaLanding-*.js',
          '**/DesignCompare-*.js',
          '**/kaioWebsiteLogo-*.js',
          // Public files the app shell never loads offline: GH Pages 404
          // fallback, website logo variants (logo ships in JS), scaffold.
          '**/404.html',
          '**/kaio-logo*.svg',
          '**/vite.svg',
          '**/sw.js',
          '**/version.json',
        ],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/(exceljs|jspdf|html2canvas|purify|index\.es|canvg)[^/]*\.js$/,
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
          {
            // Marketing landing chunks excluded from precache above.
            urlPattern: /\/assets\/(LandingPage|BetaLanding|DesignCompare|kaioWebsiteLogo)-[^/]*\.js$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'kaio-marketing',
              expiration: {
                maxEntries: 8,
                maxAgeSeconds: 60 * 60 * 24 * 365, // hashed names self-bust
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
    open: BASE,
    headers: SECURITY_HEADERS,
  },
  preview: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    headers: SECURITY_HEADERS,
  },
  build: {
    // No manualChunks (Phase 0 bundle surgery): the previous vendor/date/
    // exceljs/jspdf manual chunks parked Vite's modulepreload helper in
    // the jspdf chunk, so index.html modulepreloaded ~136 KiB gz of jsPDF
    // on every page and defeated the lazy dynamic import() in
    // exportPdf.ts. With default chunking, exceljs/jspdf/html2canvas stay
    // in their own lazy chunks (only fetched on export), React/date-fns
    // split naturally, and the Workbox globIgnores/runtimeCaching above
    // match the resulting chunk names (exceljs*.js, jspdf*.js, …).
    rollupOptions: {},
  },
})
