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
  link, table of contents, breadcrumb, columns layout, equation (TeX subset), bookmark, image/video/audio/file/PDF/embed, button actions
  (open, URL, new page, insert blocks, add row), synced blocks, and
  databases (table/board/list/gallery/calendar/timeline/chart/form/feed
  views; view filters/sorts applied; inline cell editing for select, status,
  checkbox, number, date, text, url, email, phone, multi-select and relation
  adds; formula evaluation; rollups; rows open as pages).
- TeX subset rendering (fractions, roots, sub/superscripts, symbols) for
  inline math and equation blocks, Mermaid flowchart/sequence/pie-subset diagrams, true
  multi-column layout, floating selection format toolbar, emoji picker
  (including custom document emojis), image drop/paste insertion with width
  slider, plain-text paste into text blocks, sidebar resize / hover-peek /
  edge-swipe with slide motion, database automations on edit/add and
  sub-item indentation in tables.
- AI panel (✦ button): OpenAI-compatible chat with current-page context,
  plus an Agent mode whose tools can read/open/create pages and append
  blocks (user-supplied API key, stored only in this browser).
- Sync panel: legacy per-page CAS pull/push against the Offidia server
  API (persisted baseline revs/hashes per document, asset upload by
  content hash, draft write, conflict merge that keeps local edits and
  stores server copies in history, debounced auto-push, 30s poll-merge
  when clean, silent Firebase token refresh on 401/403; whole-document
  import only creates a new server document), Google sign-in for the sync
  Bearer token, FCM push registration (service worker in `public/`).
- Vault import: multiple Markdown/text/HTML files at once with inter-page
  link remapping and image assets, ZIP vault archives (Notion/Obsidian
  exports), DOCX text import, Twemoji icons for emoji page/callout icons
  (CDN images with native-emoji fallback), Lucide subset icons for
  `icon:name[:color]` page icons, caret-aware undo/redo (focus, caret and selection range
  restored), save-as-row-template from database rows.
- Editing: title and text blocks (`contentEditable`, Enter inserts a block),
  code textarea, to-do checkbox, toggle fold, append-block bar, page icon /
  workspace icon / callout icon via emoji picker, snapshot undo/redo (Ctrl+Z/Y and
  ⋯ menu buttons), slash menu with filtering, Ctrl+B/I/U/K formatting,
  Tab/Shift+Tab indent, Alt+↑/↓ move, drag-handle block reorder, subtree
  block delete with confirm, move-page-to-trash with restore, comments with
  reply/resolve, backlinks ("Linked from"), manual version history
  (save/restore), save-as-template + apply template, reminders inbox
  (page/todo/date-chip reminders from the document), Markdown export, and
  Markdown/text/HTML import as a new page.

## Not ported yet

Google sign-in live flow and FCM delivery need the user's Google account,
an HTTPS origin, and a server sender (the panel code is ported with the
legacy public Firebase config), Notion's native importer (ZIP/Markdown
vault import covers Notion/Obsidian exports with link remapping and image
assets), scheduled/webhook automation triggers (legacy model has only
add/edit triggers), row-template editing UI beyond use, caret-level undo
parity (focus/caret restore only), people-chip avatars are initials and
emoji only, i18n dictionaries beyond English (legacy ships English only,
same as this port).

## Notes

- Block `html` is sanitized on load/import with the legacy inline allowlist
  (`sanitizeInline` in `src/store.ts`); external URLs are restricted to
  http(s)/mailto/tel and media iframes are sandboxed. Importing replaces the
  current document after a confirmation, with a backup of the previous
  document kept in this browser (`offidia-solid:backup:v1`).
- The starter document is a copy of `../src/doc.json` (`src/starter.json`),
  including its embedded assets.
