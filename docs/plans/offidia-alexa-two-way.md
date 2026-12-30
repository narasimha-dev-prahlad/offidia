---
title: Offidia ↔ Amazon Alexa Two-Way Integration — Implementation Plan
status: approved
date: 2026-12-30
project: offidia
prd: /home/lnp/.opencode/plan/offidia-alexa-two-way-prd.md
---

# Implementation Plan — Offidia ↔ Alexa Two-Way

**Resolved decisions (user, 2026-12-30):** (1) Option A confirmation UX — reminder speech carries the question + confirm phrase; confirm via "Alexa, ask Offidia notes yes" or open skill Q&A; optional fixed-time Alexa Routine recipe documented. (2) Render free plan kept; external monitor pings `GET https://offidia.onrender.com/api/health` every 10 min (document as manual setup in `alexa/README.md`). (3) Voice data target — `add_note` creates standalone page; `add_reminder` appends todo block with `remind` to one `Alexa Inbox` page unless user names a note; pair binds explicit/current docId or `offidia:default-doc`. (4) Invocation `offidia notes`, locales `en-IN` + `en-US`.

**Rule for build agent:** on switching to Build mode, first materialize the canonical PRD + plan into `docs/plans/offidia-alexa-two-way-prd.md` and `docs/plans/offidia-alexa-two-way.md` (repo PRD gate), then execute tasks below. Do not touch unrelated editor features/UI. Do not add npm dependencies (`Dockerfile:24` uses `bun install --production --frozen-lockfile`).

## File Map

| File | Action | Purpose |
|---|---|---|
| `server/src/alexa-verify.ts` | New | Signature/cert/timestamp/applicationId verifier; dependency-injectable cert fetcher for tests. |
| `server/src/alexa-store.ts` | New | Mongo models (`AlexaPairCode`, `AlexaAccount`, `AlexaReminderLink`, `AlexaPendingConfirm`) + pairing/status/unlink helpers + Offidia page CAS helpers + prefs seen/snooze merge + `bumpDocRev`/`emitDocRev` integration. |
| `server/src/alexa-tools.ts` | New | Server-side Offidia voice tools (list/search/read notes, add_note, append_to_note, add_reminder, list_due) on the linked doc via `alexa-store.ts`; shapes matching `block-registry.js:45-73`; input validation/caps. |
| `server/src/alexa-brain.ts` | New | `CC_BASE` (`https://api.commandcode.ai/provider/v1`) chat/completions client using `resolveCcKey(owner)`; bounded tool loop (≤3 rounds, 4.5 s total deadline), OpenAI `tools` schema, deterministic fallback if no key/timeout. |
| `server/src/alexa.ts` | New | Webhook dispatcher (`handleAlexaWebhook(rawBody, headers)`), response builder (`alexaSpeak`), intent/session handlers, `Connections.Response`, `Messaging.MessageReceived`, `Reminders.*` events; Alexa Reminders API client; LWA + Skill Messaging client; pending-confirm logic; done/snooze semantics. |
| `server/src/index.ts` | Edit (small, 3 spots) | (1) `.onRequest` after `/api/health` check at `:978`: exempt exact `POST /api/alexa` (keep all other `/api/alexa/*` behind existing auth). (2) Add `.onParse((request, contentType) => ...)` capturing raw text for `/api/alexa` (Elysia `onParse` supported `server/node_modules/elysia/dist/index.d.ts:203`). (3) Add routes: `POST /api/alexa` webhook; Firebase-authed `POST /api/alexa/pair-code`, `GET /api/alexa/link`, `DELETE /api/alexa/link`. |
| `server/.env.example`, `render.yaml` | Edit (small) | Add `ALEXA_SKILL_ID` (required to enable webhook; 503 if unset), optional `ALEXA_CLIENT_ID`, `ALEXA_CLIENT_SECRET` (Skill Messaging), optional `ALEXA_AI_MODEL` default `deepseek/deepseek-v4.1-flash`. No secret values. |
| `src/js/settings-panel.js` (+ minimal CSS only if required) | Edit (minimal) | One compact "Alexa" card: linked status + notebook name, Generate 6-digit code button (`POST /api/alexa/pair-code` via existing `mongoApi`), code + expiry + voice instruction, Unlink button (`DELETE /api/alexa/link`). Uses `tt('...')`, run `node tools/i18n.mjs --sync`. No changes to any other UI. |
| `alexa/skill.json` | New | Skill manifest template: endpoint HTTPS `https://offidia.onrender.com/api/alexa`, `permissions: [{"name":"alexa::alerts:reminders:skill:readwrite"}]`, `events.subscriptions` for reminder events, custom apis. Verify against `https://developer.amazon.com/en-US/docs/alexa/smapi/skill-manifest.html` before finalizing. |
| `alexa/interaction-model.en-US.json`, `alexa/interaction-model.en-IN.json` | New | Invocation `offidia notes`, intents + `AMAZON.SearchQuery` slots. |
| `alexa/README.md` | New (short) | Console setup, env vars, Routine recipe, device test checklist. |
| `tests/alexa-verify.test.js` | New | Unit tests for verifier with generated RSA key + injected cert fetcher; valid + all reject cases. |
| `tests/alexa-webhook.test.js` | New | Loopback server + temp Mongo tests (pattern `tests/server-auth.test.js:18-20`): pairing, link, note create, reminder create with stubbed Reminders API (`apiEndpoint` local stub), `ReminderStarted` → PendingConfirm, ConfirmIntent → `checked:true` + prefs seen `'a'`, SnoozeIntent → prefs snooze future, event idempotency/out-of-order timestamps, unsigned rejection, pairing auth gate. Injectable mock `runAgent` (no external LLM). |
| `tests/alexa-client-sync.test.js` | New | Headless Chromium harness (`tools/test.mjs`): server-created page appears in open client after SSE poll; dirty client save does not delete server-added page (`gone:true` only iterates baseline `MONGO.pageHash`, `sync-mongo.js:225-230`); Done sets `checked:true` live. |

