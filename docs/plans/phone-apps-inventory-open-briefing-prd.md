---
title: Phone app inventory, app-aware assistant, open briefing
status: approved
date: 2026-12-22
project: offidia
---

# Phone app inventory, app-aware assistant, open briefing — PRD

## Problem
- The Android app can list installed apps (`OffidiaNative.listApps`) but only inside reminder popovers. Nothing is stored on the server.
- The AI assistant cannot see which apps exist on the phone, so "buy from Blinkit" cannot become an app-open reminder or app launch.
- Web-created reminders sync to the app, but web cannot discover the package name for an app.
- Opening the app shows due reminders only in the in-app banner; Android WebView speech waits for a tap and `Notification` is unreliable.

## Scope
1. **Inventory sync**: on Android open/foreground and in background (`UsagePollService` + package-change receiver), collect `{pkg,label}` launcher apps, upload to server `PUT /api/device/apps`. Web reads `GET /api/device/apps`.
2. **AI flow**: new read tool `list_installed_apps`; system prompt asks the user first ("Should I check your phone and do it in the app?"), then matches label to installed package, offers open now or app-open reminder (`set_reminder` with `trigger_pkg` + `action_kind: app`). Never guesses packages.
3. **Open briefing**: on Offidia foreground, due reminders and pending app-open triggers fire one native heads-up notification and are spoken with Android `TextToSpeech` (no tap gesture needed).
4. **Spoken triggers**: app-open trigger rules carry `speak`; `UsagePollService.fire()` speaks when enabled.
5. **Settings**: Phone apps card shows synced devices/app count/last sync, Refresh and Clear.

## Out of scope
- Hardcoded package dictionary, app installs, Play Store scraping, usage stats storage, iOS/desktop app list.

## Acceptance
- Server stores per-owner device app lists, rejects malformed packages, caps 500 apps.
- `list_installed_apps` returns matching label/pkg from native (Android) or server (web).
- Prompt contains the ask-first app flow.
- Foreground briefing calls `OffidiaNative.announce` once per foreground open per item (5 s debounce).
- Trigger rules include `speak`; native `fire()` speaks.
- Tests cover inventory helpers, AI tool, prompt, settings/clear path, server routes.

## Risks
- New native methods need an APK rebuild; `minNative` bumps to 1.4.212.
- Installed app labels are sensitive: owner-scoped, clearable, never logged.
- Android 11+ package visibility relies on existing `<queries>` MAIN/LAUNCHER.
