# PRD: Offidia MongoDB backend with silent realtime save

## 1. Status

- Status: approved for implementation.
- Date: 2026-12-15.
- Intent source: user request in chat, 2026-12-15 (Bengali, translated): store all Offidia data in a new `offidia` database on the host MongoDB, disable Dropbox and Google Drive everywhere, backend on Bun with Mongoose, realtime save with version history, easy deactivation, CPU- and query-optimized. Follow-up: deepen plan per feature; every feature's data must store in MongoDB; no manual "store what was written" prompt may appear.
- Decisions locked in chat: reuse host `mongod` on 27017 with database `offidia`; per-page storage; disable Dropbox + Google Drive only; Bun + Elysia + Mongoose (house default, unanswered in form); Google sign-in allowlist required when exposed beyond loopback (2026-12-15 user decision, replacing the shared server token).
- Revision log: r1 2026-12-15 initial from approved chat plan plus two read-only research waves (12 subagents). r2 2026-12-15 notebook switching (FR-11) and tunnel backend repoint to port 8788. r3 2026-12-15 English-only sources: tt literals and comments converted to English (functional Korean keywords/regex kept). r4 2026-12-15 server-mode new notebook creates its MongoDB document immediately (no local-file detach, no save dialog). r5 2026-12-15 Google login replaces the shared server token (FR-9 three auth modes); debug demo login admin/admin for local/emulator testing only; Android release signing keystore generated (gitignored, passwords only in keystore.properties).

## 2. Problem and intent

Offidia today stores its document inside one HTML file. Live save writes the whole file through File System Access, Dropbox, Google Drive, or WebDAV (`src/js/sync-file.js:4-12`). When no handle is connected, the user sees manual-save prompts such as `Unsaved changes (Ctrl+S)` (`src/js/sync-file.js:49`), a draft-recovery banner naming the time of unsaved changes (`src/js/app-mode-save.js:174-176`), and exit-edit text telling the user to press Ctrl+S (`src/js/app-mode-save.js:50`). Browser-only state (AI chats, theme, sidebar state, recent pages) lives in `localStorage` and never roams or backs up.

Intent: one Bun server serves the app and stores every feature's data in MongoDB database `offidia`. Saving is silent and automatic in server mode. No manual-save prompt appears. Dropbox and Google Drive are disabled everywhere. Version history remains available from server storage.

## 3. Users and jobs

- Single owner-user of a self-hosted Offidia instance, opening the app on desktop and other devices through localhost, LAN, or tunnel URL.
- Job: write notes, databases, and to-dos with confidence that every edit, asset, setting, chat, and version is stored server-side without manual save actions.

## 4. Goals, success metrics, non-goals

Goals:

- G1: Every feature's persisted data lands in MongoDB `offidia` (FR-1..FR-9). Metric: Playwright mongo-sync suite proves round-trip per feature group; code audit finds no feature data written only to `localStorage` in server mode except the two named secret exceptions.
- G2: No manual-save prompt in server mode. Metric: suite asserts absence of draft banner and Ctrl+S status text while editing offline-capable server mode; grep shows prompt strings unreachable when Mongo handle active.
- G3: Realtime save stays fast. Metric: flush sends only hash-changed pages; server answers page PUT with one indexed update; poll reads one meta document.
- G4: No silent data loss on multi-tab or multi-device edits. Metric: suite proves overwritten server page survives as pinned `conflict` version; draft auto-apply respects per-page CAS.
- G5: Deactivation is one action. Metric: stop systemd user unit; guarded drop script empties database `offidia` only with explicit confirmation; app still opens in file mode when server is down.

Non-goals: multi-user accounts, collaborative realtime editing, CRDT merge, lazy per-page loading, server-side Notion import cache.

Anti-goal: a backend that forces editor rewrites. The existing `F.handle` save seam (`src/js/sync-file.js:11-12,113-115`) must carry the new backend with minimal client surgery.

## 5. Appetite and constraints

