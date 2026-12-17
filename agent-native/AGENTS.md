# agent-native — agent map

**Canonical Offidia frontend (user decision, 2026-12-17): all frontend work happens in this folder; legacy `../src/` is frozen and scheduled for deletion — never edit it. Backend `../server/` is shared.** Edit `agent-native/src/` only; `www/` is build output.

## Purpose

Isolated agent-native frontend + Capacitor Android shell. Same `appId tc.wo.limdh.offidia`, same Mongo backend, same doc format as desktop Offidia.

## Ownership

- This folder owns: `src/` (copy + listed deltas), `viewer.js`, `build.mjs`, `serve.mjs`, `capacitor.config.json`, `android/`, `www/` (generated).
- Repo root owns: `tools/build.mjs` + `tools/assemble.mjs` (build reuse), `server/` (untouched), `mobile/` (original app, signing identity source).

## Local Contracts

- Sync rule: every file in `src/` is byte-identical to `../src/` EXCEPT:
  - new: `js/assistant-bridge.js`, `js/assistant-share.js`, `css/assistant.css`
  - `css/base.css` (alias vars + `--topbar-h`), `css/main.css`, `css/sidebar.css` (46px topbar token on desktop; ≤760px takes the 55px bar from `../src/css/responsive-print.css`. `.side-scroll` is byte-identical incl. `touch-action:pan-y`)
  - `css/responsive-print.css` (≤760px chrome copied from `../src` + 64px page left padding for the block gutter + coarse-pointer rules: 44px fmtbar hit areas, shorter Done button, `.side-rz`/`.ai-rz` hidden, topbar fav/bell/assistant buttons hidden — they live in the ⋯ menu on narrow screens; save status also hidden ≤760px, first ⋯ item via `statusMenuItem` in `ui-more-menu.js`)
  - `js/view-page.js` (`pageToolItems`: narrow-only Favorite/Inbox/Assistant items mirroring the hidden topbar buttons)
  - `js/theme.js` (`.dark/.light` class toggle), `js/view-shell.js` (assistant topbar button), `js/ai-chat-panel.js` (`aria-pressed` sync), `js/ai-agent.js` (await read-tool `run` for bridge settle), `js/app-update.js` (update UI suppressed), `js/ai-providers.js` + `js/ai-chat.js` (keyless Ollama/LM Studio), `js/sync-file.js` (dot-only status; ⋯-menu anchor acts directly: mongo → document menu, auth-fail → reconnect), `js/ui-more-menu.js` (`statusMenuItem`: save status first ⋯ item on narrow; legacy root `src/` keeps the topbar status — this feature lives only here)
  - `js/db-csv.js` (CSV formula guard + `saveText` via `assistantSaveText`), `js/export.js` (CSV formula guard)
  - `js/order.txt` (+2 lines), `css/order.txt` (+1 line)
  - `js/events.js` (tap-strip gutter reveal on touch, `visualViewport` resize refreshes the format bar), `js/ui-gutter.js` (clamp instead of hide at mobile padding), `js/ui-format-toolbar.js` (placement clamped to the visual viewport), `js/core-caret.js` (`visibleBox()` = scroller ∩ visual viewport), `js/shortcuts.js` (no shortcut labels on touch/`hover: none`)
  - `js/view-shell.js` delta also carries `appBack()`/`appExitFlush()` (Android Back layer stack + pre-exit flush, wired via `build.mjs` bridge to `viewer.js`)
  - `js/i18n-en.js` (10 new null slots from `tools/i18n.mjs --src agent-native/src --sync`)
  - App icon (yellow spiral notebook; master `resources/app-icon.svg`, re-rasterize with headless Chrome then PIL fit/mask for `android/`): `js/logo.js` (new artwork; `logoFaviconUrl`/`logoIconNode`), `js/view-page-look.js` (`updateFavicon`: default doc icon 📒 falls back to the logo; a user-picked 📒 page icon stays an emoji), `js/view-shell.js` + `js/ui-more-menu.js` (doc-icon slots via `docIconNode` in `logo.js`), `index.html` (splash `.sp-logo` inline SVG + format comment), `doc.json` (`emoji-offidia` asset artwork only). `android/app/src/main/res/`: all `mipmap-*/ic_launcher{,_round,_foreground}.png` + `drawable*/splash.png` regenerated from the master; orphan Capacitor vectors (`drawable/ic_launcher_background.xml`, `drawable-v24/ic_launcher_foreground.xml`) deleted; notification icon = new alpha-only `@drawable/ic_launcher_notification` (`AndroidManifest.xml`).
