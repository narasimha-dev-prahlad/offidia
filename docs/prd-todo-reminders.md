# PRD — Todo pages & reminders (Task 2)

## Intent

- A **New to-do** entry beside New page / New database / New chat in the sidebar `+` menu. It creates a normal page seeded only with checkbox to-do blocks (not database rows). Checking a to-do strikes it through (existing `.blk.done` style) and clears its reminder.
- **Reminder on every note page**: `page.remind = {date, rm}` set from a chip under the page title. Whole to-do page reminder is the same field.
- **Reminder on each to-do**: `block.remind = {date, rm}` on `todo` blocks only, set from the block menu or the 🔔 badge. Checked to-dos never remind.
- All reminders flow into the existing reminder engine (`collectReminders` in `mention-date.js`): sidebar inbox badge, due banner, tree dot, browser notification.
- **AI agent**: `set_reminder` tool (page or to-do block), `remind` on `create_page`, to-do `remind` in insert/update blocks, page reminder visible in `read_page`.
- **Agent file map**: root `AGENTS.md` maps every `src/js` / `src/css` part so edits touch one small file, never the built `offidia.html`.

## Acceptance

1. Sidebar `+` → New to-do opens a page whose blocks are all `todo`; Enter adds the next to-do; checking strikes through.
2. Page chip sets/edits/clears `page.remind`; to-do badge/menu sets/edits/clears `block.remind`.
3. Due page/to-do reminders appear once in inbox+banner; checked to-do reminders never appear.
4. Invalid dates/offsets are dropped by normalization; non-to-do blocks cannot carry `remind`.
5. AI can add to-dos with reminders and set/clear page or to-do reminders (approval flow unchanged).
6. `node tools/build.mjs --check` passes; new test `tests/todo-remind.test.js` passes; i18n report clean.

## Out of scope

- Hard-locking a to-do page to to-do blocks only (seed-only; headings/text still allowed by choice).
- Recurring reminders, push when the app is closed, mobile OS notifications.
- Marker/checkbox columns in databases (existing date properties already cover rows).

## Files

New: `src/js/todo-remind.js`, `src/css/todo-remind.css`, `tests/todo-remind.test.js`, `AGENTS.md`.
Edit: `block-registry.js` (normalize), `mention-date.js` (collect), `view-page.js` (chip+badge), `ui-block-menu.js`, `view-shell.js` (menu), `ai-agent.js` (tools), order files, i18n dictionaries, `src/index.html` doc comment.