- Stack: Bun 1.4.5 present on host; Elysia + Mongoose house default (`backend-engineering` skill); host `mongod` already listens on 127.0.0.1:27017 for agent-native console-api, cache 0.25 GB (`ps` evidence 2026-12-15). mcp-router itself uses SQLite (`data/mcp_router.db`); there is no MongoDB inside mcp-router and no mongo tools in its catalog (search returned 0).
- Offidia client is one concatenated classic script (`src/js/order.txt`); new client files join that build. Server lives in new `server/` folder with own `package.json`. No root `package.json` exists today.
- MongoDB document limit 16 MB per document. Per-page storage avoids it for normal pages; assets go to GridFS.
- Compatibility: file mode and WebDAV mode keep working unchanged. Existing HTML documents import into MongoDB by `docId` on first server boot.

## 6. Functional requirements

- FR-1 Document storage: all pages (live, trash, template), blocks, databases, comments, reminders, favorites, page look fields store verbatim per page in `pages` collection; document meta (title, icon, home, people, emojis, trashDays, trash/template entry lists) in `documents`. Verified by mongo-sync round-trip test.
- FR-2 Silent realtime save: edits auto-save debounced (existing 400 ms / max 2 s pace) sending only hash-changed pages; assets upload before pages that reference them; Ctrl+S flushes immediately to MongoDB, never downloads in server mode. Verified by test inspecting network payloads/server state and by absence of download.
- FR-3 No manual-save prompts in server mode: status bar, exit edit, new document, and draft recovery never ask the user to store manually. Server draft auto-applies only where per-page CAS still matches; losing draft pages become pinned `conflict` versions server-side. Verified by test plus grep audit.
- FR-4 Conflict safety: page PUT carries `basePageRev`. Server CAS-updates page and increments `pageRev` and document `rev` atomically per page. On mismatch server first appends pinned `conflict` version of current server page, then applies client page. Verified by two-context test.
- FR-5 Version history: existing snapshot triggers, thinning caps (50/page, 1.5 MB/page, 6 MB total), preview, and restore keep working; snapshot bodies live in `versions` collection; document load carries stubs (`nBlocks`, `bytes`, `histHash`, no `blocks`); preview and restore hydrate on demand. Verified by test restore after reload.
- FR-6 Assets: images/files/media/custom-emoji bytes store in GridFS by SHA-256 hash; client uploads only missing hashes (check endpoint); page PUT rejects unknown referenced asset hashes; load preloads manifest assets as blob URLs behind existing `asset:` resolution. Verified by dedup + reload-render test.
- FR-7 Prefs and AI chats: all `localStorage` feature state syncs to MongoDB `prefs` (global scope) and per-document scope through the existing synchronous `lsGet`/`lsSet` API backed by a memory mirror seeded at boot. AI chats sync to `chats` collection (bulk replace per document). Verified by reload-in-fresh-context test.
- FR-8 Cloud removal: Dropbox and Google Drive code, build entries, CSS, and tests are removed; no cloud menu, banner, token, or link path remains reachable; existing cloud `localStorage` keys become inert. Verified by grep zero-result audit plus UI absence assertion.
- FR-9 Server lifecycle: server serves built `offidia.html` and API on one origin, binds 127.0.0.1 by default, three auth modes from env: production Google allowlist (`FIREBASE_PROJECT_ID` + `ALLOWED_EMAILS`, verifies Firebase ID tokens on `/api/*`), debug demo (`OFFIDIA_DEMO_MODE=1`, loopback/0.0.0.0 binds only), loopback no-auth for tests; refuses startup on partial Google config or non-loopback bind without production auth, rejects cross-origin mutations, caps body sizes, returns generic error envelope. Deactivation: stop systemd user unit; `bun run db:drop` guarded by `OFFIDIA_CONFIRM_DROP` equal to database name. Verified by curl checks and drop-script refusal test.
- FR-10 File mode preserved: opening built HTML via `file://` behaves exactly as before (probe finds no server, local save paths unchanged). Verified by existing sync/connect test suites staying green.
- FR-11 Notebook switching: server mode supports multiple documents (notebooks) from the workspace menu — list (`GET /api/docs`), switch (flush current, load target, reset baselines), create (import new empty doc), rename (meta PUT), delete (`DELETE /api/docs/:id` cascades pages/versions/chats/draft/doc-scoped prefs; shared GridFS assets retained). Last opened notebook persists per browser (`offidia:last-doc`, excluded from prefs sync) and boots by default; a missing last-doc falls back to the embedded document. A pre-server-mode localStorage draft (`offidia:draft:<docId>`) migrates once on Mongo boot when no server draft applied. Verified by mongo-sync test sections 7-9.

