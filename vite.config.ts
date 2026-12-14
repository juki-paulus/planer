import { copyFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages stellt die App unter https://<konto>.github.io/planer/ bereit.
// Mit eigener Adresse (z. B. planer.juki-paulus.de) später BASE_PATH=/ setzen.
const base = process.env.BASE_PATH ?? '/planer/'
const buildZeit = new Date().toISOString()

// Probe-App (VITE_UMGEBUNG=probe, gebaut vom Ablauf „Probe“ mit BASE_PATH=/planer/probe/):
// eigener Name, orange Farbe und Symbole mit Schild „PROBE“, damit man sie nie mit der echten App verwechselt.
const probe = process.env.VITE_UMGEBUNG === 'probe'
const appName = probe ? 'JuKi Probe' : 'JuKi Planer'
const kopfFarbe = probe ? '#f07c00' : '#0e2f44'

// Sicherheitsregeln für den Browser (nur im fertigen Build, nicht beim Entwickeln):
// Die App darf nur mit sich selbst und mit Supabase sprechen.
const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co",
  "font-src 'self'",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

function sicherheitUndSeitenFallback(): Plugin {
  let dist = resolve(__dirname, 'dist')
  return {
    name: 'juki-sicherheit-und-404',
    apply: 'build',
    configResolved: (c) => {
      dist = resolve(c.root, c.build.outDir)
    },
    transformIndexHtml: (html) =>
      html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`),
    // GitHub Pages kennt keine Weiterleitungen: 404.html = index.html,
    // damit Links wie /planer/technik auch beim direkten Aufruf funktionieren.
    closeBundle() {
      copyFileSync(resolve(dist, 'index.html'), resolve(dist, '404.html'))
    },
  }
}

function probeAussehen(): Plugin {
  let dist = resolve(__dirname, 'dist')
  return {
    name: 'juki-probe-aussehen',
    apply: 'build',
    configResolved: (c) => {
      dist = resolve(c.root, c.build.outDir)
    },
    transformIndexHtml: (html) =>
      probe
        ? html
            .replaceAll('JuKi Planer', appName)
            .replace('<meta name="theme-color" content="#0e2f44" />', `<meta name="theme-color" content="${kopfFarbe}" />`)
        : html,
    // Symbole mit Schild „PROBE“ (Ordner probe/icons) über die normalen legen – vor dem Service Worker,
    // damit er die richtigen Dateien speichert
    closeBundle: {
      order: 'pre',
      sequential: true,
      handler() {
        if (!probe) return
        const quelle = resolve(__dirname, 'probe/icons')
        for (const datei of readdirSync(quelle)) copyFileSync(resolve(quelle, datei), resolve(dist, datei))
      },
    },
  }
}

export default defineConfig({
  base,
  define: {
    __BUILD_ZEIT__: JSON.stringify(buildZeit),
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
    // GitHub Actions setzt GITHUB_SHA beim Bauen automatisch
    __COMMIT__: JSON.stringify((process.env.GITHUB_SHA ?? 'lokal').slice(0, 7)),
  },
  plugins: [
    react(),
    sicherheitUndSeitenFallback(),
    probeAussehen(),
    VitePWA({
      // Neue Version wird nicht still eingespielt, sondern per Hinweis angeboten
      registerType: 'prompt',
      // In der Probe stehen die Symbole schon über globPatterns in der Liste (mit den PROBE-Versionen);
      // doppelt mit anderem Stand würde der Service Worker sonst nicht starten.
      includeAssets: probe ? [] : ['favicon.png', 'apple-touch-icon.png', 'logo.png', 'logo-marke.png', 'badge-96.png'],
      includeManifestIcons: !probe,
      manifest: {
        name: appName,
        short_name: appName,
        description: 'Veranstaltungen, Aufgaben und Technik der JuKi Paulus',
        lang: 'de',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f4f8fa',
        theme_color: kopfFarbe,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['404.html', 'push-sw.js'],
        // Benachrichtigungen (Etappe 7a): eigener kleiner Teil des Service Workers
        importScripts: ['push-sw.js'],
        navigateFallback: `${base}index.html`,
        // PDFs (z. B. Anleitung für Gemeinden) nicht durch die App ersetzen.
        // Die Probe-App unter …/probe/ hat ihren eigenen Service Worker – die echte App darf sie nicht abfangen.
        navigateFallbackDenylist: [/\.pdf$/, new RegExp(`^${base}probe/`)],
      },
    }),
  ],
})
