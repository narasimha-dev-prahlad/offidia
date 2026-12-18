# PRD — Server-side voice transcription (no client API keys)

Status: approved plan (2026-12-18), lane C upgrade of `docs/prd-gemini-transcription-models.md` and `docs/prd-voice-settings-pwa-background.md` voice-key sections.

## Intent

All voice transcription runs server-side. The browser/app never receives, stores, or sends any provider API key. Audio reaches the provider only through the Offidia server; transcripts return to the client.

## Acceptance criteria

1. No provider key in client code paths, network URLs/frames, responses, localStorage, or built bundles (Meta ASR + Gemini dictation + Gemini batch audio transcription).
2. `GET /api/settings/voice-key` and `GET /api/settings/gemini-keys` return status only (`hasKey` / `count`), never plaintext.
3. Realtime dictation preserved for Meta (24 kHz PCM, CUMULATIVE partials) and Gemini Live (16 kHz PCM, committed+interim paint), caret-anchored, never auto-send.
4. Gemini model×key advance and session reconnect behavior preserved, executed server-side (advance) and client-side via fresh tickets (reconnect).
5. Batch audio transcription for audio blocks runs through server `POST /api/asr/transcribe-audio`; model chain rules unchanged (3.5 skipped over 3600 s).
5b. CommandCode AI calls run through server `/api/ai/cc/*`; no CC key in bundle, page, or network. Notion import calls run through server `/api/import/notion` when server connected.
6. Keys resolve server-side per owner: stored encrypted per-user key (`usersecrets`, AES-256-GCM) first, env default (`OFFIDIA_META_ASR_KEY`, `OFFIDIA_GEMINI_KEYS`) second.
7. Settings paste-once key fields stay. Key never written back to DOM or storage after paste.
8. Offline/file mode: voice actions fail with a plain toast, no silent no-op.
9. `SpeechRecognition` reminder dictation unchanged (no provider key involved).

## Extended scope (owner directive 2026-12-18)

- Built-in CommandCode key proxy: server env `OFFIDIA_CC_KEY`, per-account Settings key stored encrypted server-side. Chat completions, model list/verify, and tool probe go through `/api/ai/cc/*`. No build-time key embedding.
- Notion token: stored encrypted server-side per account, import API calls proxied via `/api/import/notion`. Legacy localStorage token migrates once, then erased. Pure file mode keeps session-only direct calls.

## Explicitly out of scope

- WebDAV/cloud storage credentials for user-owned endpoints (client-direct by design; not provider API keys).
- Render dashboard secret values (owner pastes; repo declares `sync:false` names only).
- Rotating already-exposed keys at providers (owner action after launch).

## Diagnosis being fixed

Production voice broke because `OFFIDIA_SECRET_KEY` is not declared in `render.yaml` envVars (comment only), so key-storage endpoints return 503, and the Docker build passes no `OFFIDIA_META_ASR_KEY`, so build-embedded fallback is empty. Local loopback masked both.

## Contracts

- `POST /api/asr/ticket` `{provider, model?, lang?}` → `{ticket, expiresInSec}`. Owner from verified Bearer (existing `onRequest`). Ticket: random 32-byte, sha256-keyed in-memory, 120 s TTL, single-use, bound to owner+provider+model.
- `GET /api/asr/meta?ticket=` and `GET /api/asr/gemini?ticket=` WebSocket upgrade. Ticket + Origin validated in `onRequest` exemption; consumed on upgrade. Server dials provider upstream, injects Meta handshake / Gemini setup, forwards frames both ways.
- `POST /api/asr/transcribe-audio` `{data, mimeType, durationSec, model}` → `{text}`.
- `POST /api/settings/gemini-keys/add` `{key, index?}` merges server-side so client never needs existing keys.

## Ambition pass

| Idea | Verdict |
|---|---|
| Full server WS proxy, verbatim frame forwarding | Must — realtime partials required |
| Chunked HTTP upload instead of WS proxy | Rejected — loses realtime partials |
| Provider-side VAD/endpointing changes | Won't — providers unchanged |
| Per-user env keys in dashboard only, delete Settings fields | Rejected — paste-once onboarding kept, env is default fallback |
| Server-side audio storage/audit log | Rejected — forward only, log close codes only |
| Built-in AI (CC) key proxy | Later — separate job, streaming chat surface |

## Verification

- Client tests updated: `tests/voice-dictation.test.js`, `tests/gemini-dictation.test.js`, `tests/settings-panel.test.js`, `tests/audio-record.test.js` (if it seeds keys).
- New `tests/server-asr.test.js`: loopback ticket/WS/status-only endpoints + bun unit for proxy advance/setup/handshake injection and batch chain.
- Bundle grep: no `api.meta.ai` client dial, no `generativelanguage` client dial, no `?key=`, no embedded Meta key placeholder/filler.
- Device pass pending owner: Android WebView mic prompt, both engines realtime, batch transcribe, offline toast.
