# PRD — Reminder sentences, any-block reminders, spoken reminders

Status: approved plan (chat, 2026-12-17) → implementation. Source intent: user's Bengali dictation — type or speak a reminder sentence anywhere (whole page, a line, a to-do, via AI), app extracts date/time/label intelligently, all reminders feed one inbox, and a due reminder is spoken aloud (text-to-speech).

## Acceptance criteria

1. Reminder popovers (page/bell, block, date chip) accept a natural sentence typed or dictated: EN/BN/GU digits and day words, times (9am, সকাল ৯টা, સવારે ૯ વાગ્યે), relative offsets (`in 2 hours`, `২ ঘণ্টা পরে`), `rm` offsets (`1 day before`), and leftover text becomes the reminder label `txt`. Live preview shows the parse before Apply.
2. Any block type may carry `block.remind = {date, rm, txt?, speak?}` (was todo-only): normalized, collected, badged, block-menu setting, export (HTML + Markdown), survives type conversion. Checked to-dos still never remind.
3. Due reminders (existing 20s tick → banner/inbox/Notification) are also spoken once via `speechSynthesis` when the global pref is on (default on) and the reminder's `speak` is not false. Hear button in banner + inbox replays. Speech queued until first user interaction (autoplay guard). Language picked by script (Bengali/Gujarati/English).
4. Mic button in the reminder popover (where `SpeechRecognition` exists) dictates into the date field; language pref default `bn-IN`.
5. AI: `set_reminder` sets reminders on any block with `txt`/`speak`; block create/update accept `remind` on any block; docs tell the model to convert the user's sentence to ISO itself.

## Non-goals

- No server-side reminder scheduler/FCM sending (none exists in `server/` today; closed-app push stays external). Spoken playback only while app open.
- No selected-text reminder (P3, deferred). No new Capacitor plugin; mic hides where `SpeechRecognition` is absent (e.g. some WebViews).

## Files

New: `src/js/remind-speech.js`. Edit: `mention-date.js` (parser, chips, collect/check/speak), `todo-remind.js` (cleanRemind v2, popover), `block-registry.js`, `ui-block-menu.js`, `view-page.js`, `export.js`, `ui-more-menu.js`, `edit-block-ops.js`, `ai-agent.js`, `todo-remind.css`, `src/index.html` format comment, `i18n-en.js`, `order.txt`, tests.