- Check drift: `diff -rq ../src src` — output must list only files above.
- Build (keyed): set `OFFIDIA_CC_KEY` in shell from `~/.config/opencode/opencode.json` (`providers.commandcode.settings.apiKey`), never print/commit it, then `node ../tools/build.mjs --src src --out www/index.html` (web) / `node build.mjs` (mobile, writes `www/{index,ota}.html`, `ota.json`, `desktop.html`). Never split keyed output (`tools/split.mjs` would persist the real key into src).
- Capacitor origin `https://localhost` only for direct API (`MONGO_BASE` absolute when `window.offidiaMobile`); web preview must use `serve.mjs` proxy. No custom `server.hostname`.
- Auth (hard gate is the default policy; one documented exception): in firebase mode a signed-out visitor normally sees only the Google sign-in gate — `mongoBootDoc` awaits `authGateIfNeeded()` before any `/api/docs` call and boot renders nothing before it resolves (server 401 alone is NOT sufficient — the 2026-12-17 leak came from gate-bypass/boot-race/local-edit deltas in `auth-google.js`, `sync-mongo.js`, `boot.js`, `app-mode-save.js`). EXCEPTION (owner-directed 2026-12-17, preview host not yet Firebase-authorized): in the agent build a *signed-out* session skips the gate — boot renders the embedded document, Edit works locally in-browser, and no server data is reachable (every `/api` call still requires a token; a signed-in blocked account still hits the full gate). Those 4 files therefore carry agent-only deltas again (soft gate in `auth-google.js`/`sync-mongo.js`, render-first race in `boot.js`, local-edit fallback in `app-mode-save.js`); remove the exception by restoring them byte-identical to `../src/` once `offidia-agent.advancequiz.cloud` is added to Firebase authorized domains. Allowed accounts are server-side `ALLOWED_EMAILS` (template: `../server/.env.example`); an unauthorized host fails sign-in fail-closed with `auth/unauthorized-domain`.
- OTA is disabled in agent `viewer.js` (OTA machinery removed; `prepare` resolves immediately, `applyUpdate` is a no-op): update UI stays suppressed, so updates ship as rebuilt APKs. The server also serves this web build at `/agent-native/` on the authorized origin (`server/src/index.ts`) as a fallback URL. Re-enabling OTA needs badge/flush-first UI restored as one package, with `agent-native-ota-*` keys/paths. Agent build must never OTA onto the `mobile/` build.
- Signing: `android/app/build.gradle` reads `../../mobile/android/keystore.properties`; never copy `.jks`/`keystore.properties` into this folder.
- New identifiers: `assistant_*` only. Builtin CommandCode key embedded at build (keyed build above); stored per-user key wins at runtime. Update UI never shown in agent builds; updates only via rebuilt builds.

## Archive & move to trash

- Row `...` menu (`openPageMenu`, `ui-page-menu.js`, both modes — view enters edit first): **Archive**/**Unarchive** (hidden on home note, databases, DB rows) and **Move to trash** (always). `deletePage` (`edit-page-ops.js`) always confirms via `modal()` (locked wording kept); Cancel/Esc keeps the note; confirm calls `trashPage` (toast Undo, restorable from Trash, never permanent delete from the menu). `trashPage` stays confirm-free for AI/API callers.
- Archive: page field `archived: true` (canonicalized in `normalizePageLook`, `view-page-look.js`; helpers `archivedIds()`/`archivedPages()`, fast path `NO_IDS`); `setArchived(id, on)` commits once with toast Undo and leaves the open page if it is inside the subtree. Root flag only; subtree follows the parent.
- Hidden while archived: tree (`treeKids`), folder lists/counts (`folderKids`, `childCounts`), Favorites, Recent, Search, Library fav/recent/pages tabs, reminders, backlinks, mention candidates, page/block move destinations, AI context picker, button dropdowns, full and subtree `exportSet`. Archived roots show in the **Archived** sidebar section (`SIDE_SECS`, `ui.sideSec` in `view-shell.js`) and Library tab; Unarchive via row menu; by-link open works.
- Copies/import strip the flag: `duplicatePage`, `page-templates.js`, `aiDuplicate`, `dupRowTree`, AI row-template duplicate, `import-offidia.js`; Trash restore keeps it. Out of scope: AI list/search tools, DB rows under an archived ancestor, forward links to archived notes.
- Tests: `tests/sidebar-archive.test.js` (19 assertions), `tests/sidebar-sections.test.js` (Library tab list includes `archived`), `tests/trash-template-history.test.js` / `tests/sync-pages-mermaid-cdn.test.js` (confirm modal). PRD: `../docs/prd-page-archive-and-move-to-trash.md`.

## Work Guidance

- New UI strings: `tt('English source', vars)` (same contract as `../src/js/i18n.js`).
- New JS file: add one line in `src/js/order.txt` after the related AI file; top-level names unique across the one-scope bundle.
- Bridge tools are synchronous read-class tools (`aiExecTool` does not await `run()`). Destructive labels refused in `click_label`.

## Verification commands

```bash
OFFIDIA_CC_KEY=<from ~/.config/opencode/opencode.json> node ../tools/build.mjs --src src --out www/index.html
node -e "const fs=require('fs');const s=fs.readFileSync('www/index.html','utf8');const m=s.match(/AI_BUILTIN_CC_KEY\s*=\s*'((?:\\.|[^'\\])*)'/);console.log(!s.includes('__OFFIDIA_CC_KEY__') && m && m[1].length>0 && !m[1].startsWith('__') ? 'KEYED PASS' : 'KEYED FAIL')"
OFFIDIA_HTML=$PWD/www/index.html NODE_PATH=~/offidia-pw/node_modules node ../tools/test.mjs --no-check agent-native-bridge
bun serve.mjs & curl -s localhost:4173/api/health
JAVA_HOME=/home/lnp/.local/opt/jdk-21.0.13.1+2 bash android/gradlew -p android :app:assembleDebug :app:assembleRelease
```

## Child DOX Index

| Doc | Scope |
|---|---|
| `../AGENTS.md` | Repo map, mobile contracts, build rules |
| `../docs/prd-agent-native-frontend-port.md` | Requirements, decisions, traceability |
