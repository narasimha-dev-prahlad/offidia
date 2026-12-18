# PRD — Desktop OTA shell (Tauri) + permission-maximal native shells

Status: implemented 2026-12-18 (this change). Lane C: approved plan from planning turn, upgraded here.

## Intent

Run Offidia on Windows/Linux desktops with the same MongoDB backend, offline cache and draft queue as the phone app. Update the web shell over OTA on both mobile APK and desktop, without rebuilding native shells per feature. Front-load native capabilities and Android permissions in v1 shells so later OTA JS can prompt and use them.

## Acceptance criteria

1. Windows NSIS `.exe`, Ubuntu `.deb` + `.AppImage` built by CI matrix (`desktop-build.yml`). macOS `.dmg` excluded from v1 (`.dmg` is macOS-only; Ubuntu never uses it).
2. Desktop shell serves staged OTA bundle from fixed `http://localhost:17321/` (Rust std server, pointer file in app data). Same version/build/SHA-256 verification, draft-ack apply, session restore, trial confirm/rollback as Android OTA (`OffidiaOta`).
3. One build emits both bundles: `www/mobile/ota.*` (unchanged flow) and `www/desktop/ota.*`. Server serves both channels at `/api/app/*` and `/api/desktop/*` (manifest/bundle/events SSE), pushes `event: version` on manifest change; clients also check on load and poll 60s.
4. Desktop calls Render directly: `MONGO_BASE` desktop branch in `sync-mongo.js`; server CORS allows exact `http://localhost:17321` origin (env `OFFIDIA_DESKTOP_ORIGIN`, empty disables). Google sign-in uses localhost origin (served gate in `boot.js`).
5. Notifications: tray-resident desktop, OS notification when reminder due (loud repeats from JS scheduler), click/in-app Done/Snooze. Android local notifications unchanged.
6. Permissions front-loaded, prompted on use only: Android manifest declares camera/mic/media/location/contacts/calendar/sensors/bluetooth set; generic `requestPerms({alias})` + WebView permission flow in `OffidiaNative`; special-access screens via `openSpecialSettings(kind)`. Tauri capabilities scoped: fs app-data/Documents/Downloads/Pictures + dialog-picked, http not used (webview fetch), shell execute denied.
7. Tests: `tests/desktop-update.test.js` clones mobile OTA fakes; CI guard list includes it.

## Non-goals / deferred

- Code signing/notarization (unsigned v1; SmartScreen/Play warnings expected).
- Tauri native updater plugin (needs signing pubkey; `minDesktopShell` gate blocks too-old shells, installer then prompted).
- Closed-window background push on desktop beyond tray process; app-open Android trigger rules have no desktop equivalent.
- Excluded permissions: all-files access, install-packages, SMS/call-log, query-all-packages, shell-equivalent intents.

## Files

`src-tauri/**`, `desktop.js` (root), `tools/assemble.mjs`, `tools/build.mjs`, `build.mjs`, `src/js/ota-client.js`, `src/js/app-update.js`, `src/js/sync-mongo.js`, `src/js/boot.js`, `server/src/index.ts`, `server/.env.example`, `android/app/src/main/AndroidManifest.xml`, `android/.../OffidiaNative.java`, `tests/desktop-update.test.js`, `.github/workflows/desktop-build.yml`, `.github/workflows/tests.yml`, this PRD, `AGENTS.md`.

## Revision log

- 2026-12-18: initial implementation from approved plan + permission-max amendment.
