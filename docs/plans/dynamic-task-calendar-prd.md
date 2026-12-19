---
title: Dynamic Multipurpose Task Calendar Block
status: approved
date: 2026-12-19
project: offidia
spec: docs/plans/dynamic-task-calendar.md
---

# PRD — Dynamic Multipurpose Task Calendar Block

## 1. Status

- Owner: Offidia maintainers
- Status: approved (executing against user request, 2026-12-19)
- Date: 2026-12-19
- Plan: [dynamic-task-calendar.md](file:///home/lnp/PROJECTS/offidia/docs/plans/dynamic-task-calendar.md)
- Revision log:
  - 2026-12-19: Initial PRD drafted after codebase-memory and 8-agent read-only research wave.

## 2. Problem and intent

User request (Bengali summary translated to English):

> Daily I have medicines to take — sometimes 1 or 2, sometimes 5 a day. I want to create a note and dynamically add a calendar inside it. Inside that calendar, I want to configure multiple medicines or multiple tasks so it works as a multipurpose schedule/tracker. In the future it must remind me, and on that day in the calendar the item must stay pending until I tick it off for that day. The built-in AI agent must also work with it: if I tell the AI agent, it can tick items off for me or add a to-do for a particular date. It must work dynamically in any note, across the mobile app, web/PWA, and Windows desktop app. And I must be able to choose whether notifications and text-to-speech (TTS) are enabled or disabled.

Evidence from current codebase:

- Database calendar view (`src/js/db-view-calendar.js:1-56`) requires a full `db` page plus child row pages, has no daily checkboxes, no recurrence, and **zero** integration with `collectReminders()` (`src/js/mention-date.js:383-412`).
- Existing structured reminders support `repeat: 'daily'|'weekly'|'monthly'` (`src/js/todo-remind.js:34`, `src/js/mention-date.js:356-381`), but ticking Done on a `todo` block sets `b.checked = true` forever (`src/js/mention-date.js:322`), killing all future occurrences.
- `snoozeReminders()` (`src/js/mention-date.js:303`) strips `|todo` via `remindBaseKey()` (`src/js/mention-date.js:294`), mismatching structured block keys that end in `|todo` (`src/js/mention-date.js:392`).
- `remindSpeakOn()` (`src/js/remind-speech.js:15`) controls global TTS (`offidia:remind-speak`) but is only toggled inside `openRemindPop()` (`src/js/todo-remind.js:123-125`), not in `settings-panel.js`.
- Windows desktop wrapper (`desktop.js:23-29,68-69`) skips firing while `document.hidden` and locks `fired[r.key]` permanently with no 10-minute repeat or pruning.
- Server FCM push (`server/src/index.ts:353-378`) and Android background poller (`UsagePollService.java:236-345`) only extract page/block/chip reminders — not calendar block items.

## 3. Users and jobs

- Primary user (single owner / allowed Google accounts):
  - Tracks daily recurring routines (medicines with dosage/time, vitamins, habits, bills, study tasks) inside any ordinary note without creating a database.
  - Opens a note on phone, web/PWA, or Windows desktop, sees today's pending vs done count, taps checkboxes directly (even in view mode on unlocked notes, matching `tests/todo-view-tap.test.js`).
  - Receives reminders and optional spoken TTS alerts when an item is due; un-ticked loud items re-alert every 10 minutes until ticked for that day.
  - Asks the AI assistant (in English or Bengali) to add a medicine/task to a specific date or repeating schedule, check what is pending today, tick/untick items for a date, or turn TTS on/off.

## 4. Goals, success metrics, non-goals, anti-goals

- Goals:
  1. Any note accepts one or more inline `calendar` blocks via `/calendar` (`Task calendar` in slash menu).
  2. One calendar holds multiple independent items (1 to 200), each with its own schedule (`once`, `daily`, `weekly`, `weekdays`/custom days, `monthly`), optional time, optional note/dosage, optional reminder offset (`rm`), per-item `speak` (TTS override), and per-item `loud` override.
  3. Completion is strictly **per-date** (`item.done['YYYY-MM-DD'] = true`). Ticking today never marks tomorrow or yesterday done; un-ticked items stay pending and keep alerting for that day.
  4. All due un-ticked items flow through `collectReminders()`, `checkReminders()`, reminder banner, bell inbox, `server/src/index.ts` FCM push, `UsagePollService.java` Android background polling, and `desktop.js` Windows tray notifications.
  5. Users can toggle TTS at three scopes: global (`Settings → Features` / `offidia:remind-speak`), per-calendar (`b.speak`), and per-item (`item.speak`).
  6. AI agent can read calendars, add/update/delete items, tick/untick items for any date, change calendar settings (including `speak`/`loud`), and toggle global TTS.
- Success metrics (verifiable):
  - Zero console/page errors across all new and existing Playwright tests (`tests/task-calendar.test.js`, `tests/todo-remind.test.js`, `tests/remind-repeat.test.js`, `tests/todo-view-tap.test.js`).
  - `node tools/build.mjs --check` passes (and `node tools/icons.mjs --check`, `node tools/i18n.mjs --check` clean).
  - Visual QA screenshots verified at 375, 768, 1440, 1920 in light and dark modes with zero horizontal overflow.
- Non-goals:
  - Replacing existing database calendar view (`db-view-calendar.js`).
  - Multi-time array per single item (morning + night = two items, keeping `done[date]` unambiguous).
  - Native OS TTS engines in Rust/Java (WebView/browser `speechSynthesis` via `remind-speech.js` stays the single TTS path).
  - Calendar drag-and-drop rescheduling between days (edit popover changes start date/repeat cleanly).
  - External Google/ICS calendar sync.
- Anti-goals (would be a failure even if it works):
  - Ticking a recurring medicine permanently completing future days.
  - Polluting `S.doc.pages` or the sidebar with hidden DB pages/rows for an inline calendar.
  - Breaking existing `db-calendar` slash command, `todo-remind.js`, or `collectReminders()` behavior for existing pages/blocks/chips.
  - Creating horizontal overflow on 375px mobile viewports.

## 5. Appetite and constraints

- Stack: Vanilla JS/CSS in `src/` (single global scope concatenated via `src/js/order.txt` and `src/css/order.txt`), Bun + TypeScript backend (`server/src/index.ts`), Capacitor Android Java (`UsagePollService.java`), Tauri desktop bridge (`desktop.js`).
- Zero new npm/Cargo/Gradle dependencies.
- Icons: use existing `ICONS` entries in `src/js/icons-data.js` (`calendar-days`, `bell`, `clock`, `plus`, `check`, `square-check`, `trash-2`, `settings`, `headphones`, `refresh-cw`, `x`) — no hand-edits to `icons-data.js`.
- UI copy wrapped in `tt('English source', vars)` and synced with `node tools/i18n.mjs --sync`.
- `PageModel.data` is `Schema.Types.Mixed` (`server/src/index.ts:94`), so no MongoDB migration needed.
- Work directly on `main` (per `AGENTS.md`).

## 6. Functional requirements

- **FR-1 (Insert dynamically in any note)**: Typing `/` in edit mode lists `Task calendar` (`t: 'routine-calendar'`, keywords include `calendar`, `medicine`, `pill`, `routine`, `schedule`, `task`, `habit`, `daily`, `todo`, `reminder`, `tts`). Choosing it inserts a `calendar` block via `defineBlock('calendar', ...)`. Also creatable via AI `insert_blocks`. Verification: Playwright slash-menu test + `doc.pages[].blocks` assertion.
- **FR-2 (Multipurpose item schema & CRUD)**: Each calendar block holds `title`, `view` (`'month'|'agenda'`), `speak` (boolean, absent = `true`), `loud` (boolean, absent = `true`), and `items[]`. Each item has `{ id, title, note?, start, until?, time?, rm?, repeat, days?, speak?, loud?, color?, done? }`. Users can add, edit, duplicate (for morning/night doses), and delete items from the calendar UI (inline quick-add on selected date + full Add/Edit modal/popover). Verification: unit/Playwright CRUD + `normalizeDoc` roundtrip.
- **FR-3 (Recurrence evaluation)**: `calItemOnDate(item, dateStr)` matches:
  - `'once'`: `dateStr === item.start`
  - `'daily'`: `dateStr >= item.start && (!item.until || dateStr <= item.until)`
  - `'weekly'`: `dateStr >= item.start && (!item.until || dateStr <= item.until)` and (if `item.days?.length`, `item.days.includes(dow)`, else same weekday as `item.start`)
  - `'monthly'`: `dateStr >= item.start && (!item.until || dateStr <= item.until)` and day-of-month equals `min(startDay, daysInMonth(dateStr))` (Jan 31 -> Feb 28 -> Mar 31 clamp).
  Verification: Playwright assertions covering once, daily, custom weekdays `[1,3,5]`, monthly clamping, `until` cutoff.
- **FR-4 (Per-day tick persistence, view-mode tap)**: Clicking a checkbox for `(item, dateStr)` toggles `item.done[dateStr]` (`true` vs deleted) inside `commit()` without touching other dates. Works in both edit mode and view mode on unlocked pages (`!pageLocked(p)`), disabled on locked pages (matching `tests/todo-view-tap.test.js`). Unticking clears the done entry and re-enables pending display/alerts. Verification: Playwright test ticking day D in view mode and edit mode, asserting day D+1 stays unticked and locked page refuses toggle.
- **FR-5 (Calendar UI — Month grid + Day agenda)**: Renders a 7-column Sun–Sat month grid (`.cal-grid`) mirroring `.db-cal` visual tokens (`--bg`, `--line`, `--danger` today pill, `--ok` done state, `--warn`/`--danger` pending due state) with header controls (`‹`, `Today`, `›`, title, today progress badge `done/total`, Month/Agenda switch, TTS quick toggle, `+ Add`, settings). Below the grid (or full view in Agenda mode), renders the selected day's ordered task list with 44px-friendly touch checkboxes, time badge, note/dosage, repeat label, Hear button, edit/delete actions, and inline quick-add for that date. Responsive at 375/768/1440/1920 with zero horizontal overflow. Verification: Playwright layout + overflow + screenshot QA across light/dark.
- **FR-6 (Reminder engine integration & stays-pending-until-ticked)**: `collectReminders()` emits every scheduled, un-ticked calendar item whose reminder window covers near-now (latest past within 30 days + next future, excluding `archived`/`tpl`/`tplEdit` pages). Key format: `cal:${b.id}|${item.id}|${date}|${rm}`. `doneRemindItem(r)` checks `r.cal` and sets `item.done[r.cal.date] = true` (does NOT silence future dates). While un-ticked and `loud !== false`, `checkReminders()` re-alerts every 10 minutes (`RM.alertAt`) until ticked or snoozed. Verification: Playwright test with fake/past timestamps checking `collectReminders()`, `doneRemindItem()`, repeat alert eligibility, and next-day persistence.
- **FR-7 (TTS & Notification controls across 3 scopes)**:
  - Effective `speak` for an item = `item.speak !== undefined ? item.speak : (b.speak !== false)`.
  - Effective `loud` for an item = `item.loud !== undefined ? item.loud : (b.loud !== false)`.
  - Calendar header exposes one-tap TTS toggle (`b.speak`); item editor exposes `Speak when due` (Inherit / On / Off) and `Loud repeat` (Inherit / On / Off).
  - Global `offidia:remind-speak` toggle is added to `Settings → Features` (`settings-panel.js`) so users find it on web, mobile, and Windows desktop.
  - Each agenda row offers a `Hear` button calling `speakReminderText()`.
  Verification: Playwright test asserting `speak:false` at item, calendar, and global levels suppresses `speechSynthesis.speak`, while `true` speaks (via stub).
- **FR-8 (Cross-platform reminder delivery)**:
  - **Web/PWA**: `collectReminders()` + `checkReminders()` + `server/src/index.ts` `extractRemindersFromPageData()` extracts `b.type === 'calendar'` items (skipping dates where `item.done?.[date] === true`), emitting stable key `cal:${blockId}|${itemId}|${date}|${rm}`.
  - **Android**: `viewer.js` automatically schedules local notifications + Done/Snooze from `collectReminders()`. `UsagePollService.java` `extractTimed()` mirrors calendar item extraction (skipping `item.done[date]`).
  - **Windows desktop**: `desktop.js` runs its 60s check regardless of `document.hidden` (so tray-minimized windows notify), tracks `fired[key] = lastFiredMs` instead of boolean/permanent lock, re-fires `loud !== false` items every 10 min until ticked, and prunes dead keys.
  Verification: server extraction unit self-check via Bun, `desktop.js` syntax + logic test, Java syntax check if javac/gradle available (else static audit reported honestly).
- **FR-9 (AI agent tools)**: New `src/js/ai-agent-calendar.js` registers 4 tools via `aiAddTools`:
  1. `read_calendar` (read): list calendars and scheduled items + per-date `done` status for a `date` (default today) or `days` range.
  2. `manage_calendar_item` (write): `add | update | delete` an item in a calendar block (auto-picks sole calendar on page if `block_id` omitted).
  3. `set_calendar_done` (write): tick or untick item(s) by `item_id`, fuzzy `title`, or `all: true` on a given `date` (default today).
  4. `set_calendar_settings` (write): update `title`, `speak`, `loud`, `view`.
  Plus `assistant-bridge.js` `ui_action` adds `set_remind_speak { enabled: boolean }` to toggle global TTS. `aiSystemPrompt` (`src/js/ai-chat.js`) mentions calendar tools in one line. Verification: Playwright AI test using `routeCommandCode` stub invoking `read_calendar`, `manage_calendar_item`, `set_calendar_done`, `set_calendar_settings`, and verifying doc mutations + undo.
- **FR-10 (Fix snooze key bug on structured block reminders)**: Update `remindBaseKey()` / `snoozeReminders()` (`src/js/mention-date.js:294,303`) so snoozing a structured block reminder (`|todo` suffix) matches `remindSnoozed(r.key)` cleanly without breaking native `|due` stripping. Verification: assertion in `tests/todo-remind.test.js` or `tests/task-calendar.test.js`.
- **FR-11 (Export, search, copy/paste, undo)**: `defineBlock('calendar', ...)` implements `plain(b)` (search), `md(b)` (Markdown table/checklist summary), `html(b)` (HTML export), `normalize(b, out)` (strict sanitization of dates, times, colors, ids, done map). Full undo/redo works automatically via `commit()`. Verification: `normalizeDoc` idempotency + Markdown/HTML export assertions in `tests/task-calendar.test.js`.

## 7. Quality bar

- Performance: calendar month render (`<= 200` items × 42 cells) completes in `< 16ms` on desktop Chromium; `collectReminders()` adds `< 2ms` per tick.
- Security: all user strings escaped via `h()` / `textContent` / `escapeHtml()`; `normalize()` validates dates (`validDateAttr`), times (`HH:MM`), `rm` allowlist, `repeat` allowlist, `days` integers `0..6`, `color` allowlist, `title <= 200`, `note <= 500`, `done` keys match `/^\d{4}-\d{2}-\d{2}$/`, max 200 items per block, max 2000 `done` entries pruned to oldest? (keep all real user history up to 4000 keys per item, drop oldest on overflow).
- Accessibility: semantic `role="grid"` / day buttons with `aria-label` (date + pending/done count), checkboxes with `aria-label` (title + time + date), visible focus rings, `aria-pressed` on view/TTS toggles, `>= 44px` touch targets at `<= 900px`.
- Responsive: clean layout at `375px`, `768px`, `1440px`, `1920px`; zero horizontal overflow (`scrollWidth <= innerWidth`).
- Dark mode: uses `@media (prefers-color-scheme:dark)` + existing CSS custom properties (`--bg`, `--side`, `--line`, `--fg`, `--muted`, `--faint`, `--accent`, `--danger`, `--ok`, `--warn`).
- i18n: every UI string wrapped in `tt(...)`; `node tools/i18n.mjs --check` passes.

## 8. Surfaces and flows

1. **Inline calendar block (Month view)**:
   - Empty state: shows clean month grid + `"No items scheduled yet"` prompt in day agenda with `+ Add medicine or task` button (edit mode) or subtle empty text (view mode).
   - Populated state: day cells show date number, compact task pills (desktop) / status dots + `done/total` badge (mobile), red highlight on today, muted tint on out-of-month cells, accent ring on selected day.
   - Selected day agenda: chronological list (`time` ascending, untimed last), checkbox, time badge, title, note, recurrence tag, `Hear`, `Edit`, `Delete`, inline quick-add input.
   - Locked page state: checkboxes and mutations disabled; viewing/navigating months/Hear still works.
2. **Inline calendar block (Agenda view)**:
   - Shows selected day + next 6 days grouped by date with checkboxes and quick-add.
3. **Add/Edit Item popover (`openPop`) & Calendar Settings popover (`openPop`)**:
   - Item form: Title, Note/dosage, Start date, End date (optional), Time (optional + checkbox), Repeat (`Once`, `Daily`, `Weekly`, `Custom days`, `Monthly`), Weekday pills (S M T W T F S), Reminder offset (`REMIND_TIME` / `REMIND_DAY`), Speak when due (`Inherit` / `On` / `Off`), Loud repeat (`Inherit` / `On` / `Off`), Color dot picker, Duplicate, Delete.
   - Calendar settings: Title, Default view (`Month` / `Agenda`), Speak reminders aloud (default ON), Loud repeating alerts (default ON), Global speech link/toggle.
4. **Reminder Banner & Bell Inbox**: calendar items appear identically to other reminders with `Open` (jumps to calendar block), `Hear`, `Snooze`, `Done` (ticks `item.done[date] = true`).
5. **Settings → Features**: adds `Speak reminders aloud (TTS)` checkbox (`offidia:remind-speak`).
6. **AI Chat**: natural English/Bengali commands invoke `read_calendar`, `manage_calendar_item`, `set_calendar_done`, `set_calendar_settings`, `ui_action(set_remind_speak)` with normal approval card (`ask` mode) or instant execution (`auto` mode).

## 9. Data and contracts

Block shape (inside `page.blocks`):

```json
{
  "id": "b_cal1",
  "type": "calendar",
  "title": "Daily Medicines",
  "view": "month",
  "speak": true,
  "loud": true,
  "items": [
    {
      "id": "ci_1",
      "title": "Vitamin D",
      "note": "After breakfast",
      "start": "2026-12-19",
      "until": "2027-01-31",
      "time": "09:00",
      "rm": "0",
      "repeat": "daily",
      "days": [0, 1, 2, 3, 4, 5, 6],
      "speak": false,
      "loud": true,
      "color": "green",
      "done": {
        "2026-12-19": true
      }
    }
  ]
}
```

Rules:
- Omit optional fields when at default (`speak` omitted = inherit / `true`, `loud` omitted = inherit / `true`, `rm` omitted = `'0'`, `until`/`time`/`note`/`color`/`days` omitted if empty, `done` omitted if empty).
- Reminder key (client, server, Android, desktop): `cal:${blockId}|${itemId}|${date}|${rm}` (Android appends `|due` in `UsagePollService`, stripped by `remindBaseKey()`).
- `collectReminders()` item extends standard shape with `cal: { blockId, itemId, date }` so `doneRemindItem()` ticks `item.done[date] = true` in place.
- Document format comment updated in `src/index.html`.

## 10. Integrations and dependencies

- `speechSynthesis` (`src/js/remind-speech.js`): fails silently/queues until gesture when blocked by autoplay; unsupported browsers hide nothing harmful and mark `speak` inactive gracefully.
- Browser `Notification` API / FCM (`pwa/sw.js`, `server/src/index.ts`): fallback to in-app banner + bell inbox when permission denied or `FCM_SERVICE_ACCOUNT_PATH` unconfigured.
- Android `UsagePollService.java` + `LocalNotifications` (`viewer.js`): offline polling keeps reminders working when app closed; Done/Snooze syncs back on app open via `OffidiaNative.consumeDone()`.
- Windows Tauri `desktop.js` + `src-tauri/src/lib.rs`: tray notification uses `invoke('remind_notify')`; OS notification permission denial caught silently; TTS uses WebView2 `speechSynthesis`.

## 11. Scope (Ambition Pass)

| Candidate | Decision | Reason |
|---|---|---|
| Dynamic inline `calendar` block via `/calendar` | **Must** | Core request: add calendar inside any note dynamically |
| Multiple items/day + multipurpose labels/notes | **Must** | Medicines (1-5+/day) + any task/habit |
| Recurrence: once, daily, weekly, custom weekdays, monthly | **Must** | Medicine & routine schedules need weekday/daily/monthly |
| Per-date `done[YYYY-MM-DD]` checkbox persistence | **Must** | Core request: tick for that day only, pending until ticked |
| View-mode checkbox ticking (unlocked pages) | **Must** | Matches `todo-view-tap.test.js`; effortless daily use |
| Per-item, per-calendar, and global TTS toggle | **Must** | Core request: choose whether TTS is on/off |
| Loud repeating alerts (10 min until ticked) | **Must** | Core request: stays active until ticked |
| AI agent read/add/edit/delete/tick/settings tools | **Must** | Core request: AI ticks or adds tasks for dates |
| Web/PWA + Server FCM + Android Java + Windows `desktop.js` | **Must** | Core request: works across mobile app, web, Windows |
| Month grid + selected-day Agenda + Agenda-week view toggle | **Should** | Very low code cost, great UX on both desktop & mobile |
| Duplicate item quick button (morning/night doses) | **Should** | Common medicine pattern, 3 lines of code |
| Fix `snoozeReminders` `|todo` key mismatch | **Should** | Direct verified bug affecting structured reminder snooze |
| `Settings → Features` global TTS checkbox | **Should** | Discoverable global TTS switch on all platforms |
| Inline quick-add bar inside selected day | **Should** | Fast daily entry without modal friction |
| Multi-time array (`times: []`) per single item | **Won't (this time)** | Complicates `done` keys and UI; Duplicate item covers morning/night cleanly |
| Drag-and-drop rescheduling across calendar days | **Won't (this time)** | Edit modal covers date changes; drag adds touch conflict risk |
| Native Rust / Android `TextToSpeech` plugin | **Won't (this time)** | New native build deps; WebView `speechSynthesis` already shared across platforms |
| Native Windows toast action buttons (Rust) | **Won't (this time)** | Requires Tauri plugin/WinRT changes outside JS; documented as follow-up |
| External ICS / Google Calendar sync | **Won't (this time)** | Out of scope for single-file note app |

## 12. Risks, mitigations, and alternatives

- **Risk**: `calendar` slash command collides visually with `db-calendar` (`Calendar view`).
  - *Mitigation*: `db-calendar` stays intact (`t: 'db-calendar'`, `Calendar view`). New block uses `t: 'routine-calendar'`, `label: 'Task calendar'`, `kw` includes `calendar`. Both appear cleanly when typing `/calendar`.
- **Risk**: Mobile 375px 7-column grid overflows with multi-item chips.
  - *Mitigation*: At `<= 900px`, grid cells show date number + progress pill/dots only; full task list lives in the spacious day agenda panel directly below the grid.
- **Risk**: `desktop.js` notification spam after computer wakes from sleep.
  - *Mitigation*: Keep the 10-minute lookback window (`at > now - 600000`) for newly due items, cap 8 notifications per tick, and enforce 10-minute cooldown per key via `fired[key]` timestamp.
- **Risk**: `server/src/index.ts` sends push for a calendar item already ticked on another device if client hasn't synced yet.
  - *Mitigation*: Ticking calls `commit()` which triggers immediate MongoDB sync; server skips any date with `item.done[date] === true`.
- **Alternative rejected**: Extending `db-view-calendar.js` instead of a new block. Rejected because DB rows pollute `S.doc.pages`/sidebar, lack per-day recurrence/checklists, and require bridging arbitrary DB props into 3 reminder extractors.

## 13. Verification and traceability

| Req | Files / Symbols | Test / Check |
|---|---|---|
| FR-1 | `src/js/block-calendar.js` (`defineBlock('calendar', ...)`), `src/js/order.txt`, `src/css/order.txt`, `src/index.html` | `tests/task-calendar.test.js` (slash insert) + `node tools/build.mjs --check` |
| FR-2 | `src/js/block-calendar.js` (`normalizeCalBlock`, `openCalItemPop`) | `tests/task-calendar.test.js` (add/edit/dup/delete + sanitize) |
| FR-3 | `src/js/block-calendar.js` (`calItemOnDate`, `calItemOccurrences`) | `tests/task-calendar.test.js` (once/daily/weekdays/monthly/until) |
| FR-4 | `src/js/block-calendar.js` (`toggleCalDone`), `src/css/block-calendar.css` | `tests/task-calendar.test.js` (view-mode tap, per-day isolation, locked guard) |
| FR-5 | `src/js/block-calendar.js` (`renderCalendarBlock`), `src/css/block-calendar.css` | Playwright visual QA 375/768/1440/1920 light/dark |
| FR-6 | `src/js/mention-date.js` (`collectReminders`, `doneRemindItem`), `src/js/block-calendar.js` (`calReminders`) | `tests/task-calendar.test.js` + `tests/todo-remind.test.js` + `tests/remind-repeat.test.js` |
| FR-7 | `src/js/block-calendar.js`, `src/js/settings-panel.js` (`offidia:remind-speak`) | `tests/task-calendar.test.js` (TTS inherit/on/off/global stub) |
| FR-8 | `server/src/index.ts`, `android/.../UsagePollService.java`, `desktop.js` | Bun self-check for `extractRemindersFromPageData` + `node --check desktop.js` + `desktop.js` unit test |
| FR-9 | `src/js/ai-agent-calendar.js`, `src/js/ai-chat.js`, `src/js/assistant-bridge.js` | `tests/task-calendar.test.js` (AI stub calling all 4 tools + `set_remind_speak`) |
| FR-10 | `src/js/mention-date.js` (`snoozeReminders`, `remindSnoozed`) | `tests/task-calendar.test.js` + `tests/todo-remind.test.js` |
| FR-11 | `src/js/block-calendar.js` (`plain`, `md`, `html`) | `tests/task-calendar.test.js` + `node tools/i18n.mjs --check` |

## 14. Rollout

- Purely additive block type (`calendar`); existing documents untouched.
- Build web (`www/index.html`) and desktop (`offidia.html` via `node tools/build.mjs --keep-doc` or default check).
- Rollback: removing the `calendar` entry from `order.txt` leaves stored blocks inert/harmless without data loss.
- Android APK / Windows installer pick up the updated JS/Java/desktop code on the next build; existing web/OTA users get JS/CSS updates immediately.

## 15. Open questions (with decided defaults)

1. Should ticking a medicine work in view mode too? **Default: Yes** on unlocked pages (matches `todo-view-tap.test.js`); locked pages stay read-only.
2. What should the default reminder time be if a user adds a task without picking a time? **Default: `09:00`** (matches `mention-date.js` dateless reminder base hour).
3. What should the default `speak` (TTS) and `loud` values be on a new calendar? **Default: both ON** (matches existing reminder defaults in `todo-remind.js`/`mention-date.js`), with one-tap switches in the calendar header, item modal, and global Settings.

## 16. Implementation contract

1. Create `src/js/block-calendar.js` + `src/css/block-calendar.css` and register in `src/js/order.txt` (right before `mention-date.js`) and `src/css/order.txt` (right after `todo-remind.css`).
2. Create `src/js/ai-agent-calendar.js` and register in `src/js/order.txt` (right after `assistant-bridge.js`).
3. Hook `calReminders()` into `collectReminders()` and `r.cal` into `doneRemindItem()` (plus fix `|todo` snooze matching) in `src/js/mention-date.js`.
4. Add global `Speak reminders aloud (TTS)` checkbox to `src/js/settings-panel.js`.
5. Add one-line calendar tool guidance to `src/js/ai-chat.js` and `set_remind_speak` action to `src/js/assistant-bridge.js`.
6. Mirror `calendar` block extraction in `server/src/index.ts` and `android/app/src/main/java/tc/wo/limdh/offidia/UsagePollService.java`.
7. Upgrade `desktop.js` to notify while tray-hidden, repeat loud reminders every 10 min until ticked, and prune dead keys.
8. Update `src/index.html` format comment and run `node tools/i18n.mjs --sync`.
9. Add `tests/task-calendar.test.js`, run build + tests + visual QA screenshots.
