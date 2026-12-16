# PRD — Agent-Native Frontend Port (`agent-native/`)

## 1. Status

- Owner: Offidia frontend. Status: approved for build. Date: 2026-12-15. Rev 1.
- Plan source: planning turn 2026-12-15 (approved in chat). Request: Bengali voice brief, frontend-only port into new `agent-native/` folder, agent-native conversion, Capacitor app last, backend unchanged.
- Related: `docs/prd-offidia-mongodb-backend.md`, `docs/prd-todo-reminders.md`, repo `AGENTS.md` (mobile section).

## 2. Problem and intent

User words, translated: create folder `agent-native`; port only frontend there; convert frontend to agent-native (sidebar, AI, everything convertible); build app finally through Capacitor; backend stays as is.

Evidence: frontend is vanilla JS/CSS concatenated by `tools/build.mjs:19-25` (`--src/--out` at `:52-60`); backend API is `server/src/index.ts:416-677`; existing AI is client tools + SSE (`src/js/ai-chat.js:147`, `src/js/ai-agent.js:200`).

## 3. Users and jobs

- Single workspace owner (Firebase allowlist, `server/src/index.ts:392-402`): write notes/to-dos/databases, ask assistant about current page, hand assistant tasks, get reminders.
- Job: same jobs as desktop Offidia, plus assistant that can see and act on current screen.

## 4. Goals, metrics, non-goals

Goals (falsifiable):
- G1 `agent-native/` builds standalone; `git status --short server/ src/` shows no changes from this work.
- G2 Existing tests subset pass on agent build (exit 0, except known pre-existing `app-update.test.js` title assert).
- G3 Capacitor debug+release APKs build with JDK 21.
- G4 Visual QA at 375/768/1440/1920, light/dark, drawer open/closed, no console errors.
Non-goals: backend change, sidecar BFF, React rewrite, iOS, server-side AI proxy, background cron.
Anti-goal: a copy that silently diverges from `src/` (mitigated by sync rule, §13).

## 5. Appetite and constraints

- Frontend-only folder `agent-native/`. `server/` untouched.
- One-scope build rules stay: no modules, unique top-level names, `order.txt` insertion (`tools/build.mjs:91-102`).
- Design parity rule (repo `AGENTS.md`): shared CSS only, no mobile-only design branches.
- Server CORS allows only `Origin: https://localhost` (`server/src/index.ts:357-359`). Web preview needs same-origin proxy, not server edit.
- White-label: new identifiers `assistant_*`, never `agent_*` on surfaces (agent-native skill Rule 2).

## 6. Functional requirements

- FR-1 Copy: full `src/` copy to `agent-native/src/` builds via `node tools/build.mjs --src agent-native/src --out agent-native/www/index.html` keyed build (`OFFIDIA_CC_KEY` from existing local source, never printed/committed). Verify: build exit 0, placeholder absent, builtin length > 0 (boolean probe, value never printed).
- FR-2 Shell: topbar height 46px token, original parity (agent copy only), assistant toggle button wired to `aiChatToggle()` (`ai-chat-panel.js:42`), FAB hidden, `aria-pressed` synced in `aiChatSync()`. Verify: visual QA + click test.
- FR-3 Tokens: alias vars (`--background:var(--bg)` etc.) in `base.css`; `.dark/.light` class toggled in `applyTheme()` beside dataset (`theme.js:26`). Dark media rewriting unchanged. Verify: light/dark screenshots.
- FR-4 Bridge: new `assistant-bridge.js` registers `view_screen`, `ui_action`, `list_reminders` into existing tool loop. `tabId` in `sessionStorage`; snapshot = page id/title, headings, open dialog, visible controls; dispatch via native value setter + `input`/`change`; `MutationObserver` settle 110ms/700ms; destructive actions never auto-confirmed; ack returns locally (no server route). Verify: test file + manual prompt.
- FR-5 Reminders reuse: `list_reminders` returns `collectReminders()` (`mention-date.js:168`) items. No fake cron. Closed-app alerts stay existing FCM/local notification path in `viewer.js`.
- FR-6 CSV guard: both `cell()` helpers (`db-csv.js:73`, `export.js:57`) prefix `'` when text (after leading whitespace) starts with `= + - @`, numeric strings exempt. Verify: `tests/agent-native-bridge.test.js`.
- FR-7 Web serve: `agent-native/serve.mjs` serves `www/` and proxies `/api/*` to `SERVER_URL` (default `https://offidia.advancequiz.cloud`), forwarding `Authorization`. Verify: curl `/api/health` through proxy = 200.
- FR-8 Native share: `assistant-share.js` helper used by export save paths when Capacitor Filesystem present; web anchor download fallback unchanged. Verify: code inspection + web download still works (native unverified without device, labelled).
- FR-9 Capacitor: `agent-native/` package Capacitor 8 same pins as `mobile/package.json:10-21`; `appId tc.wo.limdh.offidia` (same signing identity, updates existing installs — decided default); android shell copied from `mobile/android/`; signing reads original `mobile/android/keystore.properties` by relative path, no secret copy. `OffidiaCredentials` kept in copied shell (no JS callers found; removal out of scope).
- FR-10 OTA safety: agent `viewer.js` meta URL points to `/agent-native/ota.json` (404 today → `fetchMeta` returns null, `viewer.js:31-34`). Agent build must never OTA onto old `mobile/` build.

## 7. Quality bar

