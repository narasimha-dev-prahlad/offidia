# 🔍 Offidia Codebase Audit and Remediation Plan

**A full-repository technical audit covering the frontend (`src/`), backend (`server/`), build/PWA tooling (`tools/`, `pwa/`, `build.mjs`, `serve.mjs`), Android wrapper (`android/`), prototype folders (`solidjs/`, `uniwind/`), and Playwright suite (`tests/`), with a concrete fix roadmap.**

> **Scope & Baseline:** Audited against HEAD `0f090d0` plus the current uncommitted working tree as of `2026-12-17`. No production features were requested or added; every finding below is an existing defect, logic flaw, security gap, working-tree regression, dead-code island, or test/spec drift.

---

## ⚡ TL;DR — At a Glance

| Metric | Observed Count | Notes |
| --- | --- | --- |
| Frontend source files | `144` JS · `56` CSS | `src/js/` (`144` in `order.txt`) + `src/css/` (`56` in `order.txt`) |
| Backend & deploy files | `4` core files | `server/src/{index.ts,drop.ts,r2.ts}`, `Dockerfile`, `render.yaml` |
| Android native files | `6` Java · `1` Manifest | `UsagePollService`, `OffidiaNative`, `RemindActionReceiver`, `OffidiaAuth`, `BootReceiver`, `OffidiaCredentials` |
| Critical / Blocker issues | `7` | Repo-breaking HEAD syntax error, hardcoded R2 secrets in working tree, R2 error pass-through, API 29–33 Android FGS crash, `Ctrl+Z` blocked on todo checkboxes, fake storage telemetry, control-char URL scheme bypass |
| High-severity bugs | `15` | Non-todo Done notification reschedule loop, 1h Android background sync expiry + 20 MB/min polling, 128 MB upload buffering, popover `rebuildPop` state loss, Notion 403/404 14-day cache trap, narrow-viewport note hiding |
| Medium / Low & Hygiene | `25` | `2` unused i18n keys, `db-calc` `NaN days`, template fill leaving `"New note"` title, bulk ops missing lock checks, CSV formula injection `\t`/`\r`, duplicated synced IDs in template copies, z-index & touch-target gaps, dead prototypes |
| Playwright baseline (`HEAD` artifact) | `89` pass / `19` fail | Out of `108` suites (`4,189 / 4,229` assertions); `3`–`5` real code regressions, `12+` stale tests after recent product changes |

---

## 🗺️ Architecture & Defect Hotspot Map

```mermaid
flowchart LR
  SRC["Frontend src/ (144 JS, 56 CSS)"] --> BLD["tools/build.mjs & tools/assemble.mjs"]
  BLD --> WEB["www/index.html & pwa/sw.js"]
  BLD --> DESK["offidia.html (Desktop)"]
  BLD --> APK["viewer.js & build.mjs -> Android APK"]
  WEB --> SRV["server/src/index.ts (Bun + Elysia)"]
  APK --> SRV
  APK --> NAT["android/ Java Plugin & UsagePollService"]
  SRV --> MDB["MongoDB + GridFS"]
  SRV --> R2["server/src/r2.ts (Cloudflare R2)"]
```

**Hotspot summary across layers:** Recent rapid iterations (`88eb085`, `0f090d0`, and the uncommitted R2/Android/Settings working-tree changes) introduced syntax, secret-handling, and regression defects at the **boundaries** between subsystems—especially JS↔Android sync (`UsagePollService` + `viewer.js`), server asset fallback (`server/src/index.ts` ↔ `r2.ts`), focus/undo handling (`events.js` ↔ `view-page.js`), and UI refactors outpacing Playwright assertions.

---

## 🚨 Severity Summary Matrix

| ID | Severity | Area | Summary | State |
| --- | --- | --- | --- | --- |
| **C1** | Critical | Build / `src/js/settings-panel.js:39` | Missing closing `)` in HEAD `0f090d0` breaks `tools/build.mjs` (`SyntaxError`) | Fixed in working tree; broken in `HEAD` |
| **C2** | Critical | Security / `server/src/r2.ts:6-9` | Live Cloudflare R2 bucket endpoint, Access Key ID, and Secret Access Key hardcoded as source fallbacks | Uncommitted working tree |
| **C3** | Critical | Backend / `server/src/index.ts:922-927` | `GET /api/assets/:hash` forwards non-404 R2 errors (`403`/`500`/`502`) to client instead of GridFS fallback / `502` | Uncommitted working tree |
| **C4** | Critical | Android / `UsagePollService.java:104-105` | Passes `FOREGROUND_SERVICE_TYPE_SPECIAL_USE` (API 34+) on `SDK_INT >= 29`, crashing Android 10–13 | Committed + working tree |
| **C5** | Critical | Editor / `src/js/events.js:86` + `view-page.js:230-231` | Focus restored onto `<input type="checkbox">` triggers `tagName !== 'INPUT'` guard, blocking `Ctrl+Z` / `Ctrl+Y` | Committed `HEAD` |
| **C6** | Critical | UX Integrity / `src/js/settings-panel.js:51` + `popups.css:67-68` | Working tree adds hardcoded fake `Storage: approx. 9 GB used of 10 GB` card (`90%` static bar) | Uncommitted working tree |
| **C7** | Critical | XSS / `src/js/core-sanitize.js:13-26` | `safeHref` / `safeSrc` allow control-character scheme bypasses (`"java\tscript:..."`), echoed into DOM / `window.open` | Committed `HEAD` |

