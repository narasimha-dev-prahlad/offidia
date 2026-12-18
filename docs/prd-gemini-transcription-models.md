# PRD — Gemini transcription model setting (mic + audio blocks)

## 1. Status

- Owner: user (Bengali dictation, this task) + approved plan in planning chat, 2026-12-18.
- Status: approved → implementation.
- Revision log: 2026-12-18 created from approved plan and user decisions (scope mic+audio, Live-only on mic, no Meta fallback, `?key=` accepted v1).

## 2. Problem and intent

User words (paraphrase): the transcription button must be controllable from Settings — which model is used. Default stays Meta. A changed choice must persist in the database and apply on every device signed in with the same account. If a Gemini API key is saved, the four Gemini transcribe models become usable: Gemini Transcribe 1, Gemini 3.5 Transcribe, Gemini Transcribe Live 1, Gemini 3.5 Transcribe Live. On rate limit, move to another model; if that also fails, use another saved API key. Do not break existing behavior.

## 3. Users and jobs

Single owner-user, desktop browser + Android APK (same Google account). Job: pick one transcription model once and have dictation and audio-block transcription use it everywhere, with automatic fallback when a model/key is rate-limited.

## 4. Goals, non-goals, anti-goals

Goals: (a) one synced Settings choice drives assistant dictation and audio-block Transcribe; (b) default = today's Meta path, byte-identical behavior; (c) quota/auth failure advances model → key automatically; (d) no secret value ever enters prefs, the document, DOM (after paste), logs, or toasts.

Non-goals: server proxying/transcription; raising the 2-key cap (`block-media.js:452,471`, server `maxItems:2`); diarization/timestamps/custom-vocabulary UI; Files-API upload path (spike-gated alternative, §12).

Anti-goals: breaking Meta dictation (`meta-asr.js` untouched); silent provider switch to Meta after Gemini failure (user decision); losing typed text on any failure; auto-sending dictated text.

## 5. Appetite and constraints

Smallest change in the existing single-scope concatenated `src/` build (`src/js/order.txt`). No new dependency, no server change. Browser-only constraint: WebSocket cannot set headers, so Gemini Live authenticates with `?key=` (user-accepted v1; ephemeral-token endpoint is the upgrade path).

## 6. Functional requirements

