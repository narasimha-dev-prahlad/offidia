# PRD — Audio notes recording

## 1. Status

- Owner: user request (2026-12-18), decisions locked in planning turn.
- Status: approved plan from planning turn; this PRD is the build contract.
- Revision log: r1 2026-12-18 — initial, from locked choices: topbar ⋯ only, Android native service in v1, insert at cursor in edit mode, transcript as separate text block below audio. r2 2026-12-18 — approved improvements: P0 result integrity (hash only after 2xx, saving state, peek/ack, upload retry), browser resilience (Wake Lock, IndexedDB recovery, download fallback, timer start), native notification Pause/Resume/Discard + permission settings path, filename with page title. Transcript paste/import deferred by user. r3 2026-12-18 — custom CSS audio player (waveform seek, ±10s, speed, download pill) replacing native controls; Gemini transcription into the audio block's own `transcript` field, rendered inside the player card (supersedes r1 separate-paragraph storage for new recordings).

## 2. Problem and intent

User creates a note, taps topbar ⋯, starts audio recording without leaving the note. Recording keeps going with screen off on Android. Audio lands in the note, uploads to R2. User downloads the audio, transcribes elsewhere, pastes transcript into the note.

## 3. Users and jobs

Single owner on browser (desktop/mobile web) and Android app (Capacitor WebView + native). Job: capture voice note in place, keep it with the note, attach transcript later.

## 4. Goals, success, non-goals

Goals: one-tap record from open note; background-safe recording on Android; audio playable and downloadable in note; transcript editable in note. Failure even if it works: silent data loss on stop, recording stops when screen locks in app, audio block with dead source. Non-goals: auto-transcription, waveform editing, trimming, sidebar row-menu entry, server changes, new Capacitor plugin.

## 5. Appetite, constraints

Existing stack only: concatenated `src/` app (`src/js/block-media.js:8` audio block exists), existing asset pipeline (`mongoEnsureAssets`, `src/js/sync-mongo.js:168`), existing `OffidiaNative` Capacitor plugin (no new plugin). No server change: `PUT /api/assets/:hash` exists (`server/src/index.ts:1082`), R2 via `assetPut` (`server/src/index.ts:490`).

## 6. Functional requirements

- FR-1: Topbar ⋯ menu (`pageToolItems`, `src/js/view-page.js:114`) first item `Record audio` (mic icon), only there. Hidden on folder, database, DB-row, locked pages. View mode enters edit first (same `act()` pattern as archive, `src/js/ui-more-menu.js:111`).
- FR-2: Recorder modal: elapsed timer, Stop, Cancel, Pause/Resume on browser path only. Esc/backdrop cannot dismiss mid-recording (`canDismiss`, `src/js/ui-dialog.js:5`).
- FR-3: Browser path: `getUserMedia` + `MediaRecorder` (pattern `src/js/meta-asr.js:145`). Keeps recording while tab/app alive. Mobile-browser screen-off is a documented limit (no platform guarantee), not a silent failure.
- FR-4: Android path: native microphone foreground service, persistent chronometer notification with Stop action, recording survives screen-off and WebView pause. Result handoff via prefs `pending_recording`; JS consumes on stop-poll, on visibility return, and handles notification-stop while modal open.
- FR-5: Insert: audio block at captured caret block in edit mode; empty caret `p`/empty media block is filled (mirrors `addMediaFiles`, `src/js/block-media.js:170`), otherwise inserted after anchor; no anchor → end of target page. Target page fixed at record start. Transcript lives on the audio block (`transcript` plain text, r3) and renders inside the player card; older notes keep their separate paragraph below.
- FR-6: Storage: browser blob embedded via `S.doc.assets` key `file-<cyrb53>` (same as `fileToMedia`, `src/js/block-media.js:118`), R2 upload on save via `mongoEnsureAssets`. Android service uploads directly `PUT /api/assets/<sha256>?mime=audio/mp4` with stored Bearer token (+401 Firebase refresh, pattern `UsagePollService.java:177`); JS self-maps manifest `hash→hash` before save (required, `src/js/sync-mongo.js:28`). Upload failure → JS embeds via base64 bridge read.
- FR-7: Download: audio block shows download link; asset blob URL in app/browser (`assetBlobUrl`, `src/js/block-media.js:143`), direct href for remote.
- FR-8: Errors: mic denied/unavailable → toast, no block, tracks stopped, no orphan native file. Cancel discards (native file deleted, pending cleared). Browser recording over `MEDIA_MAX` 100 MiB refused with toast. Upload failure never loses the only copy silently: native file kept until JS embed reads it.
- FR-9: Native result integrity: `hash` only after HTTP 2xx PUT. Stop writes `state:"saving"` pending (with path) before upload thread. JS peeks (`peekAudioRecord`), acks (`ackAudioRecord`, id-matched) after successful insert; recordings carry prefs-only `id` (UUID). Stranded files (path, no hash) retry upload on foreground/poll (`retryAudioRecord`); >32 MiB never goes through bridge base64.
- FR-10: Browser resilience: screen Wake Lock held while recording (reacquired on visibility), released on every exit. Chunks journal to IndexedDB (`offidia-audio-record`) as they arrive; stray session after reload offers recovery (insert or download, then clear). Embed failure downloads the blob instead of dropping it. Timer starts at capture start, not permission prompt.
- FR-11: Native controls + naming: notification Pause/Resume (chronometer pauses) and Discard actions. Mic permission denied → browser fallback; if browser capture also fails, toast action opens app settings (`openAppSettings`). Filename = page title (snapshot at start, sanitized) + timestamp + extension, both paths.
- FR-12: Player + transcription: audio blocks render a custom CSS player (play/pause, seekable waveform decoded from the audio, ±10s, speed cycle, prominent download). Transcribe button sends audio inline to Gemini (`gemini-2.5-flash`, `x-goog-api-key` from browser-local `offidia:gemini-key`, prompted when unset, never stored in the doc); result saved to block `transcript` and shown in the card; Edit opens a textarea modal. Inline cap 12 MiB with download-elsewhere guidance.

