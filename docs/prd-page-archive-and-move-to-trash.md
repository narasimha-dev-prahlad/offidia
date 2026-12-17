# PRD — Page Archive and Move to Trash (sidebar row menu)

Status: approved plan from planning turn; recommended defaults applied (no answers to the 7 questions arrived before implementation).

> Paths note (2026-12-17 promotion): `agent-native/src/` below now means root `src/`; the copy-byte-identical sync rule (acceptance 8–9, Files, Verification) is obsolete — there is one tree now.

## Intent

From the user request (agent-native build, sidebar row `...` menu in screenshot): the menu that today offers Add sub-note / Add folder / Copy link / Open in new tab must also offer **Archive** and **Move to trash**. Moving to trash asks for confirmation first. The action is never a permanent delete: the note goes to the existing Trash, restorable via toast Undo or the Trash panel.

## Acceptance criteria

1. Row menu in view mode and edit mode shows Archive (or Unarchive when already archived) and Move to trash. No bare `Delete` label remains in the row menu.
2. Move to trash always asks for confirmation (locked notes keep their existing locked wording). Cancel/Esc/backdrop keeps the note untouched. Confirm moves the note and its sub-notes to Trash (existing `trashPage` behaviour, toast Undo, navigation).
3. Archive sets page field `archived: true` in one commit, no confirmation, toast with Undo. Unarchive clears the flag.
4. Archived page and its subtree disappear from: sidebar tree, folder child lists and sub-note counts, Favorites, Recent, Search, Library fav/recent/pages tabs, move destinations, mention/link candidates, backlink sources, reminders, and full export. The note keeps its document position and parent.
5. Archived roots are listed in a new Archived sidebar section (shown only when non-empty) and an Archived Library tab. Row menu there offers Unarchive. Opening an archived note by link still works.
6. Archive menu item is hidden for the home/start note, database pages, and database rows. Move to trash stays available for every page, as Delete was before.
7. Copies never inherit the flag: Duplicate page, template clones, and AI duplicate strip `archived`. Imported notes start live. Trash restore preserves the flag as it was.
8. Shared `src/` is the single edit site; changed files are copied byte-identical to `agent-native/src/` (`diff -rq ../src src` lists only documented deltas). `view-shell.js` is a documented agent delta in both copies and gets the same one-line section-box edit in each.
9. New UI strings go through `tools/i18n.mjs --sync` on root `src/` and `--src agent-native/src` on the agent copy.

## Out of scope

- Permanent deletion from the row menu (stays in Trash panel only).
- AI tools listing archived pages, block-menu/link pickers other than mention candidates, DB-internal surfaces (rows of an archived database) — noted as residual risk.
- APK/OTA release (agent OTA disabled; web build is the deliverable).

## Files

`src/js/ui-page-menu.js`, `edit-page-ops.js`, `view-page-look.js`, `view-sidebar.js`, `view-page.js`, `view-shell.js`, `sidebar-sections.js`, `library.js`, `search.js`, `favorites.js`, `mention-date.js`, `mention-page.js`, `backlinks.js`, `export.js`, `page-templates.js`, `ai-agent-more.js`, `import-offidia.js`, `src/index.html`, mirrored copies under `agent-native/src/`, i18n sync output, `tests/sidebar-archive.test.js` (new), updates to `tests/trash-template-history.test.js` and `tests/sync-pages-mermaid-cdn.test.js`.

## Verification

Root build + `--check`, agent keyed web build and mobile `build.mjs`, drift diff, new/archive + trash + sidebar regression tests, menu screenshot check at desktop width.