- FR-1: Settings → Transcription section has a model `<select class="set-key" data-setting="transcription-model">` with values `meta` (label "Meta Muse (default)"), `gemini-transcribe-1`, `gemini-3.5-transcribe`, `gemini-transcribe-live-1`, `gemini-3.5-transcribe-live`. Verified: `tests/settings-panel.test.js`.
- FR-2: Choice stored as pref `offidia:transcribe-model` via `lsSet`; absent = `meta`. It is syncable (not in `PREFS_EXCLUDE`, `prefs-sync.js:5-15`) and seeds globally on other devices (`prefs-sync.js:29` scope rule). Gemini options are `disabled` while no Gemini key is saved; re-enabled by the existing key-load paint.
- FR-3: Reader validates against the allowlist; any other stored value behaves as `meta`. Verified: settings/gemini tests.
- FR-4 (mic, meta): `aiDictToggle` uses existing Meta path unchanged (`ai-chat-panel.js:354-379`, `meta-asr.js:91-173`).
- FR-5 (mic, Live): pref `gemini-transcribe-live-1`/`gemini-3.5-transcribe-live` streams mic PCM 16 kHz little-endian int16 over `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=<key>`; first frame setup `{"setup":{"model":"models/<id>","generationConfig":{"responseModalities":["TEXT"]},"inputAudioTranscription":{"languageCodes":[],"mode":"VERBATIM"}}}`; audio only after `setupComplete`; chunks `{"realtimeInput":{"audio":{"data":"<base64>","mimeType":"audio/pcm;rate=16000"}}}`; stop sends `{"realtimeInput":{"audioStreamEnd":true}}` then keeps reading until server close or 8 s timeout (Meta pattern, `meta-asr.js:133-141`).
- FR-6 (mic, batch selected): uses the Live sibling (`gemini-transcribe-1`→`gemini-transcribe-live-1`, `gemini-3.5-transcribe`→`gemini-3.5-transcribe-live`). Settings hint states this. No record-on-stop mode (user decision).
- FR-7 (mic text contract): engine synthesizes cumulative text (committed VERBATIM finals + current interim) for `onPartial`; exactly one terminal (`onFinal`|`onError`); `onFinal` never receives empty when interim/finals exist (falls back to last cumulative). Never auto-sends. Verified: `tests/voice-dictation.test.js` fake-WS.
- FR-8 (Live session cap): sessions cap at 10 min. Engine reconnects proactively at 9.5 min or on `goAway`, buffers PCM during the gap (bounded, drop-oldest beyond cap), flushes after `setupComplete`; committed finals are preserved, gap audio sent exactly once. Stop during reconnect cancels pending reconnect and mic capture.
- FR-9 (mic keyless): Gemini-selected mic with no key toasts "Gemini API key not set. Add it in Settings." and does not fall through to the Meta toast or Meta engine. Meta-selected keeps today's toast verbatim.
- FR-10 (audio, batch): audio-block Transcribe uses resolved batch model via existing inline `generateContent` request (`block-media.js:485-495` shape) with `generationConfig.audioTranscriptionConfig:{mode:"VERBATIM"}` added; existing prompt and `candidates[0].content.parts` parser unchanged. Assumption (confirm: one live call with a real key): dedicated transcribe models accept `generateContent` (API reference lists `audioTranscriptionConfig`; guide shows Interactions only). If rejected live, follow-up builds Interactions inline-`data` path — not in this change.
- FR-11 (audio resolution): batch-selected → that model; Live-selected → batch sibling; `meta` → `gemini-transcribe-1` (replaces deprecated `gemini-2.5-flash`, `block-media.js:446`). `gemini-3.5-transcribe` is skipped for audio longer than 3600 s (its limit; 8 h for Transcribe 1), advancing the chain.
- FR-12 (fallback chain): order = resolved model + key 1 → other class model + key 1 → resolved model + key 2 → other + key 2. Advance only on quota/auth/transient-connect failure: HTTP 429/403 (existing rule `block-media.js:504`), network `fetch` rejection, Live pre-transcript close codes 1008/1011/1006/1012/1013. Never advance on HTTP 400/other 4xx or Live 1007. Live chain applies only before first transcript of the session; after that, same-slot reconnect only, then error terminal. No Meta fallback ever (user decision).
- FR-13 (errors): audio failure toast includes final reason with model + key slot number only (`Transcription failed: {reason}`, reason ≤160 chars, e.g. `gemini-transcribe-1 key 2: http-429`). Existing restore/busy-reset behavior in `runTranscribe` (`block-media.js:607-626`) preserved.
- FR-14 (double-start): second mic click while key load/start is in flight is a no-op (starting guard in `aiDictToggle`), for both engines.
- FR-15 (i18n/build): all new UI strings via `tt('…')` + `node tools/i18n.mjs --sync`; `node tools/i18n.mjs --check` clean; build duplicate-name check passes.

## 7. Quality bar

Security: keys only in existing encrypted per-account stores (`/api/settings/gemini-keys`, `server/src/index.ts:1219-1236`) and memory/local fallback as today; never in pref, DOM after paste, toast, or error strings. Accuracy of speed claims: none made without a live key. Accessibility: select has `aria-label`, native keyboard operation. Offline: mic/audio failures preserve typed/existing transcript text (existing contracts).

## 8. Surfaces and flows

Settings popup (new select + hint in Transcription card; empty state = no Gemini key → options disabled). Assistant mic (states: idle, listening with cumulative partials, reconnecting gap — interim paint holds last cumulative, error toast + text preserved, keyless toast per FR-9). Audio card (busy "Transcribing…", success toast "Transcript added" unchanged, failure toast with reason, oversize message unchanged).

## 9. Data and contracts

One new pref (above). No schema, endpoint, or document change. Backward compatible: old builds ignore the pref; absent pref = today's behavior except audio default model (FR-11).

## 10. Integrations and dependencies