## 7. Quality bar

Timer updates ≤1s. Buttons ≥44px. Status text not color-only. Bottom sheet ≤900px via existing modal CSS. All UI strings `tt('…')` English source. No new secrets, no new endpoints, asset writes stay behind existing Bearer auth (`server/src/index.ts:1082`).

## 8. Surfaces and flows

States: idle (no modal), recording (timer, red-dot status), paused (browser), saving (native upload pending, controls disabled), error (toast + modal closes), cancelled (modal closes, nothing inserted). Permission-denied: toast `Could not start the microphone` style (`src/js/meta-asr.js:145` wording family).

## 9. Data and contracts

No new doc fields: audio block `{src,name,size,caption}` unchanged (`src/js/block-media.js:45`), transcript is a normal `p` block. Native prefs `pending_recording` JSON `{id,state?,hash?,path,mime,size,name,pageId,anchorId,error?}` (`id` prefs-only, never in doc). Plugin methods on existing `OffidiaNative`: `startAudioRecord` (+`nameBase`), `stopAudioRecord`, `cancelAudioRecord`, `consumeAudioRecord`, `peekAudioRecord`, `ackAudioRecord`, `retryAudioRecord`, `readAudioFile`. JS access `window.Capacitor?.Plugins?.OffidiaNative` with `typeof` guard (house pattern, `src/js/todo-remind.js:38`). Android: `FOREGROUND_SERVICE_MICROPHONE` permission, service `foregroundServiceType="microphone"`.

## 10. Integrations

R2 asset route (existing), Firebase token refresh in native (existing session), Capacitor bridge (existing plugin). Failure mode: token expired + no Firebase session in APK → native upload fails → base64 fallback embed. Offline browser: embed keeps audio in doc/draft, syncs later (existing offline contract).

## 11. Scope (ambition pass)

Must: FR-1..FR-8. Should: pause/resume browser (included, cheap). Could: live level meter (dropped, no need). Won't: auto-transcription via existing Meta ASR (realtime mic only, `src/js/meta-asr.js:154`; user transcribes externally by design), waveform, trim, sidebar entry, share sheet.

## 12. Risks, alternatives

- WebView-only recording on Android: rejected, dies screen-off (user core requirement).
- Direct hash src without manifest self-map: rejected, renders blank and fails save validation (verified in source).
- `fileToMedia` reuse for recordings: rejected, >5 MiB modal prompt mid-flow and link option useless for fresh recording; embed branch replicated instead (~10 lines).
- Android 14+ mic FGS needs `RECORD_AUDIO` granted before `startForeground(...,microphone)`; if denied, JS falls back to browser prompt path once.
- `START_STICKY` rejected for recording service: restart state loss; use `START_NOT_STICKY`, finalize best-effort in `onDestroy`.

## 13. Verification

| FR | Check |
|---|---|
| FR-1 | Headless test: `pageToolItems` first label + hidden on folder |
| FR-2, FR-3, FR-5, FR-8 | Headless test with stubbed `getUserMedia`/`MediaRecorder`: stop inserts audio + transcript below at anchor, tracks stopped, cancel inserts nothing, mic-denied inserts nothing |
| FR-4, FR-6 native | Gradle compile; device pass pending (screen-off record, notification Stop) — unverified until device run |
| FR-6 browser | Existing asset pipeline; build check + regression tests |
| FR-7 | Render code path + headless DOM check for download link |
| FR-9 | Code: hash set only in uploaded branch. Device: offline stop still inserts via path. |
| FR-10 | Headless: WakeLock stub counts, journal-then-reload recovery, embed-fail download spy |

Commands: `node tools/build.mjs --keep-doc`, `NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs audio-record`, Gradle `:app:assembleDebug` with JDK 21.

## 14. Rollout

Desktop build regenerated; mobile APK rebuild required once for native service (no OTA for native code). Rollback: revert feature commits; recorded audio blocks remain valid normal audio blocks.

## 15. Open questions

None blocking. Defaults taken: view-mode insert anchor = caret captured at menu build, else end of page; native fallback embed cap 32 MiB via bridge, above that toast keeps file path.

## 16. Implementation contract

1. New `src/js/audio-record.js` + `src/css/audio-record.css`, registered in both `order.txt` after `block-media` entries. Function declarations only at load; one guarded `visibilitychange` listener.
2. `pageToolItems`: prepend Record audio item; capture caret at build time.
3. `block-media.js` render: download link in audio branch.
4. Android: new `AudioRecordService.java`, methods on `OffidiaNative.java`, manifest service + permission.
5. `tests/audio-record.test.js` stubbed-media tests. `node tools/i18n.mjs --sync` after new `tt` strings.
6. r2: hash-after-2xx + saving state in `AudioRecordService`; peek/ack/retry in `OffidiaNative`; WakeLock + IndexedDB journal + download fallback in `audio-record.js`; notification Pause/Resume/Discard; filename page title + timestamp.
