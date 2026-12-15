# Offidia — SolidJS frontend

Frontend-only port of the Offidia note app to SolidJS. The legacy app in
`../src/` (140 concatenated JS files) is unchanged; this folder is a fresh
Vite + SolidJS + TypeScript app that reads and writes the same document JSON.

## Run

```bash
bun install     # or: npm install
bun run dev     # or: npm run dev
bun run build   # production build into dist/
bun run typecheck
```

## What is ported

- App shell with the legacy class names and stylesheet (`src/styles.css` is
  `../src/css/*.css` concatenated in `../src/css/order.txt` order, verbatim),
  so the look matches the original app.
- Document store (`src/store.ts`): same JSON format, `localStorage`
  persistence (`offidia-solid:doc:v1`), `#p/<pageId>` hash routing, JSON
  export/import/reset, `asset:<key>` data-URL resolution.
- Sidebar tree, favorites, search, breadcrumbs, new note / to-do page,
  sub-notes, fav toggle, sidebar show/hide.
- Page view for every block type in the starter document: text, headings,
  bullet/numbered/to-do/toggle, quote, callout, divider, code, table, page
  link, table of contents, breadcrumb, columns markers, equation (plain
  TeX), bookmark, image/video/audio/file/PDF/embed, button actions
  (open, URL, new page, insert blocks, add row), synced blocks, and
  databases (read-only table with view tabs; rows open as pages).
- Basic editing: title and text blocks (`contentEditable`, Enter inserts a
  block), code textarea, to-do checkbox, toggle fold, block delete,
  append-block bar, page icon / workspace icon / callout icon via prompt,
  page delete, comments rendered read-only.

## Not ported yet (phase 2)

AI chat/agent, MongoDB/WebDAV sync, Google auth and FCM push, importers
(Notion/Obsidian/Office/images), rich export, database editing (all views
except the table tab list, formulas evaluated as `ƒx` markers, relations
shown as links), drag-and-drop block/page moves, slash menu, format
toolbar, caret/undo engine parity, comments editing, backlinks, people,
trash/templates/history restore flows, i18n dictionaries, Twemoji and
line-icon packs, MathML/Mermaid rendering (shown as source text).

## Notes

- Block `html` is rendered as-is, exactly like the legacy app. Only open
  documents you trust.
- The starter document is a copy of `../src/doc.json` (`src/starter.json`),
  including its embedded assets.
