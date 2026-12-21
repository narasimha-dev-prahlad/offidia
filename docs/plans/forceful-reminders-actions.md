---
title: Forceful Reminders, Reminder Actions, Contacts and Call Log Plan
status: done
date: 2026-12-21
project: offidia
spec: docs/plans/forceful-reminders-actions-prd.md
---

# Implementation Plan — Forceful Reminders, Reminder Actions, Contacts and Call Log

PRD: [forceful-reminders-actions-prd.md](file:///home/lnp/PROJECTS/offidia/docs/plans/forceful-reminders-actions-prd.md)

## Task Order

1. **Frontend schema and engine** (`src/js/todo-remind.js`, `src/js/mention-date.js`, `src/js/remind-speech.js`, `src/js/export.js`, `src/js/ui-more-menu.js`, `src/index.html`, `src/css/todo-remind.css`)
   - `cleanRemindAction` + `force`/`action` in `cleanRemind`; popover Forceful checkbox, action selector, contact picker, app picker.
   - Chip attributes `data-force`, `data-act-kind/val/label`; collect in `collectReminders`/`collectAppTriggers`.
   - Forceful in-app alarm sheet, 60s repeat, beep loop, notification requireInteraction, Done/action buttons; no snooze.
   - Export/clipboard/format comment updates.
2. **Settings permissions** (`src/js/settings-panel.js`): permission card chips and status for contacts, call log, full-screen intent, notifications, exact alarms, usage access, battery.
3. **Server and AI** (`server/src/index.ts`, `src/js/ai-agent.js`, `src/js/assistant-bridge.js`, `src/js/ai-chat.js`)
   - `cleanRemindServer` + push data carry force/action; server chip extraction parses new attributes.
   - `set_reminder` + block reminder schema; `list_contacts`, `list_call_log`, `open_dialer`, `open_email`, `open_app`.
4. **Android native** (`android/app/src/main/java/tc/wo/limdh/offidia/*.java`, `AndroidManifest.xml`, `viewer.js`, `tools/assemble.mjs`, `tools/build.mjs`, root `build.mjs`, `android/app/build.gradle`)
   - Manifest: `READ_CALL_LOG`, `USE_FULL_SCREEN_INTENT`, queries, `RingService`, `RingActivity`, `AlarmReceiver`, boot/package-replaced filter.
   - `OffidiaNative`: `listContacts`, `listCallLog`, `openDialer`, `openEmail`, `openApp`, `calllog` alias, status, settings; `markRemindDone` stops ring.
   - `RingService`, `RingActivity`, `AlarmReceiver`, `RemindActionReceiver` stop hooks; `UsagePollService` force/action extraction, per-open triggers, force alarms, prefs ack fetch; `BootReceiver` reschedule.
   - `viewer.js` rules carry force/action, tap actions, skip local notifications for force.
   - Version 1.4.208 / 208; `minNative` floor 1.4.208.
5. **Tests and verification** (`tests/remind-force-action.test.js`, existing suites, build check, Android compile, visual QA).
6. **Delivery**: push main for Render OTA, build APK, copy to `/home/lnp/offidia-apk`, start port 8789 server, verify tunnel; update AGENTS.md and mark PRD/plan done.