---

## 🔧 1. Build, Tooling, PWA & Working-Tree Hygiene

| ID | Severity | File & Line | Defect & Root Cause | Fix Plan |
| --- | --- | --- | --- | --- |
| **B1** | Critical | `src/js/settings-panel.js:39`, `51` | HEAD `0f090d0` omits a closing `)` on `tt('Send test notification')))] : []`, halting `tools/build.mjs`. Working tree fixes the syntax error, **but** appends a fake static storage readout (`tt('Storage: approx. 9 GB used of 10 GB')` with `.storage-bar span { width: 90% }` in `src/css/popups.css:67-68`). | Keep the syntax fix; remove the fake `Storage` card or back it with a real `GET /api/storage` usage endpoint. |
| **B2** | Low | `src/js/i18n-en.js` | `tools/i18n.mjs --check` passes (`0` missing), **but** reports `unused translations 2` in the English catalog. | Prune unused catalog entries via `node tools/i18n.mjs --sync`. |
| **B3** | Medium | `tools/build.mjs:148-157` | Syntax-error line mapper walks `built.js` offsets per file (`tools/build.mjs:156`), so an unclosed parenthesis/brace in `settings-panel.js:39` cascaded and was falsely reported as `src/js/sync-mongo.js:77` (`tests/doc-assets.test.js` log). | Run `node --check` per source piece before concatenation (or fallback-scan earlier files on cascade `Unexpected token` errors) so errors point to the offending file. |
| **B4** | Medium | `build.mjs:1-38` | `node build.mjs` writes `www/index.html` with mobile patches (`window.offidiaMobile.start(...)`), overwriting web builds generated by `tools/build.mjs --out www/index.html --reset-doc`. | Output mobile/Capacitor web bundle to a dedicated `www-app/` directory (updating `capacitor.config.json` `webDir`) or separate `--target app` flag so web and APK builds do not clobber each other. |
| **B5** | Medium | `pwa/sw.js:3,25,39,50-55` | Hardcoded `VERSION = 'offidia-pwa-v1'` is never bumped during `tools/build.mjs`, serving stale cached `icon-*` and `manifest.webmanifest` via cache-first / SWR (`lines 50-55`), and only caches `/`, `/index.html`, `/offidia.html` (`line 39`), omitting `/login`. | Inject a build hash/version into `pwa/sw.js` during `tools/build.mjs`, use network-first or versioned precache for manifest/icons, and handle `/login` cleanly. |
| **B6** | Low | `firebase-messaging-sw.js:1-26` | Legacy root service worker duplicates Firebase config from `src/js/firebase-config.js` and `pwa/sw.js` even though `pwa/sw.js` now owns `/sw.js`. | Delete `firebase-messaging-sw.js` (or document/redirect if any legacy route references it; confirm `server/src/index.ts` does not serve it). |
| **B7** | Low | `serve.mjs:23-27` | `serve.mjs` checks `file.exists()` and lists a static `pwaAssets` set (`line 23`); if future PWA assets (icons/screenshots) are added, SPA fallback swallows missing asset 404s as `index.html`. | Reject unknown extensions cleanly (`/\.[a-z0-9]+$/i` missing on disk -> `404`) instead of serving HTML for missing asset files. |

---

## ⚙️ 2. Backend, R2 Storage, Auth & CORS (`server/`)