- A11y: buttons ≥44px targets where newly added, `aria-label` via `tt()`, `aria-pressed` on assistant toggle.
- Responsive: 375/768/1440/1920 visual QA; sidebar edge-swipe ≤760px unchanged (`view-shell.js:230-281`).
- Security: no builtin AI key in agent output; no new `innerHTML` sinks; CSV guard FR-6; no secret files copied (.jks/keystore.properties stay single copy in `mobile/`).
- Performance: no new runtime deps; bridge snapshot capped (headings ≤20, controls ≤40).

## 8. Surfaces and flows

- App shell (sidebar + topbar + page): unchanged states (loading/empty/error via existing sync), topbar gains assistant button.
- Assistant drawer (`section.ai-panel[role=dialog]`, `ai-chat-panel.js:87-120`): existing greetings/chips/model selector; bridge adds screen context tools. Permission-denied: existing approval modes (`ai-agent.js`) unchanged; bridge destructive guard extra.
- Reminders inbox: existing (`openReminderList`), bridge tool read-only.
- Web preview: `serve.mjs` same-origin. Capacitor: `https://localhost` origin + `MONGO_BASE` absolute (`sync-mongo.js:33`), allowed by `APP_ORIGIN`.

## 9. Data and contracts

- No schema change. Doc format `{format:'offidia/notes',pages,assets}` unchanged (`core-base.js:4`).
- Backend endpoints consumed unchanged: `/api/docs*`, `/api/assets/*`, `/api/prefs/:scope`, `/api/chats/:docId`, `/api/health` (`server/src/index.ts:418-677`).
- Auth: Firebase ID token Bearer via `mongoFetch` (`sync-mongo.js:42-53`); native `OffidiaAuth` plugin in app.

## 10. Integrations and dependencies

- AI providers: client-direct (existing design, keys in localStorage). Failure: provider errors mapped by existing code. Fallback: none added.
- Firebase Auth domains/SHA fingerprints: console-side, pre-existing pending user step. Failure: web sign-in popup blocked on new domain; native plugin path bypasses.
- Capacitor plugins: same set as `mobile/package.json`.

## 11. Scope table (ambition pass)

| Candidate | Class | Reason |
|---|---|---|
| Full frontend copy + build | Must | Core request |
| Assistant screen bridge | Must | Agent-native conversion core |
| Topbar assistant entry, 46px shell tokens (original parity) | Must | Agent-native look |
| Capacitor Android build | Must | Requested last step |
| CSV formula guard | Should | Small security fix found in research (`db-csv.js:73`) |
| Native share bridge | Should | Export in WebView unreliable otherwise |
| Background cron scheduled prompts | Won't | Needs server worker; backend untouched |
| Sidecar BFF/sqlite sessions | Won't | No consumer; duplicates existing `/api/chats` |
| React/Rsbuild rewrite | Won't | 139-file vanilla app; huge rewrite, parity rule |
| Bare-HSL token swap, forced navy panel | Won't | Breaks house look/parity (`base.css:2-5`) |
| iOS app, server AI proxy, rename `ai-*` files | Won't | Out of request; legacy names allowlisted |

## 12. Risks and alternatives

- Drift `src/` vs `agent-native/src/`: sync rule in `agent-native/AGENTS.md` + `diff -rq` gate.
- Builtin AI key injection (`tools/assemble.mjs:77-82`): keyed build embeds deployment key (extractable from bundle/APK by design; per-user stored key wins); boolean probe verifies; never split keyed output.
- OTA cross-update agent↔mobile: FR-10 meta URL split.
- Release signing path: read original properties; if `storeFile` relative fails, symlink jks into agent android app dir (gitignored), never copy bytes.
- Alternative BFF rejected (§11). Alternative edit-in-place rejected: user asked new folder only.

## 13. Verification and traceability

| FR | Files | Check |
|---|---|---|
| FR-1 | `agent-native/src/**` | build + `--check` + grep key |
| FR-2/3 | `view-shell.js`, `ai-chat-panel.js`, `theme.js`, `base.css`, `main.css`, `sidebar.css`, `assistant.css` | visual QA screenshots |
| FR-4/5/8 | `assistant-bridge.js`, `assistant-share.js`, `ai-agent.js` (await `run`) | `tests/agent-native-bridge.test.js`, manual prompt |
| FR-6 | `db-csv.js`, `export.js` | same test file |
| FR-7 | `serve.mjs` | curl proxy `/api/health` |
| FR-9/10 | `capacitor.config.json`, `android/`, `viewer.js`, `build.mjs` | `cap sync`, gradle debug+release, `git status server/ src/` empty |

## 14. Rollout and rollback

- Ship: build web `www/`, preview via `serve.mjs`, build APKs into `agent-native/android/.../outputs/`.
- Rollback: delete `agent-native/` (untracked) + revert `docs/` PRD/tests commits if committed. Existing `mobile/` app and server unaffected throughout.

## 15. Open questions (decided defaults)

- Same `appId` or new? Default: same. New appId = new install identity + store listing; nothing requested it.
- Debug only or release too? Default: both, release via existing signing identity.
- OTA for agent app now? Default: disabled (FR-10) until server serves agent path.
- `OffidiaCredentials` dead plugin keep? Default: keep copied shell as-is; removal separate cleanup.

## 16. Implementation contract

1. Copy tree, build gate FR-1 before deltas.
2. Deltas only in `agent-native/src/` copies; new files `assistant-bridge.js`, `assistant-share.js`, `assistant.css` + order lines.
3. `serve.mjs`, `build.mjs` (adapted paths), `viewer.js` OTA URL, Capacitor config/android copy.
4. Tests: `tests/agent-native-bridge.test.js`; run subset with `OFFIDIA_HTML`.
5. Visual QA screenshots; gradle both variants; audit diff = only `agent-native/`, `docs/prd-agent-native-frontend-port.md`, `tests/agent-native-bridge.test.js`.