## Task Breakdown (serially by one writer at a time)

### T1 — Signature verifier (`server/src/alexa-verify.ts`)

- Inputs: `headers`, `rawBody` (string), `expectedSkillId`, optional `deps.fetchCert`. Return `{ok, reason}` never throws.
- Checks: `SignatureCertChainUrl`: `https` protocol, host exactly `s3.amazonaws.com`, port empty or 443, path starts `/echo.api/`; `Signature-256` present; fetch PEM chain with 5 s timeout, cache by URL bounded (≤32, evict on cert `validTo`); parse leaf `new X509Certificate(pem)`, verify `now` within `validFrom`/`validTo`, SAN includes `echo.api.amazon.com`, verify body signature with `cryptoVerify('sha256', rawBodyBytes, leaf.publicKey, Buffer.from(sig256,'base64'))`; JSON parse; `json.request.timestamp` within 150000 ms; `applicationId` from `context.System.application.applicationId` or `session.application.applicationId` equals `expectedSkillId`.
- **Verify:** `tests/alexa-verify.test.js` passes (valid passes; tampered body, bad signature, wrong host/path, expired cert, wrong SAN, old timestamp, wrong appId each rejected with no exception).

### T2 — Store & Offidia mutation helpers (`server/src/alexa-store.ts`)

- Models per PRD §6. Avoid circular imports: let `index.ts` pass `{DocumentModel, PageModel, PrefModel, bumpDocRev, emitDocRev}` via `initAlexaStore(deps)` called once before `app.listen`.
- Pair code: 6-digit `crypto.randomInt(0,1000000).toString().padStart(6,'0')`, hash sha256, expiry 10 min; verify+consume atomically (`findOneAndUpdate` `{_id:hash, usedAt:null, expiresAt:{$gt:new Date()}}`, `$set:{usedAt:now}`). Default docId: explicit valid doc → `PrefModel('global').data['offidia:default-doc']` if Document exists → most recent `DocumentModel` by `modified`.
- New page / append block / todo checked / remove remind: mirror server page PUT contract (`server/src/index.ts:1145-1191`) — CAS on `pageRev` with fresh read-merge on conflict, max 4 attempts; create page with `pos: Date.now()`, `pageRev: 1`, `state:'live'`, `trashId:null`; after write `bumpDocRev(docId)` then `emitDocRev(docId, rev)`.
- Page JSON shapes: page `{id:'p-'+8chars, title, icon:'', parent:null, created: isoNow, updated: isoNow, blocks:[...]}`; paragraph block `{id:'b-'+8chars, type:'p', html: escapeHtml(text)}`; todo block `{id:'b-'+8chars, type:'todo', html: escapeHtml(text), remind:{date, rm:'0', txt}}`.
- Prefs seen/snooze: read `PrefModel(<docId>)`, merge under `data['offidia:remind-seen:'+docId]` / `data['offidia:remind-snooze:'+docId]` (preserve other keys), `$set` + `$inc rev:1`; helpers `markSeen`, `clearSnooze`, `setSnooze`, `clearSeen`; format matches `UsagePollService.java:488-504` (`'a'`, ms epoch).
- **Verify:** store tests inside `tests/alexa-webhook.test.js` (valid page shape after `GET /api/docs/:id`; CAS conflict retry; prefs shape matches `jsAcked`).