| ID | Severity | File & Line | Defect & Root Cause | Fix Plan |
| --- | --- | --- | --- | --- |
| **S1** | Critical | `server/src/r2.ts:6-9` | Hardcodes live Cloudflare R2 `ENDPOINT`, `BUCKET`, `ACCESS_KEY_ID`, and `SECRET_ACCESS_KEY` in source as `??` defaults. Any developer, CI artifact, or Docker image build leaks full bucket credentials. | Remove hardcoded keys immediately; load from env (`R2_*`) only, treat missing keys as `r2Enabled = false` (`GridFS` mode), and **rotate the exposed R2 key pair** in Cloudflare. |
| **S2** | Critical | `server/src/index.ts:922-927` | `GET /api/assets/:hash` checks `if (r2res && r2res.status !== 404)`. If R2 returns `403`, `500`, `502`, or `503`, the handler aborts GridFS fallback and returns R2's S3 XML error body directly to the browser/APK with `content-type: image/...`. | Gate on `if (r2res && (r2res.ok || r2res.status === 206))`; log non-404 R2 errors and fall back to GridFS (`gridfsHas`) if present or return `502`. |
| **S3** | High | `server/src/index.ts:889-906`, `r2.ts:55-58` | Two issues in `PUT /api/assets/:hash`: (1) `chunks.push(buf)` followed by `Buffer.concat(chunks)` retains up to `2 × 64 MB = 128 MB` heap/buffer memory per upload; (2) `assetHas()` already runs `r2Has()` (`HEAD`) at `line 889`, then `r2Put()` (`r2.ts:56`) runs a **redundant second `HEAD`** before `PUT`. | Add `r2Put(hash, buf, mime, { skipHeadCheck: true })` for callers after `assetHas`, and enforce a concurrency semaphore or stream limit on `64 MB` asset uploads to avoid OOM on small containers (e.g., Render 512 MB tier). |
| **S4** | High | `server/src/index.ts:16,29` | Hardcoded personal emails in `ALLOWED_EMAILS` (`??`) silently boot production Firebase mode with hardcoded allowlist whenever `ALLOWED_EMAILS` env is omitted, creating an authorization coupling inside public source code. | Keep allowlist strictly in environment (`ALLOWED_EMAILS`) for deployed instances or move test defaults into dev/test launch scripts. |
| **S5** | Medium | `server/src/index.ts:331,486` | `startPushScheduler()` (`line 331`) and SSE `subs` (`line 486`) are process-local. Scaling Render > 1 instance duplicates every scheduled FCM push notification and drops cross-instance live SSE events. | Document single-instance constraint in `render.yaml` / runbook, or use a MongoDB atomic lease (`findOneAndUpdate` lock) for the 60s push scheduler tick and Mongo Change Streams / pubsub for SSE. |
| **S6** | Medium | `server/src/index.ts:619-636` | CORS headers are split across `onAfterResponse` (for `Response` objects) and `onAfterHandle` (for serialized JSON objects). Any future route returning a custom `Response` relies on `onAfterResponse` copying headers cleanly, making stream/header behavior brittle. | Unify CORS header injection in one helper or `onAfterHandle` wrapping cleanly for all `/api/*` routes. |
| **S7** | Low | `server/src/drop.ts:1-18` | `new URL(uri).pathname` throws if `MONGODB_URI` uses non-standard options/multi-host SRV characters before parsing cleanly without `try/catch`; minor ops script risk only. | Wrap URI database extraction in a safe parser helper. |

---

## 📱 3. Android Native Plugin, Triggers & Background Sync (`android/`, `viewer.js`)

| ID | Severity | File & Line | Defect & Root Cause | Fix Plan |
| --- | --- | --- | --- | --- |
| **A1** | Critical | `android/.../UsagePollService.java:104-105` | `if (Build.VERSION.SDK_INT >= 29)` calls `startForeground(FGS_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)`. `FOREGROUND_SERVICE_TYPE_SPECIAL_USE` (`0x40000000`) was introduced in **API 34 (Android 14)** and throws `IllegalArgumentException` on Android 10–13 (API 29–33). | Gate `FOREGROUND_SERVICE_TYPE_SPECIAL_USE` on `Build.VERSION.SDK_INT >= 34` (`Build.VERSION_CODES.UPSIDE_DOWN_CAKE`), using plain `startForeground(FGS_ID, notif)` on API < 34. |
| **A2** | High | `UsagePollService.java` (working tree `maybeFetch` + `OffidiaNative.setSyncInfo`) | Working-tree background sync stores a **short-lived (~1 hour) Firebase ID token** in `sync_token` (`SharedPreferences`) and fetches **up to 20 MB of full doc JSON every 60 seconds** (`GET /api/docs/:id`, no `ETag`/`If-None-Match` or meta rev check). After ~1 hour without opening the app, token expires (`401`), silently halting background rule sync permanently while burning battery/data during the first hour. | Either add a compact server endpoint (`GET /api/docs/:id/triggers` with `If-None-Match`) AND refresh tokens natively via `FirebaseAuth.getInstance().getCurrentUser()?.getIdToken(false)` in Android (`OffidiaAuth` is in the same APK!), or schedule via `WorkManager` / Firebase data push instead of 60s full-doc polling. |
| **A3** | High | `UsagePollService.java` (`maybeFetch` + `extractRules`) & `OffidiaNative.java:107-130` | Two correctness bugs in working-tree background rule extraction: (1) **Non-atomic race** — `OffidiaNative.setRules()` writes `rules_json` / `enabled` on the Capacitor thread while `UsagePollService.maybeFetch()` reads and overwrites `rules_json` / `enabled` on the poller thread; (2) `extractRules` omits `tplEdit` working-copy exclusion, omits `synced` block expansion, skips package-install validation (`rejected`), and does not prune/align `done_`/`snooze_` state cleanly with JS. | Synchronize `rules_json` updates behind a single lock/helper; exclude `tplEdit` pages; move shared trigger extraction parity checks into a documented contract. |
| **A4** | High | `RemindActionReceiver.java:21-40` & `OffidiaNative.java:111-113` | `RemindActionReceiver` performs an unsynchronized read-modify-write on `"pending_done"` JSON array in `SharedPreferences` across threads (`apply()` is async), risking lost Done/Snooze actions on simultaneous taps or process kill; `done_<fp>` / `snooze_<fp>` keys use full fingerprint `fp` while `applyNativeRemindState` passes `{key, action, until}` — editing or dismissing in JS does **not** clear native `done_<fp>`/`snooze_<fp>` unless `fp` changes. | Synchronize `"pending_done"` mutations (`commit()` instead of `apply()` for critical action persistence), and send JS dismissals back to clear matching native `done_*`/`snooze_*` entries. |
| **A5** | Medium | `UsagePollService.java:69-73, 353, 391-392` | Three pre-existing defects: (1) `smallIcon()` falls back to `getApplicationInfo().icon` (full-color launcher icon -> white square on Android status bar) instead of `ic_launcher_notification`; (2) Tap `PendingIntent` (`353`) uses `(pkg + "\|" + pageId).hashCode()` without `Intent.setData(...)` / action, colliding when multiple triggers share the same `pkg`+`pageId`; (3) `wrapChars` (`391-392`) has two identical `if/else` branches. | Resolve `R.drawable.ic_launcher_notification` explicitly, set a unique `Intent` data URI (`offidia://note/<pageId>/<blockId>`) on tap `PendingIntent`, and simplify `wrapChars`. |
| **A6** | Medium | `OffidiaNative.java:191-214` | `listApps()` caps the raw `ResolveInfo` loop at `i < 300` **before** deduplicating multi-activity launcher packages (`pkgName`), silently omitting installed apps on phones with >300 launcher activities. | Deduplicate by `packageName` first, then cap or return sorted results. |
| **A7** | Low | `OffidiaCredentials.java:1-89` & `MainActivity.java:10` | `OffidiaCredentials` (WebDAV AES-GCM vault) is completely unused after WebDAV removal on mobile, yet stays registered in `MainActivity.java:10`. In addition, `get()` calls `encrypted.split(":")` without checking for empty string, throwing `ArrayIndexOutOfBoundsException` if missing. | Remove `OffidiaCredentials.java` and unregister it in `MainActivity.java` (or add empty guard before removing). |

