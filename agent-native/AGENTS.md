# agent-native — agent map

Frontend-only port of Offidia (`../src/`) with agent-native shell/assistant deltas. Backend `../server/` untouched. **Edit `agent-native/src/` only for this frontend; `www/` is build output.**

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
  - `js/app-mode-save.js` + `js/auth-google.js` + `js/sync-mongo.js` (agent-only deltas from the original port, plus soft sign-in gate: a signed-out session never hard-blocks boot/edit — API still rejects unauthenticated calls; signed-in blocked accounts still hit the gate), `js/boot.js` (renders the embedded document first; a server load that lands after the sign-in gate only adopts when untouched)
  - `js/order.txt` (+2 lines), `css/order.txt` (+1 line)
  - `js/events.js` (tap-strip gutter reveal on touch, `visualViewport` resize refreshes the format bar), `js/ui-gutter.js` (clamp instead of hide at mobile padding), `js/ui-format-toolbar.js` (placement clamped to the visual viewport), `js/core-caret.js` (`visibleBox()` = scroller ∩ visual viewport), `js/shortcuts.js` (no shortcut labels on touch/`hover: none`)
  - `js/view-shell.js` delta also carries `appBack()`/`appExitFlush()` (Android Back layer stack + pre-exit flush, wired via `build.mjs` bridge to `viewer.js`)
  - `js/i18n-en.js` (10 new null slots from `tools/i18n.mjs --src agent-native/src --sync`)
- Check drift: `diff -rq ../src src` — output must list only files above.
- Build (keyed): set `OFFIDIA_CC_KEY` in shell from `~/.config/opencode/opencode.json` (`providers.commandcode.settings.apiKey`), never print/commit it, then `node ../tools/build.mjs --src src --out www/index.html` (web) / `node build.mjs` (mobile, writes `www/{index,ota}.html`, `ota.json`, `desktop.html`). Never split keyed output (`tools/split.mjs` would persist the real key into src).
- Capacitor origin `https://localhost` only for direct API (`MONGO_BASE` absolute when `window.offidiaMobile`); web preview must use `serve.mjs` proxy. No custom `server.hostname`.
- OTA is disabled in agent `viewer.js` (`prepare`/`checkBackground` early-return; keys/paths namespaced `agent-native-ota-*`): no `/agent-native/` server route exists and update UI stays suppressed, so updates ship as rebuilt APKs. Re-enabling OTA needs the server route + badge/flush-first UI as one package. Agent build must never OTA onto the `mobile/` build.
- Signing: `android/app/build.gradle` reads `../../mobile/android/keystore.properties`; never copy `.jks`/`keystore.properties` into this folder.
- New identifiers: `assistant_*` only. Builtin CommandCode key embedded at build (keyed build above); stored per-user key wins at runtime. Update UI never shown in agent builds; updates only via rebuilt builds.

## Work Guidance

- New UI strings: `tt('English source', vars)` (same contract as `../src/js/i18n.js`).
- New JS file: add one line in `src/js/order.txt` after the related AI file; top-level names unique across the one-scope bundle.
- Bridge tools are synchronous read-class tools (`aiExecTool` does not await `run()`). Destructive labels refused in `click_label`.

## Verification commands

```bash
OFFIDIA_CC_KEY=<from ~/.config/opencode/opencode.json> node ../tools/build.mjs --src src --out www/index.html
node -e "const fs=require('fs');const s=fs.readFileSync('www/index.html','utf8');const m=s.match(/AI_BUILTIN_CC_KEY='((?:\\.|[^'\\])*)'/);console.log(!s.includes('__OFFIDIA_CC_KEY__') && m && m[1].length>0 && !m[1].startsWith('__') ? 'KEYED PASS' : 'KEYED FAIL')"
OFFIDIA_HTML=$PWD/www/index.html NODE_PATH=~/offidia-pw/node_modules node ../tools/test.mjs --no-check agent-native-bridge
bun serve.mjs & curl -s localhost:4173/api/health
JAVA_HOME=/home/lnp/.local/opt/jdk-21.0.13.1+2 bash android/gradlew -p android :app:assembleDebug :app:assembleRelease
```

## Child DOX Index

| Doc | Scope |
|---|---|
| `../AGENTS.md` | Repo map, mobile contracts, build rules |
| `../docs/prd-agent-native-frontend-port.md` | Requirements, decisions, traceability |
