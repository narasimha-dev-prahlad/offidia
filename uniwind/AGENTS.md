# Offidia UniWind frontend

Expo 52 + React Native 0.76 + Uniwind (Tailwind v4) app. `bun run build:web`
exports to `dist/`; Capacitor (`appId tc.wo.limdh.offidia`, `webDir dist`)
wraps it as Android. Backend stays in `../server/` — never edit it from here.

- Data: same `offidia/notes` JSON as desktop (`src/types.ts`). Server sync in
  `src/store.tsx` mirrors `../src/js/sync-mongo.js` (health → list → get doc →
  per-page PUT diff → meta PUT). Local copy in localStorage; seed only until
  first server load.
- Secrets: AI key and Firebase token live only in device localStorage prefs.
- Verify: `bun run typecheck`, `bun test`, `bun run build:web`, then
  `bun run cap:debug` (JDK 21 at `~/.local/opt/jdk-21.0.13.1+2`).
- `dist/`, `android/` build output and `node_modules/` are generated.
