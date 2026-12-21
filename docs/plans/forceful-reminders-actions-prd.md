---
title: Forceful Reminders, Reminder Actions, Contacts and Call Log
status: done
date: 2026-12-21
project: offidia
spec: docs/plans/forceful-reminders-actions.md
---

# PRD — Forceful Reminders, Reminder Actions, Contacts and Call Log

## 1. Status

- Owner: Offidia maintainers
- Status: approved (executing against user request, 2026-12-21)
- Date: 2026-12-21
- Plan: [forceful-reminders-actions.md](file:///home/lnp/PROJECTS/offidia/docs/plans/forceful-reminders-actions.md)
- Revision log:
  - 2026-12-21: Initial PRD drafted from the approved chat plan and codebase research.

## 2. Problem and intent

User request (Bengali summary translated to English):

> Offidia is mainly used for reminders. Add a forceful reminder option: loud alarm that repeats until I tick/confirm it; if I do not do the task it must keep forcing me through the day. This must be a universal option on any reminder, not for one specific task. Add dynamic reminder types: app-open triggers notify every time the target app is opened until ticked; call reminders open the call app from the notification; email reminders open email; open-app reminders launch the chosen app on tap. Read contacts and call log (read-only), never SMS; every action must require confirmation, the app must not call or send silently. Give the AI agent access to the same capabilities inside Offidia so the flow can be automated. Take all possible permissions up front so future updates go over OTA, not repeated APK rebuilds. Build the updated APK and serve it through the Cloudflare tunnel.

Evidence from current codebase:

- Reminder schema `{date, rm, txt?, speak?, loud?, trigger?, repeat?, repeatUntil?}` validated in `cleanRemind` (`src/js/todo-remind.js:12-36`), collected in `collectReminders`/`collectAppTriggers` (`src/js/mention-date.js:395-455`).
- Loud reminders repeat every 10 minutes in-app and schedule 3 local notifications (due/+10/+20) in `viewer.js:81-96`; closed-app timed reminders fire once per key in `UsagePollService.evaluateTimed`; app-open triggers are throttled by `REPEAT_MS = 600000` (`UsagePollService.java:51,166`).
- Native bridge `OffidiaNative` has no contacts, call-log, dialer, mail or open-app methods; manifest lacks `READ_CALL_LOG` and `USE_FULL_SCREEN_INTENT` (`AndroidManifest.xml:78-115`).
- OTA shell is served by Render (Docker runs `tools/build.mjs`); native gate `minNative` is read by `ota-client.js:64-67`; APK is served from `/home/lnp/offidia-apk` on port 8789 through `offidia-apk.advancequiz.cloud`.

## 3. Acceptance criteria

1. Structured reminders (page, any block, to-do) and date chips accept `force: true` and `action: {kind: 'call'|'email'|'app', value, label?}`; validation rejects bad kinds/values, and export/clipboard/format comment carry the new fields.
2. Reminder popovers (page/block and date chip) show a Forceful checkbox, an action selector, contact picker (native `listContacts`) or app picker, and manual entry.
3. Forceful reminders show a blocking in-app alarm sheet with Done and the action button, repeat the alarm sound/TTS/notification every minute while due, and never auto-dismiss. No snooze on forceful.
4. Android forceful reminders ring with a looping alarm ringtone and vibration through `RingService` (new silent channel `offidia_ring`), schedule exact alarms, show a full-screen `RingActivity` when permitted, reschedule after boot, and stop on Done. Done works from notification, full-screen activity and in-app.
5. App-open triggers fire on every new foreground open of the target package until ticked (event-timestamp comparison instead of the 10-minute throttle), and forceful triggers ring.
6. Notification tap/action buttons open the dialer (`ACTION_DIAL`), mail compose (`mailto:`) or target app launch intent; no `CALL_PHONE` and no SMS permission exist.
7. `listContacts` and `listCallLog` are read-only native methods with runtime permissions (`contacts`, new `calllog` alias); Settings has a permission card with statuses and grant/settings buttons for contacts, call log, notifications, exact alarms, full-screen intent, usage access, battery.
8. AI agent: `set_reminder` and block reminder fields accept force and action; new read tools `list_contacts`, `list_call_log`; new write tools `open_dialer`, `open_email`, `open_app` always ask for approval even in auto mode.
9. Server push data carries force/action and tap on Android executes the action; native poller reads synced prefs to stop alerts confirmed on another device.
10. Version bumped to 1.4.208 (versionCode 208); OTA manifest gates on `minNative: 1.4.208`; APK built, served on port 8789 and reachable through `offidia-apk.advancequiz.cloud`.

## 4. Out of scope

- SMS read or send (user decision: SMS stays manual).
- Calendar-block items force/action (calendar items keep their existing reminder fields).
- Automatic calls or messages: every action opens the target app/dialer/composer for user confirmation.
- Doc-level ack storage: cross-device confirmation uses the existing synced prefs plus native prefs fetch.

## 5. Risks

- `READ_CALL_LOG` and `USE_FULL_SCREEN_INTENT` are Play-restricted; fine for sideloaded APK.
- OEM battery killers can stop the foreground ring service; poller and exact alarms re-arm on app open/boot.
- Notification channels are immutable: the ring channel is new, so the native alarm needs the new APK.
- AI contact/call-log results are sent to the configured model provider only when the tool runs.
