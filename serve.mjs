// Preview server for the web build: static www/ + same-origin /api proxy.
// The untouched server allows only Origin https://localhost (server/src/index.ts APP_ORIGIN),
// so a distinct browser origin must go through this proxy instead of direct cross-origin calls.
// Usage: bun serve.mjs   (PORT=4173, SERVER_URL=https://offidia.advancequiz.cloud)
const root = new URL('./www/', import.meta.url).pathname
const upstream = (process.env.SERVER_URL || 'https://offidia.advancequiz.cloud').replace(/\/$/, '')
const port = Number(process.env.PORT || 4173)
const withCoop = (res) => { const h = new Headers(res.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups'); return new Response(res.body, { status: res.status, headers: h }) } // Firebase popup polls window.closed; default COOP severs opener
Bun.serve({
  hostname: '127.0.0.1', // Preview only on loopback; never expose the proxy beyond this machine
  port,
  async fetch(req) {
    const u = new URL(req.url)
    if (u.pathname.startsWith('/api/')) {
      const headers = new Headers(req.headers)
      headers.delete('host'); headers.delete('connection'); headers.delete('origin') // Upstream 403s non-GET foreign Origin (server/src/index.ts:404-411); proxy is same-site on its behalf
      const needsBody = req.method !== 'GET' && req.method !== 'HEAD'
      return withCoop(await fetch(upstream + u.pathname + u.search, { method: req.method, headers, body: needsBody ? req.body : undefined, redirect: 'manual' }))
    }
    const rel = u.pathname.replace(/^\//, '')
    if (rel.includes('..')) return new Response('Not found', { status: 404 })
    const file = Bun.file(root + (rel || 'index.html'))
    const pwaAssets = new Set(['manifest.webmanifest', 'sw.js', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'])
    const serveFile = (f) => { const res = new Response(f); res.headers.set('Cache-Control', 'no-cache'); const ext = f.name.split('.').pop(); const types = { webmanifest: 'application/manifest+json', js: 'text/javascript', png: 'image/png' }; if (types[ext]) res.headers.set('Content-Type', types[ext]); return withCoop(res) } // Rebuilt www must reach browsers immediately (no heuristic cache)
    if (await file.exists()) return serveFile(file)
    if (pwaAssets.has(rel)) return new Response('Not found', { status: 404 }) // SPA fallback must not swallow PWA assets
    if (rel.includes('.')) return new Response('Not found', { status: 404 }) // Missing dotted path is a missing file, not a page: hash routing has no dotted routes
    return serveFile(Bun.file(root + 'index.html'))
  },
})
console.log('offidia preview http://localhost:' + port + ' -> ' + upstream)
