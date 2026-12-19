# Offidia OTA, Caching, and Fast-Load Architecture

> **Status:** Design & audit document only (no code modified).  
> **Scope:** Web (desktop & mobile browsers / PWA), Android Capacitor APK (`OffidiaOta`), and Desktop Tauri shell (`src-tauri`).  
> **Evidence base:** `codebase-memory` graph (`offidia`, indexed 2026-12-18) cross-checked against live files on disk (2026-12-19). Every byte count and `file:line` reference below is measured directly from this repository.

---

## 1. Executive Summary

Offidia loads slowly on both **web** and **OTA-enabled native shells** because it ships the entire application—editor, database engine, Notion/Obsidian importers, AI agents, voice ASR, 1,048 Twemoji SVGs, 2,181 Lucide page icons, 2,679 English i18n entries, and a 192 KB starter document—as **one uncompressed ~3.84 MB HTML file** with **no HTTP cache headers**, **no compression**, **network-first Service Worker navigation**, and a **serial boot waterfall** that blocks first paint on full media asset preloading.

| Target | Measured size (raw) | Measured gzip-6 | Measured brotli-5 | Current HTTP caching |
|---|---:|---:|---:|---|
| `offidia.html` (served at `/`, `/login`, `/offidia.html`) | 3,840,258 B | — | — | None set (`server/src/index.ts:927-930`) |
| `www/index.html` (web build, `/agent-native`) | 3,823,271 B | 1,534,096 B | 1,432,424 B | None set (`server/src/index.ts:931-932`); `no-cache` in `serve.mjs:24` |
| `www/mobile/ota.html` (`/api/app/bundle`) | 3,849,961 B | — | — | `cache-control: no-store` (`server/src/index.ts:811`) |
| `www/desktop/ota.html` (`/api/desktop/bundle`) | 3,845,217 B | — | — | `cache-control: no-store` (`server/src/index.ts:811`) |
| `www/mobile/ota.json` (`/api/app/manifest`) | 222 B | — | — | No `ETag` / `304` (`server/src/index.ts:805-808`) |
| `www/desktop/ota.json` (`/api/desktop/manifest`) | 226 B | — | — | No `ETag` / `304` (`server/src/index.ts:805-808`) |

**Goal:**
1. **Load once, stay cached:** Repeat visits on web and native open instantaneously from cache (cache-first / stale-while-revalidate shell with content-hashed assets).
2. **Notify on UI update:** When a new UI build is deployed, **web, mobile, and desktop** all detect it and notify the user (`"UI update available — Reload / Update"`), keeping the user's open draft safe before reloading.
3. **Split and lazy-load:** Keep the standalone single-file `offidia.html` build intact for `file://` users, while splitting served web and OTA builds into a tiny boot shell plus on-demand JS/CSS/data chunks.
4. **Unblock first paint:** Render cached UI immediately and move media/chat preloads off the critical boot path.

---

## 2. Current Architecture (Verified)

### 2.1 Build pipeline
- `tools/assemble.mjs:62-84` concatenates `src/index.html` + `src/doc.json` + all CSS in `src/css/order.txt` (**58 CSS files, 212,330 B**) + all JS in `src/js/order.txt` (**149 JS files, 3,426,308 B**) into one monolithic HTML document with **no minification, no splitting, and no external chunks**.
- `tools/build.mjs:256-288` and `build.mjs:18-27` emit two full inline copies for OTA:
  - `www/mobile/ota.html` + `www/mobile/ota.json` (version `1.4.248`, build `304c1723e6a4`, 3,849,961 B).
  - `www/desktop/ota.html` + `www/desktop/ota.json` (version `1.4.248`, build `d3e0dc97fd1c`, 3,845,217 B).

