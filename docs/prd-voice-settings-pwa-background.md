# PRD — Voice dictation, topbar, settings/PWA/icons, background sync & app-open reminders

## 1. Status

- Owner: user (Bengali dictation, this chat, tasks T1–T5) + plan session `ses_d7c7cd1e2ffem474o5XbKBZb0j` ("ব্যাকগ্রাউন্ড সিঙ্ক ও রিমাইন্ডার"), deep-research final message.
- Status: approved-for-build with recorded defaults (§15). Date: 2026-12-17. Rev 1.
- Lane C: user supplied a finished plan (referenced session); this PRD expands it, keeps its wording as intent source.
- Prior uncommitted work in tree (T1/T2/T4/T5/T6 mobile fixes, 18 files) is preserved; this PRD builds on top, never reverts it.

## 2. Problem and intent

- T1 (user words, paraphrase): attach Meta Muse Voice Transcribe (`wss://api.meta.ai/v1/asr/realtime`) via WebSocket. Speak → realtime transcript appears as text in the assistant input → user checks → presses Send. Long continuous speaking must not break. For all assistant surfaces.
- T2: AI assistant must work reliably everywhere; a dictated instruction becomes one text message; assistant then acts agentically — multiple tool calls, multiple file edits in one turn.
- T3: on mobile (393px example), topbar shows only the current note's name (no ancestors), plus ⋯, plus an outside Assistant button (inside ⋯ may stay too), plus Edit.
- T4a: sidebar Settings button on desktop and mobile → popup, bottom sheet on mobile. Feature toggles live there: e.g. double-click a note in reading mode auto-enters edit mode. Theme (dark/light) moves into Settings. Future toggles will land here.
- T4b: Settings panel needs PWA install. Installed PWA must behave like the web app; internal updates must reach the PWA (no stale/separate version). Replace favicons with the Router Notes letter-N icon from mcp-router; web favicon must stay constant (no automatic per-page change).
- T5: implement the referenced session plan: background sync, real timed reminders with app closed (Firebase push, text-image notification), and app-open-triggered reminders (e.g. open Blinkit → remind "order garbage bags"), plus camera capture into notes.

Evidence: session plan + deep-research message (same session); Meta docs https://dev.meta.ai/docs/speech-to-text (fetched this session); code evidence §13.

## 3. Users and jobs

Single owner-user, phone (Android APK) + desktop browser. Jobs: dictate instructions hands-free; trust assistant to execute multi-step edits; read current note title at a glance; flip feature/theme switches in one place; install app to home screen; get reminded on time even with app closed; get reminded when opening a chosen app.

## 4. Goals, non-goals, anti-goals