### T3 — Server-side voice tools (`server/src/alexa-tools.ts`)

- Implement PRD FR-5 tools + `listDueReminders(docId, now)` (scan page.remind, block.remind; skip checked todo, archived/template; do not refactor existing extractor in `index.ts`; export/pass or duplicate compact ≤40 lines safely).
- `inboxPageId` idempotent find/create: find live page titled `Alexa Inbox`, else create; store on `AlexaAccount`; re-verify exists else recreate.
- **Verify:** through `tests/alexa-webhook.test.js` (create note, append to note, add reminder → `GET /api/docs/:id` has correct block/remind fields).

### T4 — AI brain (`server/src/alexa-brain.ts`)

- System prompt: current local clock/tz/offset (account timezone default `Asia/Kolkata`; store on `AlexaAccount`), linked docId, strict tool instructions (mirror `ai-chat.js:90-100` clock idea).
- Call `CC_BASE/chat/completions` with `Authorization: Bearer <resolved key>`, `model: process.env.ALEXA_AI_MODEL || 'deepseek/deepseek-v4.1-flash'`, `stream:false`, `messages`, `tools`, `tool_choice:'auto'`, `signal: AbortSignal.timeout(remainingBudget)`; key resolution via `initAlexa({resolveCcKey})` passed from `index.ts` (`:218`).
- Tool loop: assistant tool_calls → execute via `alexa-tools.ts` → append tool results → max 3 rounds or 4.5 s deadline; on timeout return `{reply: fallback, actions: executedSoFar}`.
- **Verify:** webhook tests use injected stub `runAgent` (no network); optional manual keyed probe with real `OFFIDIA_CC_KEY` on local server.

### T5 — Webhook dispatcher + Alexa API clients (`server/src/alexa.ts`)