### 2.2 Server delivery (`server/src/index.ts`)
- Lines `927-932`: `/`, `/login`, `/offidia.html`, `/agent-native` return raw `Bun.file(...)` with **no `Content-Encoding` (gzip/brotli)**, **no `ETag`**, and **no `Cache-Control`**.
- Lines `809-812`: `/api/app/bundle` and `/api/desktop/bundle` serve the full 3.85 MB HTML file with `cache-control: no-store` and no compression or `ETag`.
- Lines `805-808`: `/api/app/manifest` and `/api/desktop/manifest` return JSON with no `ETag` or `304 Not Modified`.
- Lines `813-836`: `/api/app/events` and `/api/desktop/events` stream SSE (`event: hello` on connect, `event: version` on manifest change, 25 s heartbeat, 4-minute max stream age, max 64 subscribers).
- Lines `934`: `/sw.js` computes a SHA-256 stamp of `pwa/sw.js` itself and injects `VERSION = 'offidia-pwa-<stamp>'`. It does **not** hash the HTML/app bundle, so rebuilding the app without editing `pwa/sw.js` never changes `VERSION`.
- Hosting (`render.yaml:13`): `plan: free` Docker service spins down on idle, adding cold-start latency on top of the 3.84 MB transfer.

### 2.3 Service Worker (`pwa/sw.js`)
- Lines `33-45`: Every navigation (`/` and `/index.html`) is **network-first**. On refresh or reopen, the browser waits for the full 3.84 MB download to complete before rendering; cache is only used when `fetch()` throws (offline).
- Lines `47-55`: Stale-while-revalidate caching applies only to `.js/.css/.png/...` URLs—which **never match** the app itself because all JS and CSS are inlined inside the HTML document.
- No `postMessage` or version-check protocol exists between `sw.js` and the app UI to announce a UI update.

### 2.4 Native OTA shells
- **Client (`src/js/ota-client.js`):**
  - Runs **only** when `otaHost()` detects `OffidiaOta` / `window.offidiaMobile` / `window.offidiaDesktop.ota` (lines `14-20`). On plain web, `otaHost()` returns `null`.
  - Checks on boot, on every SSE `event: hello` **and** `event: version` (line `124`), every 60 s poll (line `141`), and on every `visibilitychange` back to visible (line `143`).
  - Downloads the entire 3.85 MB HTML string into JS memory (`otaFetchText`, lines `34-43`), re-encodes it with `TextEncoder` to verify byte length (line `62`), SHA-256 hashes it in JS (line `63`), and passes the full 3.85 MB string across the Capacitor/Tauri bridge (`plugin.install({ html: text, ... })`, line `64`).
- **Android (`android/.../OffidiaOta.java`):**
  - Stores the downloaded HTML in `files/ota/<build>/index.html` and switches Capacitor's `CapWebViewSettings/serverBasePath` (lines `51-62`, `189-203`).
  - `bootGuard` (lines `97-118`) rolls back unconfirmed trial shells after `MAX_TRIAL_BOOTS = 2`.
  - `install()` and `activate()` both read and SHA-256 hash the full 3.85 MB file synchronously.
- **Desktop (`src-tauri/src/lib.rs`):**
  - Hosts `ota/<build>/index.html` over loopback `http://127.0.0.1:17321` (lines `220-258`).
  - Line `237`: sends `cache-control: no-store` on every local response and no compression.
- **UI update badge (`src/js/app-update.js`):**
  - Lines `130-132`: `renderUpdateBadge()` returns immediately with `el.hidden = true` when `!otaHost()`.
  - Lines `181`: `updMenuItem()` returns `null` on plain web.
  - Result: **web users never receive any "UI updated" notification.**

### 2.5 Current boot waterfall (critical path before `#splash` is removed)

```mermaid
sequenceDiagram
    participant U as Browser / WebView
    participant S as Server (Render / Localhost)
    participant FB as Firebase CDN / Auth
    U->>S: GET / (3.84 MB uncompressed, network-first)
    S-->>U: 3.84 MB HTML (no gzip/br, no Cache-Control)
    Note over U: Parse & exec 149 JS files (3.43 MB) + 58 CSS (212 KB) + 192 KB doc.json
    U->>S: GET /api/health (mongoProbe)
    U->>FB: dynamic import firebase-auth.js + authReadyUser (up to 3s poll)
    U->>S: GET /api/docs (1st time — authVerifyAllowed)
    U->>S: GET /api/docs (2nd time — mongoBootDoc)
    U->>S: GET /api/prefs/global
    U->>S: GET /api/docs/:id (entire doc + all pages)
    U->>S: GET /api/prefs/:id (prefsSeed)
    U->>S: GET /api/assets/:hash × N (await mongoPreloadAssets, 15s timeout each!)
    U->>S: GET /api/chats/:id
    Note over U: renderAll() → splash removed
```

