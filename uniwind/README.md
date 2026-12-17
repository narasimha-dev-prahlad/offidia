# Offidia — UniWind frontend

React Native frontend for Offidia, styled with **Uniwind** (Tailwind CSS v4 on
React Native) via Expo, exported to the web bundle and wrapped as an Android
app with **Capacitor**. The backend is unchanged: `../server/` (Elysia +
MongoDB) serves documents, pages, versions, prefs, chats and assets.

## Run

```bash
cd uniwind
bun install
bun run web          # dev server (also serves the Capacitor web build preview)
bun run build:web    # expo export -> dist/
bun run typecheck
bun test             # bun scripts/selfcheck.ts (pure-logic checks)
```

Server URL defaults to `https://offidia.advancequiz.cloud` (same value as
`MONGO_BASE` in `../src/js/sync-mongo.js` for the mobile app). Change it in
Settings → Server URL. Auth token (Firebase ID token) is optional and stored
only in device local storage — never in the document.

## Capacitor Android app

```bash
bun run cap:debug    # build:web + cap sync android + gradlew assembleDebug
bun run cap:release  # assembleRelease — signed when signing/signing.properties exists
```

- `appId`: `tc.wo.limdh.offidia` (same identity as the root `android/` app)
- `webDir`: `dist/` (Expo web export)
- JDK 21 required for Gradle: `JAVA_HOME=${OFFIDIA_JDK_HOME:-/home/lnp/.local/opt/jdk-21.0.13.1+2}` (script default; override with `OFFIDIA_JDK_HOME`)
- First-time native project: `bunx cap add android`

## What is ported from the desktop frontend (`../src/`)

| Desktop | UniWind |
| --- | --- |
| Document JSON (`offidia/notes`, pages/blocks/db/trash/templates/history) | Same shape in `src/types.ts`; seed in `src/seed.ts` mirrors `src/doc.json` subset |
| Mongo sync (`sync-mongo.js`, per-page PUT + meta PUT, revision checks) | `src/api.ts` + `src/store.tsx` (debounced diff flush, local copy in localStorage, conflicts stay server-side versions) |
| Sidebar (`view-sidebar.js`, `view-shell.js` new menu) | `src/components/Sidebar.tsx` — workspace, Search, Favorites, Private tree, Reminders, AI chat, Templates, Trash, History, Settings, New note/to-do/database/chat; edge-swipe drawer ≤1024px (28px left edge) |
| Page + blocks (`view-page.js`, `block-*.js`) | `src/components/PageView.tsx`, `BlockView.tsx` — p/h1-h3/bullet/number/todo/toggle/quote/callout/code/table/divider/bookmark/image/equation/toc/breadcrumb/page/database/button; Enter inserts, `/` slash menu, markdown prefixes (`#`, `-`, `[]`, `>`, `>>`, ```` ``` ````), `**bold**` etc. on commit, block menu (turn-into, color, indent, move, duplicate, delete, reminder) |
| Page head (icon/cover/comment/reminder, `view-page.js` ⋯ menu) | Icon picker, cover presets, `page.remind`, comments sheet, favorites, lock, font (sans/serif/mono), small text, full width, duplicate, trash, subpages |
| To-dos & reminders (`todo-remind.js`, `mention-date.js`) | Todo blocks with `remind`, page reminders, inline `<time data-remind>` chips; `collectReminders()` in `src/lib.ts`; inbox panel + optional Capacitor local notifications |
| Databases (`db-*.js`) | `src/components/DatabaseView.tsx` — table/board/list/gallery/calendar/form views, select/status cycling, row pages with editable properties, inline linked views, per-view filters/sorts/hidden/group settings, formula (`prop("…")`, if/concat/round/…) and rollup (sum/count/average/min/max/show_unique) evaluation in `src/lib.ts` |
| AI (`ai-providers.js`, `ai-agent.js`, `ai-chat*.js`) | `src/components/AiPanel.tsx` + `src/ai.ts` — OpenAI-compatible provider (default CommandCode base + model), key on-device only, chats persisted locally + `/api/chats`, model actions executed locally (`create_page`, `insert_blocks`, `update_block`, `set_reminder`, `search_pages`, `read_page`, `update_page`, `delete_page`), offline quick actions (local summarize, headings→to-dos, reminder tomorrow) |
| Search / Trash / Templates / History | Sheets in `src/components/Panels.tsx`; save page as template (Page ⋯ menu, fresh page IDs); history reads server versions (`?meta=1` + snapshot restore) |
| Media upload | Image block → Upload image… (file picker): SHA-256 → `POST /api/assets/check` + `PUT /api/assets/:hash` when server reachable; offline fallback stores dataURL in `doc.assets` |
| Notion color names | `src/lib.ts` + block color map (red/blue/green/… `_bg`) |

## Stack notes / risks

- `uniwind` is pinned to **1.12.0**: 1.14 crashes at runtime on React 18
  (`use is not a function`, verified blank page) and needs React 19/RN 0.81.
  1.12 works with this Expo 52 stack for the **web/Capacitor** target despite
  stricter peer metadata (Bun tolerated it); native `expo run` is unsupported.
- Secrets (Firebase token, AI key) live in WebView localStorage on-device
  only. Firebase tokens expire ~1h; the AI key is long-lived — treat the
  device as trusted. Android `allowBackup="false"` is set in the manifest.
- `cleartext: true` stays for LAN/loopback dev servers. An `http://` server
  URL (except loopback/LAN) shows a warning in Settings — token/data would
  travel unencrypted. Prefer the default HTTPS server.
- Timeline/chart/feed views and a few block types (video/audio/file/pdf
  playback, columns layout, synced co-editing) render as stubs/notices.

## Known limits (shortcut: …)

- Rich-text editing is plain-text per block: bold/links/code render from stored
  HTML, but editing a block rewrites its HTML from markdown (`**`, `*`, `~~`, `` ` ``).
  Upgrade path: a real rich editor (e.g. Leonardo/Plate on web) behind `BlockView`.
- Block drag-and-drop is replaced by Move up/down in the block menu (reliable touch target).
- Paste/drop media upload is not ported (file picker upload is).
- Push: `@capacitor/push-notifications` registration is wired and the existing
  Firebase project's `android/app/google-services.json` is copied in (same
  appId). Runtime token still needs a real device/emulator with Play services.
- Signed release: keystore at `signing/offidia.keystore` (mode 600,
  gitignored) generated on this machine; password lives only in
  `signing/signing.properties` — back it up, losing it means losing update identity.
- Single-file `offidia.html` IO (File System Access) has no equivalent; use
  Settings → Export/Import JSON.

## Files

- `App.tsx` — shell: docked sidebar / drawer + edge swipe, topbar, panels, AI drawer
- `index.js`, `metro.config.js`, `babel.config.js`, `global.css`, `app.json`, `capacitor.config.ts`
- `src/store.tsx` (state + sync), `src/api.ts`, `src/lib.ts`, `src/seed.ts`, `src/ai.ts`
- `src/components/` — `Sidebar`, `PageView`, `BlockView`, `DatabaseView`, `Panels`, `AiPanel`, `ui`
- `scripts/selfcheck.ts` — `bun test`
