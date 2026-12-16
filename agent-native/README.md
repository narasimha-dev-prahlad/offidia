# Offidia — agent-native frontend

Frontend-only port of Offidia into `agent-native/` form: same app, same
`server/` MongoDB backend (untouched), agent-native shell (46px topbar with
assistant entry) and an assistant UI bridge (`view_screen`, `ui_action`,
`list_reminders`). Requirements and decisions:
`../docs/prd-agent-native-frontend-port.md`. Folder rules: `AGENTS.md`.

## Web preview

```bash
OFFIDIA_CC_KEY=<from ~/.config/opencode/opencode.json> node ../tools/build.mjs --src src --out www/index.html   # keyed build: deployment key embedded, never print/commit it
bun serve.mjs            # http://127.0.0.1:4173, /api proxied to the Offidia server
```

`serve.mjs` binds loopback only and proxies `/api/*` to
`SERVER_URL` (default `https://offidia.advancequiz.cloud`), because the server
allows only the Capacitor origin cross-origin.

## Capacitor Android app

```bash
OFFIDIA_CC_KEY=<from ~/.config/opencode/opencode.json> node build.mjs   # www/{index,ota}.html, ota.json
npx cap sync android
JAVA_HOME=/home/lnp/.local/opt/jdk-21.0.13.1+2 bash android/gradlew -p android :app:assembleDebug :app:assembleRelease
```

Outputs: `offidia-agent-native-debug.apk` and
`offidia-agent-native-release.apk` in this folder (copies of the Gradle
outputs). Same `appId tc.wo.limdh.offidia` and signing identity as the
original app; signing secrets stay single-copy in `../mobile/`.

## Tests

```bash
OFFIDIA_HTML=$PWD/www/index.html NODE_PATH=~/offidia-pw/node_modules node ../tools/test.mjs --no-check agent-native-bridge
```

Note: point `OFFIDIA_HTML` at the web build (`tools/build.mjs` output), not
the Capacitor-transformed `www/index.html` from `build.mjs`.