Every arrow above is sequential (`src/js/boot.js:49-89`, `src/js/sync-mongo.js:472-527`, `src/js/auth-google.js:97-112`).

---

## 3. Root Causes Ranked by Impact

| Rank | Root Cause | Evidence | Impact |
|---:|---|---|---|
| **1** | **Uncompressed 3.84 MB monolith, zero HTTP cache headers** | `server/src/index.ts:811,927-932` | Every web reload transfers ~3.84 MB instead of ~0 B (cached) or ~1.43 MB (brotli) / ~150 KB (split shell). |
| **2** | **Network-first SW navigation + stale `VERSION` stamp** | `pwa/sw.js:33-45`, `server/src/index.ts:934` | SW never speeds up repeat loads; app rebuilds don't bump `VERSION`. |
| **3** | **Zero code/data splitting (149 JS + 58 CSS loaded upfront)** | `tools/assemble.mjs:62-84` | Browser parses & executes ~3.43 MB JS + 212 KB CSS before running `boot()`, even when only viewing one note. |
| **4** | **Blocking `await mongoPreloadAssets()` before first paint** | `src/js/sync-mongo.js:155-164,487` | Splash screen stays up until **every** image/video/file in the notebook finishes downloading (up to 15 s timeout per asset). |
| **5** | **Serial auth + duplicate `/api/docs` + blocking chats fetch** | `src/js/auth-google.js:100`, `src/js/sync-mongo.js:495,519` | 8+ sequential round trips before `renderAll()`; `/api/docs` fetched twice on cold boot. |
| **6** | **Unused/oversized payload baked into every served build** | `src/doc.json` (192 KB), `src/js/i18n-en.js` (191 KB) | `src/doc.json` is unused on served origins (empty Mongo creates a blank notebook); 2,478 of 2,679 entries in `i18n-en.js` are exact identity `k === v` strings. |
| **7** | **Full-bundle OTA over IPC (3.85 MB string) & no delta updates** | `src/js/ota-client.js:61-64`, `OffidiaOta.java:141-175`, `lib.rs:107-125` | A 1-line CSS fix forces every phone/desktop to re-download, UTF-8 encode, hash, and IPC-copy 3.85 MB. |
| **8** | **No web update notification UI** | `src/js/app-update.js:130-132,181` | Web users have no badge/banner telling them a newer UI is cached and ready to reload. |
| **9** | **Noisy `otaCheck()` triggers** | `src/js/ota-client.js:124` | Triggers a manifest check on every SSE `hello` (every 4-minute reconnect + every tab focus return). |
| **10** | **Desktop loopback `cache-control: no-store` & Render free-tier sleep** | `src-tauri/src/lib.rs:237`, `render.yaml:13` | Desktop WebView never caches local files; idle Render container adds cold-start delay. |

---

## 4. Measured Payload Breakdown (Split Candidates)

Measured directly from `src/js/`, `src/css/`, and `src/doc.json`:

| Group | Files | Raw bytes | % of `www/index.html` | Gzip-6 (sample) | Recommendation |
|---|---:|---:|---:|---:|---|
| `twemoji-data.js` | 1 | 627,688 B | 16.4% | 472,217 B | **Tier 3 (Lazy Data Pack)** — load only when an emoji is rendered or picker opens |
| `db-*.js` | 32 | 463,663 B | 12.1% | ~130 KB | **Tier 2 (Lazy Chunk)** — load when opening a DB page/inline DB |
| `import*.js` | 9 | 326,532 B | 8.5% | ~105 KB | **Tier 2 (Lazy Chunk)** — load only when Import dialog opens |
| AI & ASR (`ai-*`, `assistant-*`, `meta-asr.js`, `gemini-asr.js`) | 10 | 304,486 B | 8.0% | ~90 KB | **Tier 2 (Lazy Chunk)** — load when AI panel / mic opens |
| `icon-pack-data.js` | 1 | 242,680 B | 6.3% | 167,617 B | **Tier 3 (Lazy Data Pack)** — load when icon picker opens or non-Lucide page icon renders |
| `src/doc.json` | 1 | 192,446 B | 5.0% | 79,391 B | **Remove from served/OTA builds** — only keep in `file://` standalone `offidia.html` |
| `i18n-en.js` | 1 | 191,180 B | 5.0% | 42,216 B | **Compact** — strip 2,478 exact `k === v` identity entries; keep only the 201 differing/plural entries |
| Heavy blocks (`mermaid`, `tex-mathml`, `code-highlight`, `table`, `media`, `image`, `doc-split`) | 7 | 177,233 B | 4.6% | ~58 KB | **Tier 2 (Lazy Chunks)** — load per block type when first encountered |
| Trash/Templates/History/Comments/Backlinks/People/Library/Search | 9 | 133,552 B | 3.5% | ~45 KB | **Tier 2 (Lazy Chunk)** — load on demand when panel/dialog opens |
| Emoji/Icons UI (`emoji*.js`, `icons*.js`, `page-icons.js`) | 5 | 107,249 B | 2.8% | ~35 KB | Keep tiny `icons-data.js` (21,130 B) in core; lazy-load picker UI |
| Offline/local/DAV/cloud sync (`sync-file.js`, `sync-connect.js`, `sync-dav.js`) | 3 | 67,568 B | 1.8% | ~22 KB | **Tier 2 (Lazy Chunk)** — unused on Mongo-backed web/app |
| Exporters (`export.js`, `zip.js`) | 2 | 47,753 B | 1.2% | ~16 KB | **Tier 2 (Lazy Chunk)** — load when Export is clicked |
| **CSS total** | **58** | **212,330 B** | **5.6%** | — | Split into `core.css` (shell, layout, colors, blocks, sidebar, main) + lazy CSS chunks (`ai-chat.css` 14.8 KB, `db-*.css`, `export-import.css` 6.5 KB, `trash-template-history.css` 5.0 KB, `block-media.css` 8.5 KB, `motion.css` 9.9 KB, `responsive-print.css` 6.7 KB) |

**Projected Tier 0/1 boot payload:** Removing `doc.json`, compacting `i18n-en.js`, and deferring Tiers 2 & 3 trims **~2.2+ MB raw** (~1.1+ MB gzip) from the initial download and script parse path, leaving a fast core shell (~1.1 MB raw / ~300–400 KB gzip before minification; even smaller with minification).

---

## 5. Target Architecture: Cache-Once + Notify-on-Update + Split Chunks

Keep the existing **single-file `offidia.html`** target unchanged (`node tools/build.mjs`) for standalone `file://` users. Add a **split web/OTA output** under `www/app/` served over HTTP(S) and staged by native shells.

### 5.1 Directory & asset layout (`www/`)
```text
www/
├── index.html                 # Tiny boot shell (~15-25 KB): splash + inline core.css + loader + manifest ref
├── manifest.json              # Web/OTA build manifest: { version, build, core, chunks, css, hashMap, minNative, minDesktopShell }
├── sw.js                      # Cache-first shell & immutable chunk cache + update notification bridge
├── manifest.webmanifest       # Existing PWA manifest
├── icon-*.png                 # Existing PWA icons
└── assets/                    # Immutable, content-hashed files (Cache-Control: public, max-age=31536000, immutable)
    ├── core.<hash>.js         # Boot, auth, Mongo sync, shell, sidebar, basic blocks, minimal icons-data.js
    ├── core.<hash>.css        # Layout, colors, sidebar, topbar, main, basic blocks
    ├── chunk-db.<hash>.js     # Loaded on first DB page / inline DB
    ├── chunk-db.<hash>.css
    ├── chunk-ai.<hash>.js     # Loaded on first AI panel / voice mic click
    ├── chunk-ai.<hash>.css
    ├── chunk-import.<hash>.js # Loaded on Import dialog open
    ├── chunk-export.<hash>.js # Loaded on Export action
    ├── chunk-blocks.<hash>.js # mermaid, tex-mathml, code-highlight, block-media, block-table, doc-split
    ├── chunk-panels.<hash>.js # trash, templates, history, comments, backlinks, people, library, search
    ├── chunk-sync-local.<hash>.js # sync-file, sync-dav, sync-connect (desktop/file mode only)
    ├── data-twemoji.<hash>.js # Loaded lazily when emojiNode() hits first uncached emoji
    └── data-icons.<hash>.js   # Loaded lazily when icon picker opens or non-core icon renders
```