Gemini Live API (BidiGenerateContent raw WS) and `generateContent` REST — shapes from official docs fetched 2026-12-18: https://ai.google.dev/gemini-api/docs/live-api/live-transcribe , https://ai.google.dev/gemini-api/docs/transcribe , https://ai.google.dev/gemini-api/docs/models/gemini-transcribe-1 , https://ai.google.dev/gemini-api/docs/models/gemini-3.5-transcribe , https://ai.google.dev/gemini-api/docs/api-errors . Failure mode: quota/auth → FR-12 chain; hard failure → FR-13 toast.

## 11. Scope (ambition pass)

Must: FR-1..FR-15. Should: none deferred-needed. Could: ephemeral-token minting (rejected now: server endpoint cost, `?key=` accepted), diarization/timestamps (Won't: no UI surface asked), Files-API large-audio upload (Won't: 12 MiB cap stays), >2 keys (Won't: server cap by design).

## 12. Risks and alternatives

- `generateContent` rejection for dedicated models (assumption FR-10) → Interactions inline path follow-up.
- VERBATIM finals append vs SMART cumulative: engine uses VERBATIM + local accumulation (FR-7), immune to replay duplication because gap audio is sent once (FR-8).
- Live quota surfaces only as WS close code/reason (docs/api-errors) → FR-12 mapping; unverified live without a key.
- Alternatives rejected: segmented 5-button control (truncates at 460 px, `popups.css:42,48-53`); record-on-stop batch dictation (user rejected); Meta last-resort fallback (user rejected).

## 13. Verification and traceability

| FR | Files | Test/command |
|---|---|---|
| FR-1..3, FR-15 | `settings-panel.js`, `prefs-sync.js` (unchanged) | `tests/settings-panel.test.js` |
| FR-4,7,8,9,12,14 | `gemini-asr.js` (new), `ai-chat-panel.js`, `meta-asr.js` (unchanged) | `tests/voice-dictation.test.js` + new `tests/gemini-dictation.test.js` |
| FR-10,11,12,13 | `block-media.js` | `tests/audio-record.test.js` additions |
| FR-15 | i18n sync | `node tools/i18n.mjs --check`, `node tools/build.mjs --check` |

Commands: keyed web build per AGENTS.md, focused tests, then full suite via `NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs`.

## 14. Rollout

No migration. Rollback = revert commit; pref becomes inert. Post-release: user live smoke with real Gemini key (desktop + Android WebView mic, one Live dictation >10 min optional, one audio Transcribe per batch model).

## 15. Open questions

None blocking. Defaults taken: select over segmented; hint placement under select; audio `meta` default → `gemini-transcribe-1`.

## 16. Implementation contract

1. New `src/js/gemini-asr.js` after `meta-asr.js` in `order.txt:59`: model constants, allowlist getter, sibling resolvers, `geminiAsrStart({model, keys, onPartial, onFinal, onError})` implementing FR-5/7/8/12 (chain internal, one terminal), reusing `metaDownsample(...,16000)`/`metaToInt16` (`meta-asr.js:58-85`) and `window.__geminiAsrWS` seam mirroring `meta-asr.js:148`. All top-level names `gemini*`/`TRANSCRIBE_`-prefixed, no collisions.
2. `ai-chat-panel.js` `aiDictToggle`: starting guard (FR-14); branch meta vs Gemini-Live (sibling-resolved, keys via `geminiEnsureKeys()`); FR-9 toasts; shared paint/stop logic unchanged.
3. `settings-panel.js`: select + hint in Transcription card (after key inputs, before state line is fine); `onchange` → `lsSet('offidia:transcribe-model', v==='meta'?null:v)`; `geminiPaint` also disables/enables Gemini options from loaded key count.
4. `block-media.js`: replace `GEMINI_TRANSCRIBE_MODEL` hardcode with resolver (FR-11); chain loop model×key (FR-12) incl. fetch-reject advance; duration skip for 3.5; slot-labelled final error (FR-13); keep prompt/parser/cap. Pass `audio.duration` when finite.
5. Tests per §13; `node tools/i18n.mjs --sync`; AGENTS.md small addition under Voice/transcription contracts.
6. No server, CSS (unless select chewing needed — justify), `meta-asr.js`, or `prefs-sync.js` changes.
