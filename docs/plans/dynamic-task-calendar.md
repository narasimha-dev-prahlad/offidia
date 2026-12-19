---
title: Dynamic Multipurpose Task Calendar Plan
status: approved
date: 2026-12-19
project: offidia
spec: docs/plans/dynamic-task-calendar-prd.md
---

# Implementation Plan — Dynamic Multipurpose Task Calendar

PRD: [dynamic-task-calendar-prd.md](file:///home/lnp/PROJECTS/offidia/docs/plans/dynamic-task-calendar-prd.md)

## Task Order (single write-capable implementer, serial edits)

1. **Core calendar block (`src/js/block-calendar.js`, `src/css/block-calendar.css`, `src/js/order.txt`, `src/css/order.txt`, `src/index.html`)**
   - Data helpers: `calValidTime`, `calNormalizeItem`, `calNormalizeBlock`, `calItemOnDate`, `calItemsForDate`, `calEffectiveSpeak`, `calEffectiveLoud`, `calOccurrences`, `calRemindersForBlock`, `calMarkDone`, `calSetDone`.
   - `defineBlock('calendar', { init, fields, normalize, render, plain, md, html, menu, slash })` with slash item `t: 'routine-calendar'`, `label: 'Task calendar'`, `kw` covering calendar/medicine/pill/routine/schedule/habit/daily/todo/reminder/tts.
   - UI: header (editable title, today progress pill, Month/Agenda toggle, TTS quick toggle, `+ Add`, Settings), 7-column Sun–Sat month grid (desktop inline compact chips; mobile `<=900px` date + progress dots/counts), selected day agenda list (44px touch checkboxes, time badge, note/dosage, repeat label, Hear button, Edit/Duplicate/Delete, inline quick-add input for selected date).
   - Popovers (`openPop` / `modal`): Add/Edit item popover (title, note, start, until, time toggle, repeat once/daily/weekly/monthly + weekday pills, `rm` offset, `speak` Inherit/On/Off, `loud` Inherit/On/Off, color dot picker, Duplicate, Delete) and Calendar Settings popover (title, default view, default `speak`, default `loud`, global TTS link).
   - View-mode checkbox toggling allowed when `!pageLocked(p)`; locked pages read-only. `data-norubber` on root block container.
   - Update `src/index.html` format comment with `calendar` block schema.

2. **Reminder engine integration & snooze bug fix (`src/js/mention-date.js`)**
   - In `collectReminders()`: append `calRemindersForBlock(p, b)` for `b.type === 'calendar'`.
   - In `doneRemindItem(r)`: if `r.cal`, call `calMarkDone(r.pageId, r.cal.blockId, r.cal.itemId, r.cal.date)` and clear snooze/alertAt (never disables future days).
   - Fix `snoozeReminders()` / `remindSnoozed()` mismatch for structured block keys ending in `|todo`: normalize lookup with `remindBaseKey()` in `remindSnoozed()`/`remindSnoozedUntil()` (wait: check `sm[key]` vs `sm[remindBaseKey(key)]` so existing `-1` and native `|due` keys also keep working identically!).

3. **Global TTS switch in Settings (`src/js/settings-panel.js`)**
   - Add `Speak reminders aloud (TTS)` checkbox (`dataset: { setting: 'remind-speak' }`) bound to `RM_SPEAK_KEY` (`offidia:remind-speak`, `null` = on, `false` = off) inside `Features`.

4. **AI agent integration (`src/js/ai-agent-calendar.js`, `src/js/order.txt`, `src/js/ai-chat.js`, `src/js/assistant-bridge.js`)**
   - Register 4 tools via `aiAddTools`:
     - `read_calendar` (read)
     - `manage_calendar_item` (write: `add | update | delete`)
     - `set_calendar_done` (write: tick/untick by `item_id`, `title`, or `all: true` on `date`)
     - `set_calendar_settings` (write: `title`, `speak`, `loud`, `view`)
   - Update `aiSystemPrompt()` in `src/js/ai-chat.js` with one line mentioning calendar tools.
   - Add `set_remind_speak` action (`enabled: boolean`) in `assistant-bridge.js` `ui_action`.

5. **Cross-platform delivery (`server/src/index.ts`, `android/.../UsagePollService.java`, `desktop.js`)**
   - `server/src/index.ts`: extend `visitBlock` in `extractRemindersFromPageData` to emit un-ticked `calendar` block occurrences (key `cal:${blockId}|${itemId}|${date}|${rm}`, UTC-aware base date window covering `±1 day` so `tickPushReminders` filters cleanly by token `utcOffsetMin`).
   - `android/app/src/main/java/tc/wo/limdh/offidia/UsagePollService.java`: mirror `calendar` block extraction inside `extractTimed` (skipping `done[date] === true`, emitting `cal:${blockId}|${itemId}|${date}|${rm}|due`).
   - `desktop.js`: run 60s check even when `document.hidden` (tray-minimized Windows notifications), store `fired[key] = lastMs` so `loud !== false` repeats every 10 min until ticked, prune dead keys, cap 8/tick, avoid spam on wake (`at > now - 600000` for initial or already-tracked un-ticked items within 30 days).

6. **i18n sync, build, tests, visual QA, review**
   - Run `node tools/i18n.mjs --sync` and update `src/js/i18n-en.js` (sync auto-fills identity? check!).
   - Build `offidia.html` (`node tools/build.mjs --keep-doc` or `node tools/build.mjs`) and check `node tools/build.mjs --check`.
   - Write comprehensive `tests/task-calendar.test.js` covering FR-1..FR-11 (slash insert, CRUD, recurrence, per-day tick + view mode + locked guard, reminder collection + `doneRemindItem` + loud repeat + snooze bug fix, TTS inherit/on/off/global stub, AI agent 4 tools + `set_remind_speak`, export + normalize roundtrip, responsive overflow checks at 375/768/1440/1920 light/dark + screenshots).
   - Run `tests/task-calendar.test.js`, `tests/todo-remind.test.js`, `tests/remind-repeat.test.js`, `tests/todo-view-tap.test.js`, `tests/agent-native-bridge.test.js`, `tests/settings-panel.test.js`, plus Bun unit check for server `extractRemindersFromPageData` and Node unit check for `desktop.js`.
   - Launch independent `reviewer` + `verifier` subagents to audit diff and verify everything before reporting done.