> **Note on auth & built-in key:** Because `offidia.html` and OTA bundles may embed the built-in AI key (comment at `server/src/index.ts:23`), either keep `/assets/chunk-ai.<hash>.js` behind auth or move the built-in AI key exclusively server-side so static chunks can be cached publicly with `immutable` headers.

### 5.2 How Caching & UI Update Notification Work (All 3 Platforms)

```mermaid
flowchart TD
    A["User opens / refreshes app"] --> B{"Platform"}
    B -->|Web / PWA| C["SW serves cached index.html + hashed core immediately"]
    B -->|Android / Desktop OTA| D["Native server serves cached active build immediately"]
    C --> E["App paints cached notebook from localStorage immediately"]
    D --> E
    E --> F["Background check: GET /api/<ch>/manifest with If-None-Match + SSE event:version"]
    F --> G{"New build hash?"}
    G -->|No / 304| H["Done — zero bytes downloaded"]
    G -->|Yes| I["Download ONLY changed hashed chunks (delta!)"]
    I --> J["Verify SHA-256 per chunk + stage in SW Cache / native files/ota/"]
    J --> K["Show persistent badge / toast: 'UI updated — Tap to reload'"]
    K --> L["User taps (or safe idle apply): flush/ack draft -> capture scroll/caret -> reload"]
```

**Unified update notification behavior:**
1. **Web (`pwa/sw.js` + `src/js/app-update.js`):**
   - On navigation, SW serves the **cached `index.html` immediately** (cache-first for instant boot).
   - Simultaneously in the background (and on SSE `event: version` from a new `/api/web/events` or shared `/api/app/events` channel), the client checks `/api/web/manifest` with `If-None-Match`.
   - When `manifest.build !== window.__OFFIDIA_BUILD`, the SW **prefetches only the changed hashed chunks** into a new versioned cache and sends `{ type: 'OFFIDIA_UPDATE_READY', version, build }` to all open tabs.
   - `app-update.js` removes the `!otaHost()` suppression for the **update-ready banner/badge** (keeping the old GitHub file updater suppressed). The user sees: **"UI update available — Reload"** (with draft-ack safety before `location.reload()`).
   - Never force-reload while the user is typing or has an unacked draft.
2. **Android APK (`OffidiaOta.java`):**
   - Keep `bootGuard` trial rollback (`MAX_TRIAL_BOOTS = 2`) and `serverBasePath` origin integrity (`https://localhost`).
   - Upgrade from a single `index.html` blob to a **content-addressed chunk pool** (`files/ota/pool/<sha256>` + `files/ota/builds/<build>/index.html` referencing relative `./assets/<chunk>`).
   - On update, download **only missing hashes** over HTTPS (avoiding passing a 3.85 MB string across the Capacitor JS↔Java bridge).
   - Garbage-collect unreferenced hashes during `confirm()`.
3. **Desktop Tauri (`src-tauri/src/lib.rs`):**
   - Mirror the same content-addressed pool under `<app_data>/ota/pool/<sha256>`.
   - Change `lib.rs:237` from `cache-control: no-store` to:
     - `cache-control: no-cache` for `index.html` / `manifest.json`
     - `cache-control: public, max-age=31536000, immutable` for hashed `/assets/*`
   - Serve responses with gzip or brotli when the WebView sends `Accept-Encoding`.

---

## 6. Fixing the Boot Waterfall (First Paint < 300 ms Warm)