## 7. Quality bar

- Performance: page PUT = 1 indexed update + 1 atomic rev increment; meta poll = 1 `_id` lean read per second per tab; prefs write debounced 700 ms. No `populate`, no unbounded finds; lists paginated by index order.
- Security: Firebase ID tokens verified per request (RS256 signature, issuer, audience, expiry, verified email) and matched exactly against `ALLOWED_EMAILS`; identical generic 401 body; distinct 403 `EMAIL_NOT_ALLOWED` only signs the client out; asset bytes never accepted by query-string credentials; `nosniff` on asset download; error envelope never leaks stack, Mongo fragments, or token material. AI provider key and Notion token stay browser-only (exception below).
- Offline: server unreachable at boot falls back to embedded document; edits queue into server draft on reconnect path and browser draft in file mode. No editor block.
- i18n: new UI strings use `tt('…')` and `node tools/i18n.mjs --sync`; deliverable text English per project memory.
- Accessibility: no UI surface changes beyond status text in server mode; existing focus/ARIA behavior untouched.

## 8. Surfaces and flows

HTTP surfaces: `GET /`, `GET /offidia.html`, `GET /health`, document import/meta/page/version/draft endpoints, asset check/upload/download, prefs get/put, chats bulk get/put, docs list. States: loading (boot probe ≤3 s then fallback), empty database (first boot imports embedded document), error (generic envelope, client maps 401 to not-allowed handling, 404 import path), success (status `Saved {time}`), unauthorized (login gate before the first authenticated call: Google sign-in in production mode, admin/admin demo form in demo mode, nothing in loopback mode; no credential stored in browser localStorage).
Client surfaces unchanged except: status text in server mode, no draft banner, no Ctrl+S download in server mode, version preview/restore hydrate async.

## 9. Data and contracts

Collections in database `offidia` (test database `offidia_test`):

- `documents`: `_id` docId, meta fields, `rev`, `assetsManifest {assetKey: sha256}`, timestamps.
- `pages`: `_id` `${docId}\u001f${pageId}`, `{docId, pageId, state: live|trash|template, trashId, pageRev, data: verbatim page object}`. Unique `{docId, pageId}`.
- `versions`: `{_id, docId, pageId, at, kind: auto|manual|restore|conflict, title, icon, nBlocks, bytes, histHash, snapshot, pinned}`. Index `{docId, pageId, at}`.
- `assets.files`/`assets.chunks` GridFS, filename = SHA-256 hex; `assetmeta`: `{_id: hash, mime, size}`.
- `prefs`: `{_id: global|docId, data, rev}`.
- `chats`: `{_id: docId\u001fchatId, docId, chatId, data}`.
- `drafts`: `{_id: docId, pages: {pageId: {page, pageRev, state, trashId}}, meta, at}`.

API contracts (JSON, `{error:{code,message}}` on failure):