---

## 🔄 4. Client Sync, Auth Gate, Undo & State (`src/js/`)

| ID | Severity | File & Line | Defect & Root Cause | Fix Plan |
| --- | --- | --- | --- | --- |
| **C-S1** | Critical | `src/js/core-sanitize.js:13-26` (also `solidjs/src/store.ts:30-38`) | `safeHref(v)` and `safeSrc(v)` check `/^[a-z][\w+.-]*:/i.test(v)` after `.trim()`. URLs with embedded control characters or whitespace inside the scheme (e.g., `"java\tscript:alert(1)"`, `"\x01javascript:..."`) fail the regex at index 0, pass as "relative paths", and are clickable (`import-html-blocks.js` `window.open(href)`) or embedded in media/export outputs. | Strip all ASCII control characters and whitespace (`v.replace(/[\u0000-\u0020\u007f]+/g, '')`) before scheme validation; reject unknown colons anywhere before `/`, `?`, `#`. |
| **C-S2** | High | `src/js/block-media.js:59` + PDF iframe render (`block-media.js`) | Bookmark `out.thumb` validation allows `^(asset:\|https?:\/\/)` without calling `httpUrl` or rejecting angle brackets/quotes, and embedded `.pdf` `<iframe>` relies on server CSP rather than strict `sandbox` + scheme checks when opened from standalone `file://` builds. | Validate `thumb` via `httpUrl(v)` / valid `asset:` key check and tighten `mediaSrc` / iframe handling for untrusted HTML files. |
| **C-S3** | High | `src/js/sync-mongo.js:38`, `boot.js:49-71`, `app-update.js:44-100` | (1) `app-update.js:77` short-circuits `updCheck` with `return Promise.resolve({ at: Date.now(), none: true })`, leaving lines `78+` as unreachable dead code; (2) `boot.js:49-70` returns early before `buildShell()`, `renderAll()`, and `updInit()` whenever `window.offidiaMobile` (`MONGO_BASE` truthy) fails probe and has no offline cache, hanging automated mocks (`tests/app-update.test.js:64` still mocks stale URL `offidia.advancequiz.cloud` instead of `offidia.onrender.com`). | Clean dead updater code in `app-update.js`; update stale test mock host & test expectations if hard-gate mobile boot requires auth before `renderAll()`. |
| **C-S4** | Medium | `src/js/sync-file.js:57-68` | `renderStatus()` sets descriptive tooltip text (`ui.status.title = ...` on lines `57-60`), then unconditionally overwrites `ui.status.title = ui.status.dataset.statusText` on `line 67`. | Combine status text and action hint in `title` instead of overwriting lines `57-60`. |

---

## ⏰ 5. Reminders, Speech & AI Assistant (`src/js/`)

