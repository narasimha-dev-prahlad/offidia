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
  - `css/base.css` (alias vars + `--topbar-h`), `css/main.css`, `css/sidebar.css` (56px topbar token)
  - `js/theme.js` (`.dark/.light` class toggle), `js/view-shell.js` (assistant topbar button), `js/ai-chat-panel.js` (`aria-pressed` sync), `js/ai-agent.js` (await read-tool `run` for bridge settle)
  - `js/db-csv.js` (CSV formula guard + `saveText` via `assistantSaveText`), `js/export.js` (CSV formula guard)
  - `js/order.txt` (+2 lines), `css/order.txt` (+1 line)
  - `js/i18n-en.js` (7 new null slots from `tools/i18n.mjs --src agent-native/src --sync`)
- Check drift: `diff -rq ../src src` — output must list only files above.
- Build: `HOME=/tmp/nohome OFFIDIA_CC_KEY= node ../tools/build.mjs --src src --out www/index.html` (web build). Mobile build: `node build.mjs` (adapted `mobile/build.mjs`, writes `www/{index,ota}.html`, `ota.json`, `desktop.html`).
- Capacitor origin `https://localhost` only for direct API (`MONGO_BASE` absolute when `window.offidiaMobile`); web preview must use `serve.mjs` proxy. No custom `server.hostname`.
- OTA meta URL in `viewer.js` points to `/agent-native/ota.json` (not served yet): agent build must never OTA onto the `mobile/` build.
- Signing: `android/app/build.gradle` reads `../../mobile/android/keystore.properties`; never copy `.jks`/`keystore.properties` into this folder.
- New identifiers: `assistant_*` only. No builtin AI key in output (build with empty `OFFIDIA_CC_KEY`).

## Work Guidance

- New UI strings: `tt('English source', vars)` (same contract as `../src/js/i18n.js`).
- New JS file: add one line in `src/js/order.txt` after the related AI file; top-level names unique across the one-scope bundle.
- Bridge tools are synchronous read-class tools (`aiExecTool` does not await `run()`). Destructive labels refused in `click_label`.

## Verification commands

```bash
HOME=/tmp/nohome OFFIDIA_CC_KEY= node ../tools/build.mjs --src src --out www/index.html
HOME=/tmp/nohome OFFIDIA_CC_KEY= node ../tools/build.mjs --src src --out www/index.html --check
grep -c __OFFIDIA_CC_KEY__ www/index.html   # expect no match (exit 1)
OFFIDIA_HTML=$PWD/www/index.html NODE_PATH=~/offidia-pw/node_modules node ../tools/test.mjs --no-check agent-native-bridge
bun serve.mjs & curl -s localhost:4173/api/health
JAVA_HOME=/home/lnp/.local/opt/jdk-21.0.13.1+2 bash android/gradlew -p android :app:assembleDebug :app:assembleRelease
```

## Child DOX Index

| Doc | Scope |
|---|---|
| `../AGENTS.md` | Repo map, mobile contracts, build rules |
| `../docs/prd-agent-native-frontend-port.md` | Requirements, decisions, traceability |