Goals (falsifiable):
- G1: mic button in assistant panel; 60s Bengali+English mixed speech → final text in input, interim updates ≥1/sec, zero auto-send.
- G2: ≤900px topbar visible items: back toggle, current note name only, Assistant, ⋯, Edit/Done. Ancestor crumbs hidden.
- G3: sidebar gear opens Settings (popup desktop, bottom sheet ≤900px) with working theme selector, double-click-to-edit toggle (default off = today's behaviour), voice-key field, PWA install button when installable.
- G4: served origin installs as PWA; relaunch after a new deploy shows new build without manual cache clear (network-first HTML in SW).
- G5: tab favicon constant letter-N at every page/doc icon state.
- G6: with service-account JSON present, `POST /api/push/test` returns FCM message id for a registered device token; without it, endpoint returns exact disabled error, app unaffected.
- G7: trigger reminder `{trigger:{pkg,when:'open'}}` round-trips cleanRemind → collect → native rules; opening target app fires ≤15s later on device (device pass may be blocked, §14).

Non-goals: server-hosted PNG canvas dependency; iOS PWA quirks beyond standard manifest; diarization; word timestamps (API has none).
Anti-goals: auto-sending dictated text without user pressing Send; silently stale PWA serving old HTML; committing any secret (API key, service-account JSON) to git; promising background behaviour Android forbids (Force Stop).

## 5. Appetite and constraints

- Stack unchanged: single-file `src/` app, Bun/Elysia server, Capacitor Android (JDK 21), no new npm dependency anywhere (FCM sender manual crypto; PNG-on-push deferred).
- Prior frozen contracts stay: Mongo-only mobile, no OTA, `offidia.html`/`www/` gitignored build outputs, soft-gate auth exception untouched.
- Voice key: build-time embed placeholder `__OFFIDIA_META_ASR_KEY__` via `tools/assemble.mjs` env pattern (same as `__OFFIDIA_CC_KEY__` `:78-81`), value from local gitignored file `~/.config/offidia/meta-asr.key` (mode 600) read into env at build time by operator; Settings field overrides locally (`offidia:meta-asr-key`, excluded from prefs sync like provider keys). Key value never printed, never committed, never in this PRD.
- Android limits are constraints, not bugs: Force Stop blocks everything until reopen; `specialUse` FGS is the only boot-restartable type; usage access/battery/exact-alarm are manual special-access grants — app can only deep-link.

## 6. Functional requirements

Voice (T1):
- FR-1 Mic button in assistant input row (`.ai-cbar`, before Send), `aria-label` visible for bridge snapshot. Tap toggles dictation. While listening: button active state; tap again stops.
- FR-2 Capture: `getUserMedia` → AudioContext → resample to 24kHz mono int16 LE → binary WS frames ~80ms. Handshake first text frame within 10s: `authorization.accessToken="Bearer <key>"`, `audioEncoding:"PCM_24KHZ"`, `model:"muse-voice-transcribe-1.0"`, `mode:"PUSH_TO_TALK"`, `partialMode:"CUMULATIVE"`, `emitAudioProgress:false`, `languageBias` from `offidia:stt-lang` pref (bn-IN→Bengali, +English), `keywords` Offidia terms. Audio only after handshake ack (frame with `sessionId`, no `type`).
- FR-3 Partials (CUMULATIVE) replace an interim segment anchored at caret in `P.input`; interim never auto-sends. Stop → send `{"type":"endStream"}`, keep socket open, `final:true` transcript (PUSH_TO_TALK) commits as final text, server closes 1000. Error event/close ≠1000 → toast exact message, typed text preserved.
- FR-4 Long dictation: session continues while mic on (silence frames keep flowing); auto-stop+reconnect not needed under 60min product cap; single PUSH_TO_TALK turn may run many minutes. Textarea scrolls (existing 200px autosize cap acceptable).
- FR-5 No mic/key/no-HTTPS → button disabled or toast explains; existing `SpeechRecognition` reminder-popover flow untouched.

Assistant reliability (T2): no behavioural change; verification only — dictate→send→multi-tool turn, approvals unchanged (dictated text gets no bypass). FR-5b: test asserts multi-edit turn still completes (existing ai-agent tests).

Topbar (T3):
- FR-6 ≤900px: crumbs render current page only (hide ancestors + separators via narrow CSS or narrow branch). Desktop trail unchanged.
- FR-7 ≤900px: `ai-top-btn` visible (remove `display:none` for it in narrow rule), placed before ⋯ as today (`view-shell.js:65-66`); ⋯ menu keeps its Assistant item (user: inside+outside both fine). Order visible: toggle, name, Assistant, ⋯, Edit/Done. `updBadge`/`discardBtn` stay conditional-hidden as today.
- FR-8 Desktop ≥901px topbar unchanged.

Settings (T4a):
- FR-9 Gear button in sidebar footer `.ws-actions` (`view-shell.js:43-45`; avoids `sideHeadFit` header crowding) with `aria-label="Settings"`, icon `settings`. Opens settings popup (`modal()`; ≤900px existing CSS makes it bottom sheet).
- FR-10 Settings content: Appearance — System/Light/Dark segmented calling `setTheme` (`theme.js:31-42`); Features — "Double-click to edit" toggle pref `offidia:edit-dblclick` default off, stored `lsSet(key,on?null:false)` pattern; Voice — Meta ASR key password field (masked, local only); App — Install PWA button (FR-12).
- FR-11 Double-click-to-edit ON: `dblclick` on page body in view mode calls `enterEdit()` and places caret/focus in clicked block where existing handlers allow. OFF: no behaviour change (only existing image-lightbox dblclick). Gate in the shared enter path, not only mode button.
- Theme continues to live in `openThemeMenu`/document-menu settings too (no removal).

PWA + icon (T4b):
- FR-12 `beforeinstallprompt` captured early (inline head script in `src/index.html` storing event on window); Settings Install button calls `prompt()` when available; when already installed or unavailable shows exact state text. Manifest at origin root `/manifest.webmanifest`: `name Offidia`, `display standalone`, `start_url /`, `scope /`, icons 192/512 (any) + maskable 512.
- FR-13 Service worker at origin root merges: PWA cache (network-first for HTML/navigations, cache-first static,DB-cleanup on activate by version) + FCM `onBackgroundMessage` handler (from `firebase-messaging-sw.js:23-26`; single SW per scope — no second registration). Registered from `src/` boot code when served over http(s); `file://` and single-file downloads degrade silently (existing FCM behaviour).
- FR-14 Served both origins: backend routes in `server/src/index.ts` (`/manifest.webmanifest`, `/sw.js`, icon PNGs) and files copied into `www/` by builds for `serve.mjs`. Web build rebuild last (root `build.mjs` overwrites `www/index.html`).
- FR-15 Icon: original letter-N master `resources/router-notes-icon.svg` (dark rounded square, bold N). No file exists in mcp-router (verified: no N asset; agent-native `favicon.png` is "AI" monogram, rejected). Favicon constant N: `updateFavicon` frozen to always set N (no per-page/doc swap), `logo.js:19` initial set replaced. In-app doc-icon notebook logo unchanged. Android launcher regenerated from N master if icon-generation tooling exists in repo; else launcher unchanged this rev (documented).

Background sync + push (T5 Task 1):
- FR-16 Server: `PushToken` `{_id:sha256(token),token,owner,utcOffsetMin,platform,updatedAt}`, `PushSent` claim-before-send. Routes `PUT/DELETE /api/push/register` (auth; owner = verified email stash in `onRequest`, `local` in loopback/demo), `POST /api/push/test` (caller tokens only). FCM HTTP v1 sender manual JWT via `node:crypto`, token cache like cert cache; absent/invalid service account → `fcmEnabled=false`, warn once, endpoints return `503 {enabled:false,error}`.
- FR-17 Scheduler: 60s tick after `listen`, `unref()`, reentrancy guard. Extract reminders from live pages (`page.remind`, any-block `remind` skip checked todo, `<time data-date data-remind>` chips; skip template/archived-descendant). `atUTC = wallclock − ownerOffset − rm`. Catch-up window `now−10min..now`. Notification payload (title/body/image optional), data ids. Prune token on `UNREGISTERED`.
- FR-18 Client: web (`fcm-push.js`) and APK (`viewer.js`) registration also call register endpoint with `utcOffsetMin = -new Date().getTimezoneOffset()`; re-register on boot. Local alarms unchanged as backup channel.
- FR-19 Env: `FCM_SERVICE_ACCOUNT_PATH` (default `~/.config/offidia/firebase-service-account.json`), `FCM_PROJECT_ID` fallback `offidia-notes` (from SA `project_id`). Names added to `server/.env.example`; values never logged.

App-open triggers (T5 Task 2):
- FR-20 Model: `cleanRemind` (`todo-remind.js:7-15`) accepts optional `trigger:{pkg:string 1..128, when:'open'}`; valid with or without date (date = not-before gate when present). Timed collection unchanged for date-only. New `collectAppTriggers()` mirrors sources, key includes pkg. Index doc comment `src/index.html:36-37` updated.
- FR-21 AI `set_reminder` gains `trigger_pkg` param passed through `cleanRemind`; unknown package → assistant asks user to pick from native `listApps`, never invents pkg.
- FR-22 Native plugin `OffidiaNative.java` (+ `UsagePollService.java`, `BootReceiver.java`), registered `MainActivity.java`; methods `status/listApps/setRules/startMonitor/stopMonitor/openUsageAccessSettings/openBatterySettings`. Manifest: `PACKAGE_USAGE_STATS`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`, service type `specialUse` + subtype property, boot receiver, `<queries>` MAIN/LAUNCHER. Poll `queryEvents(now−60s,now)` every 5s in `START_STICKY` service, rules in SharedPreferences `offidia_native_rules`, debounce once per app-open session, tap opens Offidia at pageId, notification text-image = native Canvas bitmap BigPicture (local channel).
- FR-23 JS bridge: after boot/foreground/doc change pass triggers to native (same cadence as `viewer.js:52` timed reminders); timed payload excludes trigger-only entries (no `at` re-scheduling loop).
- FR-24 Settings mobile rows (in T4 settings popup, only when native plugin present): Notifications / Usage access / Battery / Exact alarms / Background monitor status + open-settings buttons + "Send test notification" (FR-16 test endpoint). Camera row only if native camera added (it is not; see FR-25).

Camera (T5):
- FR-25 `pickImages()` file input gets `capture="environment"` on touch devices; existing `insertImages()` path inserts photo. No new dependency. Device verification may be blocked (§14).

## 7. Quality bar

- Voice latency: first partial ≤2s after speech start on broadband (Meta-side, best effort; client shows listening state immediately).
- Security: no secret in git/`src/` literals (placeholder only), key files mode 600 outside repo, push tokens never logged, register endpoint auth-required and owner-scoped delete.
- A11y: icon buttons ≥36px narrow tiles existing contract, all new buttons `aria-label`, settings toggles real checkboxes/buttons with `aria-pressed`/checked state.
- Perf: SW cache never serves stale HTML on navigation (network-first); voice interim writes throttle to animation frame.
- i18n: all new strings via `tt()` + `tools/i18n.mjs --sync` slots.

## 8. Surfaces and flows

- Assistant panel: mic toggle → listening (partial text grows in input) → stop → final text → user edits → Send (existing flow). Error/no-key states toast.
- Topbar ≤900px: back, name, Assistant, ⋯, Edit. Desktop unchanged.
- Settings popup/sheet: Appearance, Features, Voice key, Install app, (mobile native rows when plugin present). Empty/error: test-send result line shows exact FCM error or disabled reason.
- PWA: first visit → Settings → Install → OS prompt → launch standalone; updates arrive next navigation (SW network-first + waiting-worker activate).
- Reminder popover/AI: trigger picker from native app list when present; harmless text field fallback when absent.

## 9. Data and contracts

- `remind` += optional `trigger:{pkg,when:'open'}`. Backward compatible: old builds strip unknown field on normalize (data loss only downgrade, same as any field addition).
- Prefs: `offidia:edit-dblclick` (global sync, default off/absent), `offidia:meta-asr-key` (local only, add to `PREFS_EXCLUDE`).
- Server collections `PushToken`, `PushSent` (unique `_id` claims). Endpoints above; auth = existing `onRequest`.

## 10. Integrations and dependencies

- Meta Model API ASR (external, $0.18/h audio, 60min session cap, 429 backoff): failure → toast, typed text preserved, SpeechRecognition path untouched.
- Firebase FCM HTTP v1: absent SA → disabled state; device token stale → pruned on UNREGISTERED.
- Android platform: special-access grants manual; Force Stop unfixable by design.

## 11. Scope (ambition pass)

Must: FR-1..FR-25 minus device-only verification. Should: reminder popover app picker UI (native list when present). Could: voice reuse in reminder popovers (drop first); ENDPOINTING mode (drop — PUSH_TO_TALK fits long dictation). Won't: server canvas PNG dep (revisit when user approves dep); AccessibilityService detection (fallback only if polling misses on device); granting all Android permissions (limited list only); changing in-app doc logo.

## 12. Risks, alternatives

- Browser-direct WS exposes build-embedded key to bundle readers (same accepted exposure as `__OFFIDIA_CC_KEY__`); server proxy rejected this rev (new route+auth surface, session plan scope).
- Android WebView `getUserMedia` may need permission bridge; unverified without device — desktop Chrome verify + APK compile only this rev.
- Boot-start FGS exemption unverified pre-device; catch exception, fall back to exact-alarm deferred start.
- Dual SW conflict avoided by merging FCM into PWA SW (alternative two registrations rejected: one wins per scope).
- `1w` AI-param mismatch pre-existing (`ai-agent.js:448`) — not replicated for trigger.

## 13. Verification and traceability

| FR | Files | Verify |
|---|---|---|
| 1-5 | new `src/js/meta-asr.js`, `ai-chat-panel.js`, `tools/assemble.mjs`, `order.txt` | build check; headless test `tests/voice-dictation.test.js` (stub WS via fake socket injected, assert handshake shape no key value, partial→interim, final commit, no autosend) |
| 6-8 | `responsive-print.css`, `view-sidebar.js` | `sidebar-sections` + visual probe 393px screenshots |
| 9-11 | `view-shell.js`, new `settings.js`?, `theme.js` reuse, `app-mode-save.js` funnel | `tests/settings-panel.test.js` (gear opens, theme set persists, toggle default off, dblclick on→edit) |
| 12-15 | `src/index.html`, `sw.js` (new root asset served/copied), `server/src/index.ts` routes, `serve.mjs`, `logo.js`, `view-page-look.js`, `resources/router-notes-icon.svg` | PWA headers 200 on backend+serve origins; favicon constant across two pages with different page icons |
| 16-19 | `server/src/index.ts`, `server/.env.example`, `fcm-push.js`, `viewer.js` | server unit-ish test via `mongo-sync` harness additions or curl register/test disabled-state; scheduler due-window unit by extraction fn |
| 20-24 | `todo-remind.js`, `mention-date.js`, `ai-agent.js`, `viewer.js`, android java x3, `AndroidManifest.xml`, `MainActivity.java` | `todo-remind.test.js` additions (trigger round-trip, collect, AI param); APK compile JDK21 |
| 25 | `block-image.js` | code check + existing image tests |

## 14. Rollout

Order: voice → topbar/settings → PWA/icon → server push → triggers/native → camera attr → keyed web rebuild last → APK build. Rollback: each slice independent commits (none committed yet by user instruction from prior round — commit only when user asks). Device pass (install APK, grant usage access, Blinkit-open test, reboot test, live FCM test with supplied SA) remains pending hardware + SA file.

## 15. Open questions — decided defaults (user may override)

1. FGS `specialUse` persistent notification accepted? Default YES (only boot-restartable type, Android-forced).
2. FCM push image: server canvas dep vs icon+big-text? Default icon+big-text on push, native-drawn bitmap locally. Canvas dep only on explicit approval.
3. Firebase SA JSON supplied? Default: code-complete disabled state; user places file at `~/.config/offidia/firebase-service-account.json` to enable live send.
4. Limited permission list vs all permissions? Default limited list.
5. Voice mode: PUSH_TO_TALK single long turn (not ENDPOINTING) — fits "speak long, then send".
6. Trigger fires once per app-open session (native debounce), date optional gate.

## 16. Implementation contract

1. Never print/commit the ASR key or SA JSON; builds read env/file outside repo.
2. New JS file → line in `src/js/order.txt` before its users; run `tools/i18n.mjs --sync` after new `tt()` strings; rebuild desktop + keyed web (keyed last before handback).
3. One writer at a time; preserve prior T1-T6 dirty changes and external archive changes.
4. Every slice leaves a test or assert self-check; run focused suites + `node tools/build.mjs --check`.
5. Update `AGENTS.md` closeout (settings, voice, PWA, push) in same final step.