- `handleAlexaWebhook`: verify signature first → parse JSON → route by `request.type`; events/messaging return 200 fast; intent/launch return `alexaSpeak(...)`.
- Intent handlers per PRD FR-4..FR-13. `alexaSpeak(text, opts)` builds `{version:'1.0', sessionAttributes, response:{outputSpeech:{type:'PlainText', text: clip(text, 6000)}, reprompt, shouldEndSession, card?, directives?}}`.
- Voice permissions: attempt `POST {apiEndpoint}/v1/alerts/reminders`; on 403/consent error or missing reminder permission → reply with `Connections.SendRequest` voice permission directive (exact schema from <https://developer.amazon.com/en-US/docs/alexa/smapi/voice-permissions-for-reminders.html> read at implementation time; fallback `AskForPermissionsConsent` card with `alexa::alerts:reminders:skill:readwrite`). Store pending reminder draft on `AlexaAccount.pendingReminder` so `Connections.Response` completes creation without re-running LLM.
- Skill Messaging: LWA token `POST https://api.amazon.com/auth/o2/token` (`grant_type=client_credentials`, `scope=alexa:skill_messaging`, client id/secret; cache exp-60s; env unset = graceful no-op); `POST {apiEndpoint}/v1/skillmessages/users/{userId}` `{data:{kind, alertToken, scheduledTime?}, expiresAfterSeconds:3600}`. On `Messaging.MessageReceived`: `context.System.apiAccessToken` → `PUT`/`GET`/`DELETE` `{apiEndpoint}/v1/alerts/reminders/{alertToken}` → return 200.
- `Reminders.*` event handler: fast write using `alertToken` + `body.status`; timestamp compare `Date.parse(request.timestamp)` vs `link.lastEventTs`; `ReminderStarted` → upsert `AlexaPendingConfirm`; `COMPLETED` → Done (FR-9) once; `DEFERRED` → snooze mirror; `ReminderDeleted` → status DELETED only.
- **Verify:** `tests/alexa-webhook.test.js` all scenarios pass; all handlers bounded <100 ms except LLM intent (stubbed).

### T6 — Server wiring (`server/src/index.ts`, `.env.example`, `render.yaml`)

- Imports + `initAlexa(...)` before `app.listen`; exact routes per File Map; `.onRequest` returns early for `POST /api/alexa` only before Firebase gate `:1000`; `mapResponse`/`onAfterHandle` only add headers.
- Env docs (`ALEXA_SKILL_ID`, `ALEXA_CLIENT_ID`, `ALEXA_CLIENT_SECRET`, `ALEXA_AI_MODEL`) with no values in `render.yaml` (`sync:false`).
- **Verify:** `tests/server-auth.test.js`, `tests/push-routes.test.js` pass; unsigned POST `/api/alexa` rejected; unauthenticated `POST /api/alexa/pair-code` returns 401 in firebase mode; server boots (`OFFIDIA_READY`).

### T7 — Settings Alexa card (`src/js/settings-panel.js`, minimal CSS if needed) + i18n

- Read existing Settings cards pattern; reuse exact button/input/card classes. Add card: title `tt('Alexa')`; status; button `tt('Generate link code')` → `POST /api/alexa/pair-code {docId: MONGO.docId}`; display code + instruction + validity; linked state shows `Linked to <notebook title>` + `tt('Unlink')` → `DELETE /api/alexa/link`; refresh via `GET /api/alexa/link` on open.
- Run `node tools/i18n.mjs --sync`; follow `src/js/i18n.js` contract.
- **Verify:** `OFFIDIA_FAST=1 node tools/build.mjs --keep-doc` passes; visual QA 375/768/1440/1920 light/dark (code shown, linked, error state).

### T8 — Alexa skill config files (`alexa/`)

- `skill.json` exact schema verified against official skill-manifest doc; no Amazon secrets committed.
- Interaction models `en-US` + `en-IN`, invocation `offidia notes`, intents listed in PRD + built-ins. Validate JSON with `node -e "JSON.parse(...)"`.
- **Verify:** JSON parses; README steps match exact console fields.

### T9 — Tests & regression gate

- New tests T1/T2/T3/T5/client sync. Run targeted tests then existing suites: server-auth, push-routes, todo-remind, date-chip-sync-dark, remind-force-action. Build checks and i18n sync.
- Frontend gate: visual QA Settings card (375/768/1440/1920, light/dark), no console errors.
- **Verify:** all commands exit 0 with receipts.

### T10 — Review & handover

- Independent `reviewer` (read-only): signature bypass, scoping/IDOR, race/idempotency on Done/Snooze, latency budget, unrelated diff, prefs format vs `UsagePollService.java:488-504`, manifest correctness.
- Independent `verifier` (read-only): reruns test/build commands and reports receipts.
- Fix verified defects serially; rerun affected tests.
- Handover: Render env vars (`ALEXA_SKILL_ID`, optional `ALEXA_CLIENT_ID`/`ALEXA_CLIENT_SECRET`), Alexa Console steps (create custom skill → import `en-IN`/`en-US` models → HTTPS endpoint `https://offidia.onrender.com/api/alexa` → Permissions: Reminders → Events: subscribe 5 reminder events → build → enable dev skill → Alexa app/Echo test), keep-alive decision applied, device test script (link code, add note, add reminder, listen at due time, confirm yes, check web sync, snooze, unlink).

## Subagent Execution Rules (binding — user directive)

- **Never more than 2–3 subagents open at once** (hard user limit: >3 concurrent free-model subagents cause disconnects/fallbacks). Prefer 2 concurrent.
- Small, narrow briefs per subagent (≤1 file/topic each), English output only.
- **Writes serialized:** only ONE writer at a time ever edits source files (global write lock). Other subagents during that time are read-only (`researcher`/`reviewer`/`verifier`).
- Waves (max active shown):
  1. Wave A (2): read-only researcher reads `settings-panel.js` card conventions + `src/js/i18n.js` contract while writer #1 implements T1 + test.
  2. Wave B (2): writer implements T2/T3; read-only verifier inspects `voice-permissions-for-reminders.html` directive schema + Reminders API examples for T5.
  3. Wave C (2): writer implements T4/T5/T6; read-only reviewer checks `index.ts` auth/origin wiring diff.
  4. Wave D (1 writer): T7 Settings card + i18n; then T8 `alexa/` files.
  5. Wave E (2): T9 tests + independent `reviewer` diff review; then `verifier` reruns receipts after fixes.
- Never exceed 3 total active subagents; state active count when reporting.

## Verification Commands (final receipt)

```bash
cd /home/lnp/PROJECTS/offidia
NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs tests/alexa-verify.test.js tests/alexa-webhook.test.js tests/alexa-client-sync.test.js
NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs tests/server-auth.test.js tests/push-routes.test.js tests/todo-remind.test.js tests/date-chip-sync-dark.test.js tests/remind-force-action.test.js
OFFIDIA_FAST=1 node tools/build.mjs --keep-doc
node tools/build.mjs --check
node tools/i18n.mjs --sync
node -e "for (const f of ['alexa/skill.json','alexa/interaction-model.en-US.json','alexa/interaction-model.en-IN.json']) JSON.parse(require('fs').readFileSync(f,'utf8')); console.log('alexa json ok')"
```

## Risks / Notes

- `server/src/index.ts` is 1609 lines; keep the diff to ~15 lines + imports; all new logic in `server/src/alexa*.ts`.
- `resolveCcKey`/`secretDecrypt` are private in `index.ts`: pass `resolveCcKey` into `initAlexa({resolveCcKey})` rather than moving code (or minimal additive `export`).
- Render free spin-down is the biggest real-world reliability risk; user decision needed before production readiness.
- Live Alexa voice verification needs user's Amazon Developer account + Echo device; automated tests cover signature verification with injected cert fetcher, webhook logic, Mongo writes, stubbed Reminders API; live device steps remain manual.
- Voice permissions directive JSON must be copied from official page during T5 (no invented directive name).
- Do not log raw body, tokens, or `ALEXA_CLIENT_SECRET`.

## Deep Research Addendum (2026-12-30) — full report in the PRD section 12

- **No official API exists** for third-party arbitrary unprompted Echo live speech or name-free skill mic launch. Alexa code/firmware cannot be modified to connect Echo to Offidia; AVS hobby tools are closed. Keep the official planned route (Reminders API + confirm phrase / open-skill pending Q&A + fixed-time Routine recipe).
- **In-session only explained:** `POST /v1/alerts/reminders` requires an active skill session (`apiAccessToken`) and explicit per-reminder consent; out-of-session create returns `NOT_IN_SESSION`. Out-of-session edit/delete of existing reminders works via Skill Messaging -> `Messaging.MessageReceived` -> fresh `apiAccessToken`. Offidia-originated reminders reach Echo through in-session `SyncRemindersIntent` / Routine custom action.
- **Alternatives evaluated (not part of v1 unless user asks):** fixed-time Alexa Routine Custom action (works now, fixed times, opens mic); Routines Custom Triggers (developer preview, en-US/en-CA, published skill + Amazon approval, immediate only); Timers API ANNOUNCE/LAUNCH_TASK (<=2 h, in-session); Proactive Events/Alexa-for-Apps push (notifications only, fixed schemas); unofficial `alexapy`/`alexa-remote2`/HA `alexa_devices` Speak/Announce (arbitrary TTS but ToS/account risk, no skill mic); rooted old Echo hardware (Firebreak/EchoMuse, brick+ToS risk, old models only); custom Home Assistant Voice PE/ESPHome or Offidia Android wake-word assistant (full duplex, non-Alexa).
- **Reminders guidelines:** avoid sensitive medical detail in reminder labels when possible; consent guidance applies. Record in `alexa/README.md`.