- `GET /api/docs/:id` → `{rev, pageRevs, doc}` with `doc` in current client shape (pages live only; trash/templates assembled; history stubs; assets `{}` plus separate `assetsManifest`).
- `POST /api/docs/:id/import` `{doc}` → upsert whole document, extract inline assets to GridFS, split history bodies into `versions`.
- `PUT /api/docs/:id/meta` `{baseRev, meta}` → `{rev}` (meta last-writer-wins with rev increment).
- `PUT /api/docs/:id/pages/:pageId` `{basePageRev, state, trashId, page, assetHashes}` → `{pageRev, rev, conflict}`; 400 `ASSET_MISSING` when referenced hash unknown.
- `GET /api/docs/:id/meta-rev` → `{rev, pageRevs}` for poll.
- `POST /api/docs/:id/versions` `{snapshot}` → stub; `GET .../versions?pageId=` list asc; `GET .../versions/:vid` full; `DELETE .../versions/:vid`; `DELETE .../versions?pageId=`.
- `POST /api/assets/check` `{hashes}` → `{present, missing}`; `PUT /api/assets/:hash?mime=` raw bytes; `GET /api/assets/:hash` stream.
- `GET/PUT /api/prefs/:scope` patch-merge top-level keys, `null` deletes.
- `GET/PUT /api/chats/:docId` bulk `{chats:[...]}` replace set.
- `GET/PUT/DELETE /api/docs/:id/draft`.
- `GET /api/docs` list `{docId,title,modified,rev}`.

Backward compatibility: embedded HTML and file/WebDAV modes unchanged; imported legacy documents keep `docId`; unknown page/block fields preserved verbatim (normalizers spread raw objects, `src/js/block-registry.js:51,96,113`).

## 10. Integrations and dependencies

- Host `mongod` (shared with console-api): fallback is dedicated instance later; risk recorded.
- Mongoose 9 + mongodb driver 7 GridFSBucket; Elysia 1.4. Constructor bucket only after `mongoose.connect` resolves (`mongoose.connection.db` unset before).
- Cloudflare Tunnel at handover only, with production Google allowlist mandatory for any non-loopback bind (demo and loopback modes refused there). Three-link handover per global rule.

## 11. Scope (ambition pass)

| Candidate | Class | Reason |
|---|---|---|
| Per-page verbatim storage + doc meta | Must | Core requirement, avoids 16 MB limit |
| Silent save, per-page CAS, conflict versions | Must | User no-prompt requirement without data loss |
| Server draft with CAS auto-apply | Must | Replaces prompt banner safely |
| GridFS assets by SHA-256, upload-before-page | Must | Assets are feature data; ordering prevents dangling refs |
| Versions collection + lazy hydrate | Must | Version history requirement |
| Prefs mirror for all non-secret keys | Must | Every feature state in MongoDB |
| AI chats bulk sync | Must | Chat history is user data |
| Dropbox/GDrive removal | Must | Explicit user requirement |
| Systemd unit + drop script | Must | Easy deactivation requirement |
| Docs list endpoint | Should | Cheap; new-document flow uses import instead |
| Lazy per-page loading | Won't (now) | Search/backlinks/relations read all pages; revisit after v1 |
| WebSocket realtime push | Won't (now) | Existing 1 s poll reuses conflict machinery |
| CRDT/multi-user editing | Won't | Single-owner app; not requested |
| Server-side Notion cache | Won't (now) | Regenerable scratch; imported content still lands in MongoDB |
| Encrypt AI key at rest server-side | Won't (now) | Key stays browser-only by design |
| Dedicated mongod instance | Won't (now) | User chose reuse host mongod |

Secret exceptions (browser-only by design): AI provider API key (`offidia:ai-providers` key fields stripped before prefs sync), Notion token (`offidia:notion` excluded from sync).

## 12. Risks, alternatives, mitigations

- Shared mongod belongs to console-api today: restart/load coupling. Mitigation: database-level isolation; dedicated instance is documented upgrade path.
- Silent LWW abuse: mitigated by per-page CAS + pinned conflict versions + assets-first ordering + draft CAS (wave-2 reviewer findings).
- Partial multi-page flush: dirty hashes cleared only per successful PUT; retry resumes remainder; transient mixed revs visible only to other clean tabs on next poll reload.
- Bearer ID token cannot auth `<img>`: assets load via authenticated fetch into blob URLs; never query-string credentials.
- Tunnel without Google allowlist = public write access: server refuses non-loopback bind unless production mode is configured.
- Alternatives rejected: whole-document blob (16 MB limit, full rewrite each flush); cookie auth (CSRF surface, more code); client-managed conflict snapshots (can be thinned/overwritten); WebSocket push (new machinery, poll already exists).

