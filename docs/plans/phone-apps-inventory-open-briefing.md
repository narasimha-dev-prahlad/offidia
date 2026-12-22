---
title: Phone app inventory, app-aware assistant, open briefing — plan
status: approved
date: 2026-12-22
project: offidia
---

# Implementation plan

## Server (`server/src/index.ts`)
- `DeviceApps` model `_id = sha256(owner + '|apps|' + deviceId)`, `owner`, `deviceId`, `name`, `platform`, `apps`, `updatedAt`.
- `PUT /api/device/apps`, `GET /api/device/apps`, `DELETE /api/device/apps/:deviceId`.

## Frontend
- New `src/js/apps-inventory.js` (after `prefs-sync.js` in `order.txt`): device ID (`offidia:device-id`), clean list, hash, `refreshInstalledApps`, `fetchInstalledApps`, `installedAppsLookup`, `clearInstalledApps`, auto sync on visibility/online/interval.
- `prefs-sync.js`: exclude `offidia:device-id`, `offidia:apps-hash`.
- `assistant-bridge.js`: read tool `list_installed_apps`.
- `ai-chat.js`: system prompt guidance for buy/order/app requests.
- `mention-date.js`: `runOpenBriefing` (due + pending app-open triggers → `OffidiaNative.announce`), debounce, visibility hook.
- `settings-panel.js`: Phone apps card (Refresh/Clear).
- `viewer.js`: rules include `speak`, `setSyncInfo` includes deviceId/deviceName, refresh apps + briefing on active, monitor always on.

## Android
- `OffidiaNative.java`: `deviceName` in `status()`, deviceId/deviceName in `setSyncInfo`, `announce()` (heads-up + TTS), listApps cap 500.
- New `Tts.java`, `PackageChangeReceiver.java`; manifest receiver; `UsagePollService` `maybeSyncApps`, speak in rules/fire/fireTimed.
- `build.gradle`: version 1.4.212 (212). `tools/build.mjs` + `build.mjs`: `minNative` 1.4.212.

## Verify
- `tests/phone-apps.test.js`, `tests/device-apps-routes.test.js`, related existing tests.
- `node tools/build.mjs --check`, mobile build, APK Gradle build, tunnel HTTP 200 + sha256.
