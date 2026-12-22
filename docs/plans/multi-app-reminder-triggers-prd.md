---
title: Multi-app reminder triggers
status: approved
date: 2026-12-22
project: offidia
spec: docs/plans/multi-app-reminder-triggers-prd.md
---

# Multi-app reminder triggers — PRD

## Intent

One app-open reminder must be able to watch several Android apps. Opening any listed app fires the same reminder (same Done/Snooze state).

## Scope

- **Trigger field:** `remind.trigger.pkg` becomes a comma-separated package list (max 20, normalized, deduplicated). Existing single-package docs stay valid unchanged.
- **Chips:** `data-trigger` carries the same comma-separated list.
- **Editor popover + reminders panel quick-add:** accept a comma-separated list; the app picker appends to the list instead of replacing it.
- **AI `set_reminder`:** new optional `trigger_pkgs` string array (plus existing `trigger_pkg`); stored as the joined list. Prompt tells the model several apps are allowed in one reminder.
- **Native Android:** `UsagePollService` splits the list into valid packages, matches the foreground app against any entry; `OffidiaNative.setRules` accepts a rule when any listed package is installed. Rule key/fingerprint use the normalized joined list, so JS and native agree on Done/Snooze keys.
- **Exports/clipboard/panel labels:** automatically show the joined list (no separate field).

## Out of scope

- Per-app different reminder text or per-app Done state.
- Web push for app-open triggers (native-only path unchanged).
- Changing the server reminder scheduler (already skips trigger reminders).

## Acceptance

- `cleanRemind` normalizes and dedupes a package list; invalid entries are dropped; all-invalid drops the trigger.
- `collectAppTriggers` emits one rule per reminder with `pkg` = joined list and stable keys.
- AI `set_reminder` accepts `trigger_pkgs` and rejects bad packages with a `trigger_pkg` error.
- Existing single-package tests still pass; new multi-package tests pass.
- Java compiles (`:app:compileDebugJavaWithJavac`).

## Risks

- Native Java change needs a rebuilt APK to take effect on device; OTA JS alone only covers the web/editor side.
- Old APK builds reading a multi-package trigger fail `validPkg` and fire nothing until updated (single-package triggers keep working).