## 13. Verification and traceability

| FR | Files | Test / command |
|---|---|---|
| FR-1, FR-2, FR-4 | `server/src/index.ts`, `src/js/sync-mongo.js`, `src/js/sync-file.js` | `tests/mongo-sync.test.js` dirty-page + conflict scenarios |
| FR-3 | `src/js/app-mode-save.js`, `src/js/boot.js`, `src/js/sync-file.js` | suite banner/Ctrl+S absence assertions |
| FR-5 | `src/js/version-history.js`, server versions routes | suite restore-after-reload |
| FR-6 | server GridFS routes, `src/js/view-page.js` asset resolution | suite dedup + render after reload |
| FR-7 | `src/js/prefs-sync.js`, `src/js/view-shell.js`, `src/js/ai-chat.js` | suite fresh-context round-trip |
| FR-8 | deleted `cloud-*`, order files, 6 caller files | grep audit + suite menu absence |
| FR-9 | `server/src/index.ts`, `server/src/drop.ts` | curl health auth-mode checks (401 without token, demo bypass, loopback no-auth); drop refusal run |
| FR-10 | probe gate in `src/js/sync-mongo.js` | existing `dav-sync`, `sync-connect`, `new-document` suites |

Commands: `node tools/build.mjs --check`, `NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs mongo-sync`, regression subset, `bun run` smoke against `offidia_test`.

## 14. Rollout

1. Land server and client together behind probe gate: file mode unaffected until server answers health.
2. First server boot imports embedded document. Existing user HTML files import by `docId` on first open against server.
3. Rollback: stop unit; client falls back to file mode automatically. Database drop only via guarded script.
4. Post-release check: status shows saved time; second device/tab reflects edits within poll interval; version panel restores old page.

## 15. Open questions (decided defaults)

- Stack unanswered in form → Bun + Elysia + Mongoose house default.
- Auth decision (2026-12-15): shared server token removed; production = Google sign-in with `ALLOWED_EMAILS` allowlist from server env; debug servers may set `OFFIDIA_DEMO_MODE=1` for the local admin/admin demo login (loopback/0.0.0.0 only, never tunnel); loopback test servers run without auth.
- AI key in Mongo? → No, browser-only exception; user may override later with encrypted storage.
- Chat storage shape → bulk replace per document in `chats` (deviation from per-chat rows; same Mongo outcome, less code).

## 16. Implementation contract

1. Create `server/` (package.json, `src/index.ts`, `src/drop.ts`, `.env.example`): Elysia app, three-mode auth guard (Google allowlist / demo / loopback), generic error envelope, GridFS after connect, routes per §9.
2. Client: add `src/js/sync-mongo.js` (probe, load/import, structured save, poll-reload, draft apply, asset preload, version post/hydrate helpers, cloud stubs) and `src/js/prefs-sync.js` (enqueue/seed); register both in `src/js/order.txt` after `sync-dav.js`; remove cloud files and CSS from orders and delete files.
3. Surgical edits: `boot.js` async server load before first render and short-circuit resume; `api.js` boot call; `view-shell.js` lsSet hook; `sync-file.js` mongo write branch and status text; `sync-connect.js`/`app-mode-save.js`/`ui-more-menu.js`/`sync-dav.js` cloud-reference removal and mongo guards; `version-history.js` stubs/hydrate/post; `ai-chat.js` bulk sync; `view-page.js` asset URL map check.
4. Tests: new `tests/mongo-sync.test.js` spawning server subprocess on ephemeral port with `offidia_test` database and hooked HTML copy; delete `tests/cloud-sync.test.js`; patch `tests/doc-assets.test.js` and `tests/new-document.test.js` cloud references.
5. Verify: build check, new suite, regression subset, curl auth-mode checks (health mode field, 401 without token, demo bypass), drop-script refusal. Then audit wave with reviewer subagents and fix only verified in-scope defects.