Changes independent of chunking that deliver immediate speedups:

1. **Render cached notebook first on signed-in sessions:**
   - In `src/js/boot.js:49-72`, if `mongoOfflineDoc()` exists and a cached auth session is present, paint `cached.doc` **immediately** and remove `#splash`. Run `mongoBootDoc()` in the background and smoothly merge/reconcile once it resolves (reusing the existing baseline/draft logic in `sync-mongo.js`).
   - Blocked-account check remains enforced (if background verify returns `403`, immediately wipe cache and show the gate).
2. **Eliminate duplicate `GET /api/docs`:**
   - `authVerifyAllowed()` (`src/js/auth-google.js:100`) calls `GET /api/docs` and throws away the body. Return `{ docs }` from `authVerifyAllowed()` and pass it straight into `mongoBootDoc()` (`src/js/sync-mongo.js:495`).
3. **Parallelize independent requests:**
   - Run `GET /api/docs` and `GET /api/prefs/global` in parallel with `Promise.all` (instead of awaiting sequentially at `sync-mongo.js:495-498`).
   - Run `prefsSeed(docId)` and `GET /api/chats/:id` in parallel **after** `renderAll()` (do not block `#splash` removal on chats!).
4. **Never `await mongoPreloadAssets()` before first paint:**
   - Change `src/js/sync-mongo.js:487` from `await mongoPreloadAssets()` to `void mongoPreloadAssets()` (or lazy-load images with `loading="lazy"` as blocks enter the viewport).
5. **Debounce / trim `otaCheck()` triggers:**
   - In `src/js/ota-client.js:124`, ignore `event: hello` if a check succeeded in the last 60 s and `data.build === window.__OFFIDIA_BUILD` (read the build directly from the `hello` payload already sent by `server/src/index.ts:829`!).
6. **Add server compression & conditional requests:**
   - Add gzip/brotli compression for HTML/JS/CSS/JSON responses in `server/src/index.ts` (pre-compress at build time in `Dockerfile` stage 1 to `.gz` / `.br` files so Bun uses zero CPU per request!).
   - Add `ETag` + `If-None-Match` (`304`) to `/api/app/manifest`, `/api/desktop/manifest`, and `/api/web/manifest`.

---

## 7. Lazy Loader Contract (Zero-Framework, Fits Existing Scope)

Because `src/js/*.js` files share one closure inside `(() => { ... })()` without ES modules (`tools/build.mjs:15-17`), splitting requires a tiny ~30-line helper in `core.js`:

```js
// Conceptual contract (not yet implemented)
const LOADED_CHUNKS = new Map()
function loadChunk(name) {
  if (LOADED_CHUNKS.has(name)) return LOADED_CHUNKS.get(name)
  const meta = window.__OFFIDIA_CHUNKS?.[name]
  if (!meta) return Promise.resolve() // Single-file build: everything is already inline
  const p = (async () => {
    if (meta.css) await loadStyle(meta.css)
    await loadScript(meta.js)
  })()
  LOADED_CHUNKS.set(name, p)
  return p
}
```

- **Important:** When `window.__OFFIDIA_CHUNKS` is undefined (the single-file `offidia.html` build), `loadChunk()` is a no-op and returns `Promise.resolve()`. Zero duplicate logic between single-file and split builds.
- For lazy scripts that must access shared helpers (`h`, `tt`, `S`, `toast`, `modal`, etc.), expose a minimal internal registry object (`window.__OFFIDIA_SCOPE` or register chunk factories via `window.__offidiaChunk(name, (api) => { ... })`).

---

## 8. Phased Implementation Plan