| ID | Severity | File & Line | Defect & Root Cause | Fix Plan |
| --- | --- | --- | --- | --- |
| **R1** | High | `build.mjs:26`, `viewer.js:75-84`, `src/js/mention-date.js:301-306` | Tapping **Done** on a timed **non-todo** reminder (page reminder, block reminder, or date chip) runs `doneRemindItem(r)` -> `ackReminders([r.key])` (`seen[r.key] = 'a'`), leaving `snooze[r.key]` unset. However, `build.mjs:26` filters `reminders()` only by `remindSnoozedUntil(r.key) !== -1` and **ignores `seen[r.key] === 'a'`**, so `viewer.js` reschedules future notifications for dismissed non-todo reminders every 60 seconds. | In `build.mjs:26` (`reminders()`) or `collectReminders()` mobile filter, exclude acknowledged keys (`remindSeen(r.key)` / set `snooze[r.key] = -1` on Done notification action) consistently for non-todo reminders. |
| **R2** | High | `src/js/todo-remind.js:42, 72-99` | Three popover bugs: (1) `withTime` (`line 42`) formats `pad2(m[1]) + ':' + m[2]` without checking `0–23`/`0–59` bounds (`25:99` accepted into preview, then dropped at save); (2) toggling `ck` (`addEventListener('change', rebuildPop)` at `line 99`) destroys/rebuilds `trigSel`, **resetting the user's selected app**, firing duplicate `np.listApps()` calls; (3) `trigInp` lacks an `input` event listener, so manual package entry (`trigPkg`) resets when `rebuildPop()` runs. | Validate `hh <= 23 && mm <= 59` in `withTime`; preserve `trigPkg` across `rebuildPop()` (update `trigPkg` on `trigInp` `input` & `trigSel` `change`); cache `listApps()` per popover session. |
| **R3** | High | `src/js/mention-date.js:339-382` | `collectAppTriggers()` does not deduplicate across **synced blocks** (unlike `collectReminders()`'s `dup` set at `line 339`), emitting duplicate triggers per synced copy; `chip:${p.id}\|${iso}\|trig:${tpkg}` (`line 382`) omits `blockId` and `txt`, colliding when two trigger chips share the same page, date, and app package. | Mirror `dup` deduplication in `collectAppTriggers()`, and include `b.id` / disambiguator in chip trigger keys (in sync with `UsagePollService.addChipRules`). |
| **R4** | Medium | `src/js/mention-date.js:409-412` | Loud 10-minute alert loop (`now - RM.alertAt[r.key] < 600000`) fires both browser `Notification` and `speakReminderText` continuously without checking `document.hidden` / TTS overlap, and `RM.alertAt` is initialized in-memory only (a reload immediately re-speaks all due reminders). | Persist `alertAt` timestamps or cooldown state cleanly and respect `document.hidden` / explicit quiet behavior for `speakReminderText`. |
| **R5** | Medium | `src/js/ai-providers.js` vs `tests/ai-*.test.js` & `assistant.css` | Product defaults switched to `commandcode` (`deepseek/deepseek-v4.1-flash`) + `ollama`, and `assistant.css` hides `.ai-fab` (`display:none`) in favor of `.ai-top-btn`. Multiple UI/agent tests (`ai-agent`, `ai-agent-more`, `ai-agent-db`, `ai-models`, `ai-providers`, `ai-chat`) still expect old OpenAI/OpenRouter defaults and visible `.ai-fab`. | Align test suites with current provider registry and topbar Assistant button contract. |

---

## ✍️ 6. Editor, Undo, Blocks, Pages & Navigation (`src/js/`)

| ID | Severity | File & Line | Defect & Root Cause | Fix Plan |
| --- | --- | --- | --- | --- |
| **E1** | Critical | `src/js/events.js:86` + `src/js/view-page.js:229-231` | `view-page.js:230-231` refocuses `<input type="checkbox">` after checking/unchecking a `todo` block. `events.js:86` blocks global undo/redo whenever `e.target.tagName === 'INPUT'` (`tagName !== 'INPUT'`). Toggling any to-do checkbox breaks `Ctrl+Z` / `Ctrl+Y` immediately (`tests/button-sync-mermaid.test.js:104-118` crashes waiting for `.sync-bar` after failed undo). | Exclude only text-entry inputs (`!isTextInput(e.target)`, i.e., `INPUT` types `text`/`search`/`url`/`number`/`email`/`password`/`date`/`time`), **not** `type="checkbox"`! |
| **E2** | High | `src/js/page-templates.js:199` + `src/js/edit-page-ops.js:4` | `addPage` sets default page title `tt('New note')`, whereas `fillFromTemplate` checks `if (!p.title) p.title = root.title`. Clicking a template hint chip on a newly created blank note fills blocks (`n: 14`) while leaving the title as `"New note"` (`tests/trash-template-history.test.js:194` failure). | Treat default untouched title (`!p.title || p.title === tt('New note')`) as replaceable when applying a template from the empty-page hint chip. |
| **E3** | High | `src/js/drag-blocks.js` & `src/js/drag-sidebar.js` & `src/js/block-synced.js:122-130` | `syncEnforce` relies on `SYNC_STATE` keyed by `S.doc` object reference, while `restore(snap)` (`core-state.js:95`) mutates `S.doc.pages` in place without clearing/resyncing `SYNC_STATE` cleanly if synced block IDs changed across undo frames. Meanwhile `drag-blocks.js:7-29` attaches `pointercancel`, good, while `db-peek.js` and `db-colorder.js` omit it. | Audit `SYNC_STATE.canon` refresh on `restore()` and add `pointercancel` handlers uniformly across all drag subsystems. |
| **E4** | Medium | `src/js/import.js:349-380` & `src/js/people.js:240` | `importMergeDoc` (`import.js:369-380`) calls `remapPersonRefs(q, umap, ...)` when merging another Offidia notebook, updating `q.props` / `q.blocks` / `q.comments` / `q.by` / `q.editor`, **but omits `q.db.views` filters** (`filter.op === 'has'` referencing old person IDs `u1`). | Extend `remapPersonRefs` (or `importMergeDoc`) to remap person-typed filter values inside `q.db.views`. |

---

## 🗄️ 7. Databases, Formulas, Views, Import & Export (`src/js/`)

| ID | Severity | File & Line | Defect & Root Cause | Fix Plan |
| --- | --- | --- | --- | --- |
| **D1** | High | `src/js/import-notion.js:116` | `notionReq` caches `notionSkippable(e)` (`400`/`403`/`404`) responses in `offidia-notion` IndexedDB for **14 days** (`NOTION_KEEP_DAYS`). If the user stops, grants Notion integration permissions to missing pages/databases, and chooses **Resume import**, Notion replays the cached `403`/`404` failures instead of retrying the API. | Cache only `2xx` responses (or never persist `403`/`404` into `notionCachePut`), or add a retry-errors pass on Resume. |
| **D2** | High | `src/js/db-calc.js:58` | `calcValue` (`date_range`) parses dates via `d.split('-').map(Number)`. When a date cell stores time (`YYYY-MM-DDTHH:MM`), `dd` is `"25T15:30"` -> `NaN`, producing **`NaN days`**. | Slice `d.slice(0, 10).split('-').map(Number)` before computing `Date.UTC(y, m - 1, dd)`. |
| **D3** | Medium | `src/js/db-multiselect.js` (`openBulkValue`, `deleteSelRows`, `duplicateSelRows`) | Multi-row bulk toolbar operations commit mutations (`commit(...)`) without checking `dbLockGuard(DBSEL.db)` (unlike single-row/popover actions), allowing bulk edits/deletes on locked databases if selection began before lock or undo restored lock. | Guard all bulk-action handlers (`openBulkValue`, `deleteSelRows`, `duplicateSelRows`) with `if (dbLockGuard(DBSEL.db)) return`. |
| **D4** | Medium | `src/js/db-row-templates.js:64-70` | Duplicating a row template clones `copy.blocks` with **existing `synced` head `orig`/`sync` IDs intact**, registering the duplicated template as another live synced copy inside every matching bundle. | Regenerate or strip `synced` bundle `sync`/`orig` linkage when cloning into template storage (or isolate template copies cleanly). |
| **D5** | Medium | `src/js/db-automations.js:115, 171, 205-209` | (1) `autoValueInput` (`205-209`) renders a single `<select>` for `multi_select` actions (`act.value = [v]`), blocking multi-option actions that the data model (`line 57`) supports; (2) `autoSummary` (`115`) prints `"undefined"` if a referenced option was deleted before pruning. | Render multi-option chips/checklist for `multi_select` automation actions and guard missing options in `autoSummary` (`opt?.name ?? tt('Deleted option')`). |
| **D6** | Medium | `src/js/db-peek.js:50-73, 101-110` & `src/js/db-colorder.js:74-81` | (1) Both drag-resize (`db-peek.js`) and column drag-reorder (`db-colorder.js`) lack `pointercancel` cleanup, leaving `db-resizing` / `.dragging` / `.drop-before` stuck when touch/stylus cancels; (2) `syncPeek` keeps `.peek.side` open over `375px` viewports if window resizes below `901px`. | Add `pointercancel` listeners and auto-collapse `.peek.side` / convert peek on viewport narrowing `<= 900px`. |
| **D7** | Medium | `src/js/db-popovers.js:346-410, 876-914` | (1) `openPropMenu` mixes raw `button.prepend(svgIcon(icon))` (`line 397`) with `popBtn('↑ ...')` (`<span class="bi">`, `402-410`), shifting button labels by 2px (`950` vs `952` in `tests/icons-select.test.js`); (2) `openPropMenu` (`346-372`) & `openViewSettings` (`876-914`) moved `<select>` type picker and feed `Show note content` into nested sub-panels without updating `icons-select` and `notion-gaps` tests. | Unify all `.acts .pb` icon wrappers to use `.bi` (same width) and update the two Playwright tests to match the nested panel UX. |
| **D8** | Medium | `src/js/export.js:58,100,217,271,371` & `src/js/db-csv.js:73` | (1) CSV formula injection guard (`^\s*[=+\-@]`) misses leading `\t` and `\r`; (2) `exportPageMd` (`100`) leaves unescaped `[` / `]` in folder child titles; (3) `export.js:217` math regex breaks if inner text contains `<`; (4) `import-notion.js:494` buffers unbounded responses in memory when `Content-Length` is omitted before checking `NOTION_FILE_MAX`. | Extend CSV formula prefix regex to `/^[\s\t\r]*[=+\-@]/`; escape Markdown link brackets in folder titles; stream-cap `fetch` reads in `import-notion.js` at `NOTION_FILE_MAX`. |

---

## 🎨 8. CSS, Responsive Layout, Z-Index & Touch Targets (`src/css/`)

| ID | Severity | File & Line | Defect & Root Cause | Fix Plan |
| --- | --- | --- | --- | --- |
| **CSS1** | High | `src/css/responsive-print.css:2` | `body:not(.side-hidden) main.main:not(.mo-note-leaving){display:none}` hides `main.main` whenever viewport narrows `<= 900px` without `.side-hidden` already set (e.g., resizing from desktop to 794px leaves active note/DB hidden, causing `tests/final-db-peek-scroll-tabs-timeline-print.test.js:96` to measure `cols: 0, over: 0` before `@media print` restores `display:block`). | Synchronize `.side-hidden` cleanly on viewport resize across `900px` in `view-shell.js` (`sideNarrowInit`) when a note is actively open. |
| **CSS2** | Medium | `src/css/ai-chat.css:2,9` vs `export-import.css` (`.imp-pill`) | `.imp-pill` (`z-index: 70`) sits in the bottom-right corner directly above `.ai-fab` (`z-index: 44`), `.ai-panel` (`44`), `.menu` (`50`), and `.dbpop` (`55`), obscuring controls during large imports. | Offset `.imp-pill` (`bottom: 72px` when `.ai-fab` is shown, or dock inside footer/banner) and review global z-index stacking table. |
| **CSS3** | Medium | `src/css/responsive-print.css:2,5` | Mobile interactive buttons (`.tnode .ta button` `26x26`, `.topbar > .tb-btn` `36x34`, `.mode-btn` height `32px`) fall short of the `44px` minimum touch-target guideline documented in `AGENTS.md`. | Expand hit areas (`min-width`/`min-height: 44px` or padding/pseudo hitboxes) on `@media (max-width: 900px)`. |
| **CSS4** | Low | `src/css/db-subitems-deps.css:37-39`, `gutter-select.css:23`, `ai-chat.css:61`, `export-import.css:143`, `AGENTS.md` | (1) Print rules for chart/form classes (`.ch-set`, `.fm-bar`, `.tl-barx`) live inside `db-subitems-deps.css` instead of `db-view-chart.css` / `db-view-form.css`; (2) inline code uses hardcoded light-mode hex `#eb5757` / `#c7254e` instead of dark-safe CSS custom property; (3) `AGENTS.md` still references removed `src/css/cloud.css`. | Move misplaced print rules, extract `--inline-code-fg` token for light/dark contrast, and remove stale `cloud.css` reference from `AGENTS.md`. |

---

## 🧩 9. Orphaned Prototypes & Playwright Suite Drift

### Secondary Prototype Folders (`solidjs/`, `uniwind/`)

| Folder | Observed State | Issues Found |
| --- | --- | --- |
| `solidjs/` (`18` files under `src/`) | Unbuilt Vite + SolidJS prototype (`solidjs/package.json`); excluded from root `tools/build.mjs` and CI | Reproduces the `safeHttpUrl` control-character scheme bypass (`solidjs/src/store.ts:30-38`) |
| `uniwind/` (`12` files under `src/`) | Unbuilt Expo + Uniwind React Native prototype (`uniwind/package.json`); excluded from root APK `build.mjs` and CI | Hardcodes stale server URL `DEFAULT_SERVER = 'https://offidia.advancequiz.cloud'` (`uniwind/src/store.tsx:8`) |

### Playwright Baseline Failure Classification (`108` total: `89` passed, `19` failed)

Baseline captured on committed `offidia.html` before working-tree fixes (`NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs --no-check --jobs 6`):

| Category | Count | Suites | Classification & Action |
| --- | --- | --- | --- |
| **Real regressions / bugs** | `3` | `button-sync-mermaid` (`Ctrl+Z` blocked on todo checkbox, **E1**), `trash-template-history` (template chip keeps `"New note"`, **E2**), `final-db-peek-scroll-tabs-timeline-print` (`main.main` hidden at `794px` resize, **CSS1**) | Fix root bugs in `src/js/events.js`, `src/js/page-templates.js`, and resize handling for `responsive-print.css` |
| **Mixed UI drift + 2px icon bug** | `2` | `icons-select` (`950` vs `952` alignment **D7** + removed `.dbpop select`), `notion-gaps` (`Show note content` moved under `Layout` **D7**) | Fix `.bi` wrapper consistency in `db-popovers.js`, update assertions for sub-panel UI |
| **Working-tree / `HEAD` build break** | `1` | `doc-assets` (step 10 failed `node tools/build.mjs --keep-doc` due to `settings-panel.js:39` SyntaxError) | Resolved once `settings-panel.js` & `i18n-en.js` working-tree issues (**B1**, **B2**) are fixed cleanly |
| **Intentional spec shifts (stale tests)** | `12` | `ai-agent`, `ai-agent-more`, `ai-agent-db`, `ai-models`, `ai-providers` (5 CommandCode/Ollama suites); `ai-chat` (FAB hidden in `assistant.css`); `doc-icon`, `page-icons`, `page-look`, `twemoji` (4 letter-N favicon freeze suites); `app-update`, `mobile-touch` (stale `advancequiz` route mock + `boot.js` hard-gate early exit) | Update test suites to assert current specs (or archive retired favicon tests) |
| **Needs targeted recheck after build fix** | `1` | `emoji-date-sanitize` | Verify exact failing assertion once clean build succeeds |

---

## 🛠️ 10. Ordered Remediation Roadmap

### Tier 0 — Immediate Stop-Ship Fixes (Before Any Commit or Deploy)
- [ ] **Remove hardcoded R2 credentials** (`server/src/r2.ts:6-9`), read strictly from environment variables, and **rotate the R2 key pair**.
- [ ] **Remove fake storage UI & prune unused i18n keys** (`src/js/settings-panel.js:51`, `src/css/popups.css:67-68`, `src/js/i18n-en.js`): remove hardcoded `9 GB / 10 GB` card (or wire real server storage telemetry) and run `node tools/i18n.mjs --sync && node tools/i18n.mjs --check`.
- [ ] **Commit working-tree syntax fix cleanly** (`src/js/settings-panel.js:39`) so `HEAD` matches the passing build (`node tools/build.mjs --keep-doc`).

### Tier 1 — Security, Data Integrity & Core Crash Fixes
- [ ] **Sanitizer hardening** (`src/js/core-sanitize.js:13-26`, `solidjs/src/store.ts:30-38`): strip control chars/whitespace before URL scheme checking; enforce `httpUrl` on `block-media.js` bookmark `thumb`.
- [ ] **R2 Asset fallback & memory safety** (`server/src/index.ts:889-940`, `server/src/r2.ts:55-58`): fall back / return `502` on non-404 R2 HTTP errors (`>= 400`), eliminate duplicate `r2Has` `HEAD` on `PUT`, and bound upload buffering.
- [ ] **Todo Checkbox Undo fix** (`src/js/events.js:86`): allow `Ctrl+Z` / `Ctrl+Y` when focused on `<input type="checkbox">` (non-text `INPUT`).
- [ ] **Android FGS crash fix** (`android/.../UsagePollService.java:104-105`): guard `FOREGROUND_SERVICE_TYPE_SPECIAL_USE` behind `Build.VERSION.SDK_INT >= 34`.

### Tier 2 — Android Background Sync & Reminder Fidelity
- [ ] Replace `UsagePollService.maybeFetch()` 1-hour `sync_token` + 20 MB/60s polling with fresh Firebase token retrieval / lightweight delta endpoint + atomic `SharedPreferences` rule updates (`commit()`).
- [ ] Fix `build.mjs:26` / `viewer.js` non-todo **Done** notification reschedule loop (`ackReminders` -> stop rescheduling), `todo-remind.js` `rebuildPop` trigger state reset + `25:99` time bounds, `mention-date.js` synced trigger deduplication, `OffidiaNative.listApps()` 300-entry pre-dedupe truncation, `UsagePollService` monochrome icon + tap `PendingIntent` collision, and remove dead `OffidiaCredentials.java`.

### Tier 3 — Editor, Database, Import/Export & Responsive UI Polish
- [ ] Fix `db-calc.js:58` (`d.slice(0, 10)`) `NaN days` on `YYYY-MM-DDTHH:MM`, `page-templates.js:199` default `"New note"` title replacement, `db-multiselect.js` `dbLockGuard`, `db-row-templates.js` synced ID cloning, `db-automations.js` `multi_select` UI, `db-peek.js` / `db-colorder.js` `pointercancel`, `import-notion.js` 403/404 14-day cache trap & streaming file cap, and `export.js` / `db-csv.js` `\t`/`\r` CSV escaping + folder Markdown escaping.
- [ ] Fix `db-popovers.js:395-410` `.acts .pb` icon alignment (`bi`), narrow-viewport resize handling (`responsive-print.css:2` + `view-shell.js`), `.imp-pill` / `.ai-fab` overlap, 44px mobile touch targets, `sync-file.js:57-68` overwritten tooltip, and `build.mjs` / `pwa/sw.js` build-target & cache versioning.

### Tier 4 — Test Suite Alignment & Hygiene
- [ ] Archive or remove unmaintained `solidjs/` / `uniwind/` prototypes (or move out of active repo confusion) and remove legacy `firebase-messaging-sw.js` + `AGENTS.md` `cloud.css` note.
- [ ] Update the `12+` stale Playwright suites (`ai-*`, favicon freeze, `app-update`, `icons-select`, `notion-gaps`) so CI runs a clean, trustworthy regression signal.

---

## 🧪 Verification Summary & Open Limits

| Check / Command | Target State | Exit / Outcome | Key Observation |
| --- | --- | --- | --- |
| `node tools/build.mjs --check` | Working tree (`1.4.179`) | Exit `0` | `Match: offidia.html = src (Version 1.4.179, css 56, js 144, 3673177 bytes, sha256 423412d9c2cac742)` |
| `node tools/i18n.mjs --check` | Working tree | Exit `0` | `Sources used: 2551 · en: missing translations 0 · unused translations 2` |
| `node tools/icons.mjs --check` | `HEAD` (`0f090d0`) | Exit `0` | `Icon check: 149, none missing` |
| `node --check src/js/settings-panel.js` | Working tree | Exit `0` | Syntax valid locally; `HEAD` `0f090d0` failed at line `39` |
| `NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs --no-check --jobs 6` | Prior `offidia.html` (pre-working-tree) | Exit `1` (`89/108` pass) | `4,189 / 4,229` assertions passed; `19` failed (`doc-assets` failed `--keep-doc` due to `HEAD` `settings-panel.js:39`; others categorized in §9) |
| `grep -rnE "skip\(|todo\(|\.only\(|FIXME|TODO" tests/ src/ server/src/` | `HEAD` (`0f090d0`) | Exit `0` (0 issues) | Zero skipped/pending tests or `TODO`/`FIXME` markers |
| Android Gradle build / live FCM / live Render deploy | Not run | Unverified live | Native Java fixes & `UsagePollService` runtime require JDK 21 + physical Android 10–14 device pass |

*Audit constraints respected: zero source files modified; only this report was added under `docs/`.*