| Phase | Changes | Key files | Expected gain | Risk |
|---|---|---|---|---|
| **Phase 0 — Quick Wins** (no architecture change) | Pre-compress `.br`/`.gz` in Docker build; serve `Content-Encoding` + `ETag` (`304`); remove `src/doc.json` from served/OTA builds; strip 2,478 identity entries from `i18n-en.js` | `Dockerfile`, `server/src/index.ts`, `tools/assemble.mjs`, `tools/i18n.mjs` | **~3.84 MB → ~1.2 MB** on wire immediately | Very low |
| **Phase 1 — Cache-First SW + Web Update UI** | Switch `pwa/sw.js` navigation to cache-first + SWR; stamp `VERSION` from app build hash (not just `sw.js` hash); add `/api/web/manifest` + `/api/web/events`; show `"UI update available — Reload"` banner/badge on web | `pwa/sw.js`, `server/src/index.ts`, `src/js/app-update.js`, `src/js/ota-client.js`, `tools/build.mjs` | **Instant repeat loads** + web users notified on UI updates | Low |
| **Phase 2 — Unblock Boot Waterfall** | Paint cached doc before network; deduplicate `GET /api/docs`; parallelize `/api/prefs/global`; stop awaiting `mongoPreloadAssets()` & `/api/chats/:id` before removing `#splash`; skip redundant `otaCheck()` when SSE `hello` build matches | `src/js/boot.js`, `src/js/auth-google.js`, `src/js/sync-mongo.js`, `src/js/ota-client.js` | **Removes 5+ blocking round trips** from splash screen | Low–Medium |
| **Phase 3 — Smart JS/CSS/Data Splitting** | Emit `www/assets/*.<hash>.{js,css}` chunks from `tools/build.mjs`; lazy-load `twemoji-data.js`, `icon-pack-data.js`, DB, AI/ASR, Import, Export, Heavy Blocks, Panels, and local sync; keep `offidia.html` single-file | `tools/build.mjs`, `tools/assemble.mjs`, `src/js/order.txt`, `src/css/order.txt`, `src/js/twemoji.js`, `src/js/page-icons.js` | **Initial parse drops by ~60–70%** (especially on mobile CPUs) | Medium |
| **Phase 4 — Delta OTA for Mobile & Desktop** | Content-addressed `pool/<sha256>` in `OffidiaOta.java` and `src-tauri/src/lib.rs`; download only changed chunks over HTTPS (no 3.85 MB IPC string); set proper `Cache-Control` in `lib.rs:237` | `OffidiaOta.java`, `src-tauri/src/lib.rs`, `src/js/ota-client.js`, `server/src/index.ts` | **Typical UI update drops from 3.85 MB to < 50 KB** | Medium |

### Verification criteria per phase
- Run `NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs` (especially `tests/app-update.test.js` and `tests/desktop-update.test.js`).
- Verify `curl -sI -H 'Accept-Encoding: br'` returns `content-encoding: br` and `etag` on `/`, and a follow-up `If-None-Match` returns `304`.
- Verify warm reload in browser DevTools shows `index.html` and `assets/*` served from `(ServiceWorker)` or `(disk cache)` with 0 network bytes blocking first paint.
- Verify deploying a changed build triggers the `"UI update available"` badge/toast on web, Android, and desktop without losing unsaved edits.
- Verify `node tools/build.mjs` still produces a working standalone single-file `offidia.html`.

---

## 9. Risks, Constraints & Open Decisions

1. **Built-in AI key exposure:** `server/src/index.ts:23` notes OTA bundles are auth-gated because built HTML may embed the built-in AI key. Public immutable caching for JS chunks is only safe if that key is kept strictly server-side (or the AI chunk stays auth-gated).
2. **Firebase authorized domain / CORS:** Static chunks served from the same origin require no CORS change; desktop Tauri (`http://localhost:17321`) must keep using the exact `OFFIDIA_DESKTOP_ORIGIN` allowlist.
3. **Render free tier cold start (`render.yaml:13`):** Even with perfect client caching, the first `/api/*` data call after idle spin-down still waits for the container to wake. Upgrading the Render plan (or adding a keep-alive / moving API) is separate from frontend caching.
4. **Native shell backward compatibility:** Keep `/api/app/bundle` and `/api/desktop/bundle` working until existing Android/Desktop installs update their native shell (`minNative` / `minDesktopShell` gate).
5. **Single-file contract:** Never break `node tools/build.mjs` → `offidia.html` for `file://` users; all splitting applies strictly to the served/OTA `www/` build target.
