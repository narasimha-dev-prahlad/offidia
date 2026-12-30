---
title: Offidia ↔ Amazon Alexa Two-Way Voice Integration PRD
status: approved
date: 2026-12-30
project: offidia
spec: /home/lnp/.opencode/plan/offidia-alexa-two-way.md
---

# Offidia ↔ Amazon Alexa Two-Way Voice Integration — PRD

## TL;DR

Add an Alexa Custom Skill backed by the existing Offidia Bun/Elysia server (`server/src/alexa.ts` plus minimal wiring in `server/src/index.ts`). The user talks to Alexa to add notes and reminders into their Offidia notebook, and **Alexa Reminders** speak custom reminder text at due time on Echo. After a reminder fires, the user confirms ("Alexa, ask Offidia notes yes" or opens the skill and answers a pending question), which marks the Offidia reminder Done (to-do `checked: true` + `offidia:remind-seen:<docId>` ack) or snoozes it. No existing feature, editor UI, or AI tool is modified.

---

## 1. Goal & Problem

Offidia already has reminders, loud alarms, TTS, FCM push, and an in-app AI agent. The user wants Alexa as a two-way voice surface:

1. **Inbound (user → Alexa → Offidia):** say "Alexa, ask Offidia notes to add a note ..." or "...remind me to take medicine at 8 PM" and have it stored in the user's Offidia notebook.
2. **Outbound (Offidia → Alexa):** when a reminder is due (e.g. medicine), Alexa speaks a reminder with custom text on Echo on its own, asks whether it was taken, and the user's answer updates Offidia (Done or Snooze).

---

## 2. Verified Alexa Platform Facts

Verified from official Amazon documentation on 2026-12-30:

| Capability | Verdict | Evidence |
|---|---|---|
| Skill creates a reminder with custom spoken text + schedule | Yes | `POST /v1/alerts/reminders`, `alertInfo.spokenInfo.content[].text` (or `ssml` with `<speak>` only), `trigger.scheduledTime` / `offsetInSeconds`, `recurrenceRules[]`. <https://developer.amazon.com/en-US/docs/alexa/smapi/alexa-reminders-api-reference.html> |
| Echo speaks the reminder autonomously at due time | Yes | Alexa sounds a tone and says "Here's your reminder from <skill>: <text>", repeats twice unless "Stop". <https://developer.amazon.com/en-US/docs/alexa/smapi/alexa-reminders-overview.html> |
| Skill creates an Alexa reminder silently / out-of-session | No | Requires in-session `context.System.apiAccessToken`; out-of-session create fails `NOT_IN_SESSION`. Global permission `alexa::alerts:reminders:skill:readwrite` + per-reminder consent (voice permissions `Connections.SendRequest` or permissions card). <https://developer.amazon.com/en-US/docs/alexa/smapi/voice-permissions-for-reminders.html> |
| Backend learns when a reminder fires / completes / snoozes | Yes | Manifest event subscriptions: `REMINDER_STARTED`, `REMINDER_CREATED`, `REMINDER_UPDATED`, `REMINDER_DELETED`, `REMINDER_STATUS_CHANGED`. Payloads: `request.type` = `"Reminders.ReminderStarted"` / `"Reminders.ReminderStatusChanged"`, `request.body.alertToken`, `request.body.status` (`ON` / `COMPLETED` / `DEFERRED`), context carries `permissions.consentToken`, `apiEndpoint`, `userId`. Events may arrive out of order; redelivered until HTTP 200 ack. <https://developer.amazon.com/en-US/docs/alexa/smapi/add-events-to-your-skill-with-smapi.html> |
| Reminder firing opens our skill session or routes yes/no answer to skill | No | Reminders use Alexa's own reminder UX; no skill-session handoff at fire time. |
| Backend updates/deletes an existing Alexa reminder out-of-session | Yes (official pattern) | Obtain LWA token (`scope=alexa:skill_messaging`, client credentials from skill Client ID/Secret), `POST /v1/skillmessages/users/{userId}` with `{data:{operation:'GET'|'UPDATE'|'DELETE', alertToken, ...}}`; Alexa calls our endpoint with `Messaging.MessageReceived` carrying a fresh `context.System.apiAccessToken`, and we call `PUT/DELETE /v1/alerts/reminders/{alertToken}`. <https://developer.amazon.com/en-US/docs/alexa/smapi/tutorial-update-reminder-from-outside-of-session.html> |
| Proactive Events API sends arbitrary unprompted speech | No | Only predefined `AMAZON.*` schemas merged into fixed templates (e.g. `AMAZON.MessageAlert.Activated`); notification channel, not live TTS. <https://developer.amazon.com/en-US/docs/alexa/smapi/proactive-events-api.html>, <https://developer.amazon.com/en-US/docs/alexa/smapi/schemas-for-proactive-events.html> |
| Skill Messaging Text-to-Speech on Echo | No | Delivers a JSON event to the skill endpoint only. |
| Timers API | Limited | Max 25 timers, max 2 h, in-session create only. Not suitable for arbitrary reminders. |
| Session stays open for follow-up | Limited | `shouldEndSession: false` + `reprompt` keeps mic open for a short follow-up (a few seconds; ~8 s no-response timeout); `AMAZON.StopIntent` must end session. <https://developer.amazon.com/en-US/docs/alexa/custom-skills/manage-skill-session-and-session-attributes.html> |
| Alexa Routine custom action can launch our skill at a fixed schedule | Yes | The user creates a Routine in the Alexa app (schedule trigger + Custom action phrase "ask offidia notes ..."); Alexa speaks arbitrary skill output and mic opens. <https://www.amazon.com/gp/help/customer/display.html?nodeId=GLXY7RFX3L5GH2VR> |
| HTTPS endpoint security | Required | HTTPS 443 trusted cert with SAN; validate `SignatureCertChainUrl` (`https://s3.amazonaws.com/echo.api/...`, SAN `echo.api.amazon.com`, validity dates) and `Signature-256` RSA-SHA256 over raw body; timestamp tolerance ≤150 s; match `applicationId`; respond 400 on failure. <https://developer.amazon.com/en-US/docs/alexa/custom-skills/host-a-custom-skill-as-a-web-service.html> |
| Response time budget | ~8 s | ASK timeout (~8 s, not configurable). Design hard budget ≤5 s for AI + external calls; fast fallback when exceeded. |
| Manifest strings | Verified | `manifest.permissions: [{"name":"alexa::alerts:reminders:skill:readwrite"}]`; `manifest.events.subscriptions[].eventName` in {`REMINDER_STARTED`,`REMINDER_CREATED`,`REMINDER_UPDATED`,`REMINDER_DELETED`,`REMINDER_STATUS_CHANGED`, `SKILL_ENABLED`, ...}. <https://developer.amazon.com/en-US/docs/alexa/smapi/skill-manifest.html> |

### What the pasted ChatGPT text got right / wrong

- Correct: Custom Skill + HTTPS backend + Alexa Reminders API + backend scheduler.
- Wrong / misleading: Proactive Events API does **not** send arbitrary spoken sentences; backend cannot force an Echo to start speaking outside an Alexa Reminder/Timer/Routine session; a reminder firing does not automatically start our skill microphone for yes/no. Confirmation must be either one voice sentence after the reminder ("Alexa, ask Offidia notes yes ...") or opening the skill ("Alexa, open Offidia notes" → skill asks the pending question with mic open).

---

## 3. Offidia Facts Driving the Design

| Area | Verified fact |
|---|---|
| Server | Single Elysia app `server/src/index.ts`. Auth middleware `.onRequest` at `server/src/index.ts:975-1024`; `/api/health` exempt `:978`; Firebase Bearer gate `:1000-1012`; non-GET origin gate `:1013-1023`. Elysia supports `.onParse((request, contentType) => ...)` (`server/node_modules/elysia/dist/index.d.ts:203`) to capture raw body for signature checking. |
| Dependencies | `server/package.json:11-15` has only `elysia`, `mongodb`, `mongoose`. `Dockerfile:24` runs `bun install --production --frozen-lockfile` — **must not add npm deps**; use `node:crypto` + `fetch` (existing pattern: FCM manual RS256 JWT `server/src/index.ts:246-273`, `X509Certificate`/`cryptoVerify` already imported `:6`). |
| Ownership | `Document`, `Page`, `Pref` have **no `owner` field** (`server/src/index.ts:70-118`); documents addressed by `docId`; allowlisted emails `ALLOWED_EMAILS` (`:17`). Alexa mapping must live in a new link collection bound to `owner` + explicit `docId`. |
| Page writes | `PUT /api/docs/:id/pages/:pageId` uses `basePageRev` CAS (4 retries, conflict snapshot), bumps `pageRev` and doc `rev`, calls `emitDocRev` (`server/src/index.ts:1145-1191`). SSE fan-out is process-local (`:674-683`); Render must stay single instance (`render.yaml:10`). |
| Backend gaps | No page/block authoring helpers, no server-side AI tool executor, no owner scoping, no Alexa routes. |
| Page/block shapes | `newPage`/`newBlock`/`normalizeBlock` `src/js/block-registry.js:32-73`; `uid(prefix)` `src/js/core-base.js:39`; `todo` block uses `{id, type:'todo', html, remind}` (`:64-66`, starter example `:210`); page `{id, title, icon, parent, created, blocks, updated?}` (`:45-47`). |
| Client AI | `/api/ai/cc/chat/completions` proxy `server/src/index.ts:1532-1541`; server key `resolveCcKey(owner)` `:218` (`OFFIDIA_CC_KEY` env; `CC_BASE` `:221`); default model `deepseek/deepseek-v4.1-flash` (`src/js/ai-providers.js:12`); client tools `src/js/ai-agent.js:201` are DOM/in-memory coupled and cannot run server-side. |
| Reminders | `cleanRemind` `src/js/todo-remind.js:34-60`; `parseRemindText` `src/js/mention-date.js:111-169`; `collectReminders` `:446-476` (keys `page:<pageId>\|<iso>\|<rm>`, `<blockId>\|<iso>\|<rm>\|todo`, chip `<blockId>\|<iso>\|<rm>`); checked todo skipped `:454`; `doneRemindItem` `:375-388` (todo → `checked = true` `:385`; non-trigger → `ackReminders` `:386`; trigger → snooze -1 `:387`); `snoozeReminders` `:357-369`. Server extractor skips trigger reminders, archived/template pages, checked todos (`server/src/index.ts:309-444`); 60s FCM tick `:448-504`. |
| Ack/Snooze sync | Stored in localStorage keys `offidia:remind-seen:<docId>` / `offidia:remind-snooze:<docId>`, synced through `PUT /api/prefs/<docId>` (`src/js/prefs-sync.js:34`, server `server/src/index.ts:1307-1334`). Android background poller fetches `/api/prefs/:docId` every 60 s and stops alerts via `jsAcked` (`android/.../UsagePollService.java:477-504`) reading `seen[k]==='a'` or `snooze[k] === -1 \|\| snooze[k] > now`, matching both key and base key (strips `\|due\|todo`). Client prefs are only seeded at boot (`prefsSeed` `src/js/prefs-sync.js:54-75`), no SSE for prefs. |
| Live SSE sync | `bumpDocRev` → `emitDocRev` `event: rev` (`server/src/index.ts:669-683`); client `mongoSseStart` (`src/js/sync-mongo.js:334-368`) triggers `mongoPoll` → full doc reload when idle (`mongoPollOnce` skips when dirty `:317`); dirty client save only deletes pages present in its baseline `MONGO.pageHash` (`:225-230`), so a server-added new page is never deleted by an open client. Page-level CAS changes made server-side propagate to all idle open clients within seconds. |
| Hosting | Live `https://offidia.onrender.com` (Render Docker, single instance, `render.yaml:10-16`). Render **free** spins down after 15 min without inbound traffic (~1 min cold start; 750 h/mo). Local user service `offidia-server` is active on `127.0.0.1:8788` but uses default local Mongo (env has no `MONGODB_URI`), i.e. **different data** from Render Atlas unless pointed there. |

---

## 4. Architecture

```
User speech
   |
   v
Amazon Echo / Alexa app
   |  (Custom Skill HTTPS POST, signed)
   v
POST https://offidia.onrender.com/api/alexa   [server/src/index.ts wiring -> server/src/alexa.ts]
   |
   +- 1. verifyAlexaRequest(): SignatureCertChainUrl + Signature-256 + timestamp<=150s + applicationId
   +- 2. dispatch request.type:
   |      LaunchRequest / IntentRequest / SessionEndedRequest / Connections.Response
   |      Reminders.* events / Messaging.MessageReceived
   +- 3. resolve alexaUserId -> AlexaAccount {owner, docId} (linked via 6-digit pairing code)
   +- 4. AI planner (server/src/alexa-brain.ts): CC_BASE chat/completions with resolveCcKey(owner)
   |      + server-side Offidia tools (list/search/read notes, create note, append blocks,
   |        create todo reminder) -> CAS page write -> bumpDocRev -> emitDocRev (SSE live sync)
   +- 5. Alexa Reminders API (in-session apiAccessToken + consent flow)
   |      creates Echo reminder with custom spoken text; stores alertToken <-> Offidia key link
   +- 6. Outbound updates (reschedule/delete from Offidia edits) via Skill Messaging -> Messaging.MessageReceived
          -> fresh apiAccessToken -> PUT/DELETE /v1/alerts/reminders/{alertToken}

At reminder time:
Echo speaks "Here's your reminder from Offidia notes: <custom text>. ..."
   +- Reminders.ReminderStarted event -> store AlexaPendingConfirm (TTL 30 min)
   +- User says "Alexa, ask Offidia notes yes" -> ConfirmReminderIntent/AMAZON.YesIntent
   |    -> todo block checked=true (CAS + SSE) + prefs seen='a' (Android jsAcked) + Alexa reminder cleanup
   +- Reminders.ReminderStatusChanged (DEFERRED/COMPLETED) -> mirror snooze/done into Offidia (idempotent, timestamp ordered)
```

---

## 5. Functional Requirements

### Linking & accounts

- **FR-1 Pairing code:** Authenticated user (existing Firebase Bearer) calls `POST /api/alexa/pair-code` with optional `{docId}` → server generates a single-use 6-digit code valid 10 minutes, bound to `owner` (lowercased email from `pushOwner`) + validated `docId` (default: `PrefModel('global').data['offidia:default-doc']` if document exists, else most recent `DocumentModel`). Code stored hashed (sha256).
- **FR-2 Voice linking:** Unlinked user opens skill → Alexa explains how to get a code in Offidia Settings. `LinkAccountIntent` ("link account {code}") → verify code hash/expiry/unused → upsert `AlexaAccount` keyed by `context.System.user.userId` → consume code → speak success (`shouldEndSession: true`). Re-link/unlink supported via skill intent (`UnlinkIntent` / "unlink my account") and `DELETE /api/alexa/link` (Firebase-authed).
- **FR-3 Status endpoint:** `GET /api/alexa/link` (Firebase-authed) returns `{linked: boolean, docId?, linkedAt?, pendingConfirm?: boolean}` for the Settings card.

### Inbound voice (Alexa → Offidia)

- **FR-4 Free-form AI requests:** `AskOffidiaIntent` (slot `query` type `AMAZON.SearchQuery`) + `CaptureNoteIntent` (`text`) + `AddReminderIntent` (`task`, `when` or single `query`) feed `alexa-brain.ts`. System prompt includes current date/time/UTC offset/timezone (mirroring client `ai-chat.js:90-100`), user owner, linked docId, and strict tool instructions. OpenAI-compatible `tools` calls against existing `CC_BASE` with `resolveCcKey(owner)`; max 3 tool rounds; total upstream deadline 4.5 s; `stream:false`; on timeout/failure speak a deterministic honest reply ("I couldn't reach the AI right now, please try again").
- **FR-5 Server-side Offidia tools (new, in `server/src/alexa-tools.ts`):**
  - `list_notes()` / `search_notes({query})` — live pages in linked `docId` (title + short plain-text snippet, cap 10).
  - `read_note({page_id})` — plain text of blocks (strip HTML, cap 4000 chars).
  - `add_note({title?, text, parent_id?})` — create a new page with a paragraph block (`{id: uid('p'), title, icon:'', parent:null, created, updated, blocks:[{id: uid('b'), type:'p', html: escapeHtml(text)}]}`) written through a CAS/insert helper mirroring `PUT /api/docs/:id/pages/:pageId` (`pos: Date.now()`), `bumpDocRev` + `emitDocRev`.
  - `append_to_note({page_id, text})` — append `{type:'p', html}` block via page CAS read-merge-write loop (re-reads current `Page.data` on conflict, max 4 attempts, never clobbers concurrent edits), `pageRev++`, `bumpDocRev`, `emitDocRev`.
  - `add_reminder({text, date_local, rm?, repeat?, target_page_id?})` — creates `{id: uid('b'), type:'todo', html: escapeHtml(text), remind:{date:'YYYY-MM-DDTHH:MM', rm:'0', txt: text, ...(repeat?{repeat}:{})}}` appended to the stable `Alexa Inbox` page for that doc (found by title or created once, stored as `AlexaAccount.inboxPageId`) OR to `target_page_id` when the user mentions a note; written with CAS + SSE. Returns `{pageId, blockId, remindKey}`.
  - Every tool validates inputs, rejects trash/template pages, caps text lengths (title ≤300, html ≤4000, txt ≤200), and returns compact JSON.
- **FR-6 Voice reminder creation on Alexa:** When `add_reminder` succeeds and skill request has `context.System.apiAccessToken`:
  1. Request reminders permission if needed: if `context.System.user.permissions` lacks reminders / API returns 403 consent error → respond with voice permissions directive `Connections.SendRequest` (exact reminder voice-consent permission name to be taken from official `voice-permissions-for-reminders.html` at implementation time) or `AskForPermissionsConsent` card (`alexa::alerts:reminders:skill:readwrite`); keep pending draft server-side keyed by `alexaUserId` so `Connections.Response` completes creation using the already-saved Offidia reminder.
  2. `POST {apiEndpoint}/v1/alerts/reminders` with `trigger: {type:'SCHEDULED_ABSOLUTE', scheduledTime: ISO Z, timeZoneId: 'Asia/Kolkata' default}`, `alertInfo: {title: text, spokenInfo: {content:[{locale, text: spokenText}]}}`, `pushNotification:{status:'ENABLED'}`, recurrence if requested. `spokenText` = short custom text ending with a confirm hint, e.g. "Time to take your medicine. Say: Alexa, ask Offidia notes yes."
  3. Save `AlexaReminderLink {_id: alertToken, owner, alexaUserId, docId, pageId, blockId, remindKey, baseKey, text, scheduledTime, status:'ON', lastEventTs}`.
  4. If Alexa reminder create fails, still keep the Offidia reminder (which already rings on Offidia Android/FCM) and speak an honest fallback sentence.
- **FR-7 Multi-turn session behavior:** `LaunchRequest` ("Alexa, open Offidia notes") — if linked and `AlexaPendingConfirm` exists for this user (or any due unacked reminder today) → ask "<text>. Did you complete it?" with `shouldEndSession:false` + `reprompt`; `AMAZON.YesIntent` → mark Done; `AMAZON.NoIntent` → offer snooze (default 10 min or end); else welcome + quick status (count of due/upcoming).
- **FR-8 One-shot confirmation:** `ConfirmReminderIntent` (utterances "yes", "I took it", "done", "mark it done", "I took my medicine"; free-text via `AskOffidiaIntent` starting with yes/done/taken) → resolve pending confirm for this user, else latest due unacked reminder; mark Done (FR-9); if more pending confirmations remain, list remaining and keep session open, otherwise speak confirmation and end session (`AMAZON.StopIntent` always ends).
- **FR-9 Done semantics (exact Offidia contract):** On Done for a linked reminder:
  1. CAS-update `Page.data`: if block `type === 'todo'` → `checked = true`; if non-todo block/page remind → remove `remind` field (one-off) — `pageRev++`, `bumpDocRev`, `emitDocRev` so every open web/Android client updates live via SSE.
  2. Merge `PrefModel` scope `<docId>` data: `offidia:remind-seen:<docId>` `{[key]:'a', [baseKey]:'a'}` and delete same keys from `offidia:remind-snooze:<docId>` (mirrors `ackReminders`/`clearRemindSnoozeAlert` and `UsagePollService.java:488-504` `jsAcked`).
  3. Clear `AlexaPendingConfirm`; mark `AlexaReminderLink.status = 'COMPLETED'`.
  4. For one-off reminders, optionally DELETE Alexa reminder out-of-session via Skill Messaging (`kind:'delete'`) if client credentials are configured; ignore failures.
- **FR-10 Snooze semantics:** `SnoozeReminderIntent` ("snooze 10 minutes", "remind me again in {n} minutes", or "snooze" default 10) →
  1. `PrefModel` merge `offidia:remind-snooze:<docId>` `{[baseKey]: Date.now() + ms}`; remove seen/spoken keys for key+base (mirrors `snoozeReminders` `mention-date.js:357-369`).
  2. If linked Alexa Reminder: Skill Messaging `UPDATE` with new `scheduledTime = now + ms` (or `PUT` directly when inside an active skill request with `apiAccessToken`).
  3. Speak new time. `DEFERRED` event from Alexa status change also writes the same Offidia snooze (timestamp-guarded idempotent).
- **FR-11 Lifecycle events:** Subscribe to `REMINDER_STARTED`, `REMINDER_UPDATED`, `REMINDER_STATUS_CHANGED`, `REMINDER_DELETED`. Event handler returns HTTP 200 `{ok:true}` immediately (after verification and fast Mongo write, no LLM).
  - `Reminders.ReminderStarted`: upsert `AlexaPendingConfirm` (`expiresAt = now + 30 min`, TTL index), update link `lastEventTs` if newer.
  - `Reminders.ReminderStatusChanged` / `ReminderUpdated`: if `body.status === 'COMPLETED'` and event timestamp > stored `lastEventTs` → apply Done (FR-9); if `'DEFERRED'` → apply snooze mirror; ignore stale timestamps (Amazon may deliver out of order). `ReminderDeleted` → mark link deleted (do not mark Offidia done).
- **FR-12 List / Sync / Routine flows:** `ListRemindersIntent` ("what reminders do I have", "what's due") speaks up to 5 upcoming/due reminders from Offidia's server-side extractor. `SyncRemindersIntent` ("sync my reminders") — inside an active session creates Alexa Reminders (`POST`, allowed in-session with consent) for upcoming Offidia reminders (next 7 days, cap 10) that have no live `AlexaReminderLink`; used under an optional user-created Alexa Routine (fixed daily time → Custom action "ask offidia notes to sync my reminders and read due reminders") so Offidia-originated reminders also reach Echo without violating `NOT_IN_SESSION`.
- **FR-13 Help/stop/fallback:** Built-in `AMAZON.HelpIntent`, `AMAZON.StopIntent`/`AMAZON.CancelIntent` end session; `AMAZON.FallbackIntent` speaks concise guidance.
- **FR-14 Settings card (only UI addition, no other UI edits):** Inside existing Settings panel (`src/js/settings-panel.js`) add one compact "Alexa" card: status (linked/not linked, notebook name), button to generate 6-digit code (calls `POST /api/alexa/pair-code`, shows code and expiry countdown text), Unlink button (`DELETE /api/alexa/link`), and one-line instruction to say "Alexa, ask Offidia notes to link account <code>". Uses existing modal/button classes, `tt('...')` strings + `node tools/i18n.mjs --sync`, mobile bottom-sheet compatibility. Nothing else in the UI changes.

---

## 6. Data Models (new collections only)

| Model | `_id` & fields | Notes |
|---|---|---|
| `AlexaPairCode` | `_id = sha256(code)`; `owner`, `docId`, `createdAt`, `expiresAt`, `usedAt` | TTL index on `expiresAt` (600 s); single-use. |
| `AlexaAccount` | `_id = alexaUserId`; `owner`, `docId`, `inboxPageId?`, `apiEndpoint` (default `https://api.amazonalexa.com`), `linkedAt`, `updatedAt` | One Alexa user maps to one Offidia owner + notebook. |
| `AlexaReminderLink` | `_id = alertToken`; `owner`, `alexaUserId`, `docId`, `pageId`, `blockId`, `remindKey`, `baseKey`, `text`, `scheduledTime`, `status` (`ON`/`COMPLETED`/`DEFERRED`/`DELETED`), `lastEventTs`, `createdAt`, `updatedAt` | Index `{owner, updatedAt}`, `{docId, pageId, blockId}`. |
| `AlexaPendingConfirm` | `_id = alexaUserId`; `owner`, `docId`, `alertToken`, `pageId`, `blockId`, `remindKey`, `baseKey`, `text`, `dueAt`, `expiresAt` | TTL index on `expiresAt` (30 min). |

No changes to existing `Document`/`Page`/`Pref` schemas.

---

## 7. Security, Reliability, Performance

- **Webhook authentication:** exact `/api/alexa` POST exempted from Firebase gate; every request must pass `verifyAlexaRequest` (raw body RSA-SHA256 `Signature-256`, `SignatureCertChainUrl` scheme `https` host `s3.amazonaws.com` path prefix `/echo.api/`, leaf cert SAN contains `echo.api.amazon.com`, validity window, cert cached in memory with expiry cap; timestamp within 150 s; `applicationId === ALEXA_SKILL_ID`). Unsigned/mismatched → 400/401 without side effects. All other `/api/alexa/*` routes (pair-code/status/unlink) remain behind existing Firebase Bearer + origin gate.
- **IDOR/no cross-user leak:** Alexa data access is strictly scoped through `AlexaAccount` lookup by signed `userId`; server tools only touch linked `docId`; never trust slot values as ids.
- **No secrets in logs:** provider key resolved server-side via `resolveCcKey`; Alexa client secret, LWA token, `consentToken` never logged.
- **No new npm dependencies** (keep `Dockerfile:24` `--frozen-lockfile` green).
- **Latency:** skill response ≤5 s hard budget (AI ≤4.5 s, Reminders API ≤3.5 s, Mongo fast); event/directive acks skip LLM entirely.
- **Single instance constraint** (`render.yaml:10`): reminder link state lives in Mongo; SSE unchanged.
- **Render free sleep:** document clearly; remedies: external 10-min ping to `/api/health` (single free service fits 750 h/month per Render docs) or Render Starter plan; or point skill at an always-on tunnel/server sharing the same `MONGODB_URI`. User decision, not silently changed.
- **Zero regression:** existing FCM 60s tick (`server/src/index.ts:448-504`), client reminders, and AI tools remain untouched except additive wiring.

---

## 8. Non-Goals / Rejected Alternatives

| Rejected | Why |
|---|---|
| Arbitrary unprompted Echo TTS via Proactive Events | Not supported by Amazon (fixed schemas, non-spoken templates). |
| Auto-opening skill mic at reminder fire time | Not supported (no skill session handoff). Closest real alternatives: baked-in confirm sentence, pending-confirm skill launch, fixed-time Alexa Routines. |
| Full OAuth2 Authorization Code account linking server | Unnecessary complexity vs 6-digit pairing code bound to existing Firebase-authenticated Offidia account; avoids Google OAuth webview restrictions and refresh-token storage. |
| Reusing browser `AI_TOOLS` directly on server | DOM/in-memory coupled (`commit`, `toast`, `enterEdit`, `S.doc`); a dedicated server tool module on Mongo CAS is safer and cannot break the editor. |
| New dependencies (ASK SDK, axios, googleapis) | `--frozen-lockfile` Docker build and minimal footprint; server already implements crypto manually. |
| Proactive Events / Skill Messaging announcements | Not spoken; skipped in v1 (Skill Messaging retained only as official Reminders update/delete channel). |
| Editing other UI / existing reminder features / AI chat | Explicit user constraint: no extra code, features, or UI. Only one small Settings card for pairing. |

---

## 9. Ambition Pass (Must / Should / Could / Won't)

| Idea | Decision | Reason |
|---|---|---|
| Voice → server AI → create note/append note/reminder | Must | Core user ask. |
| Alexa Reminder with custom spoken text at due time | Must | Core proactive voice requirement. |
| Voice confirm (`yes`/`I took it`) marks Offidia done + live sync | Must | Core two-way loop. |
| Snooze from voice and mirror `DEFERRED` events | Must | Reuses existing snooze contract. |
| Reminder lifecycle events (`ReminderStarted` → pending confirm, `COMPLETED` → done) | Must | Makes confirmation context-aware. |
| Pairing code + Settings card + unlink | Must | Secure linking without OAuth server. |
| `SyncRemindersIntent` + documented Routine recipe for Offidia-originated reminders | Should | Solves in-session-only Alexa reminder creation honestly. |
| Out-of-session Alexa reminder update/delete via Skill Messaging | Should | Keeps Alexa and Offidia reminders consistent. |
| `ListRemindersIntent` / due summary | Should | Small, useful voice read. |
| Proactive Events notification (yellow ring) for non-Alexa reminders | Could | Fixed template text only; optional later, extra permission/cert review. |
| Multi-language Alexa voice models (Hindi etc.) | Won't (v1) | User wants English output; Bengali not supported for Alexa custom skills; add later if asked. |
| Arbitrary unprompted TTS / continuous open-mic conversation | Won't | Platform-hard limitation. |
| Editing existing UI/pages/AI features | Won't | User prohibited extra changes. |

---

## 10. Acceptance Criteria

1. Signed `IntentRequest` to `POST /api/alexa` creates a note in linked notebook, valid per `normalizeDoc`, visible live in open web client via SSE.
2. Voice "add note buy milk" produces a page/block containing "buy milk"; voice "remind me to take medicine tomorrow at 8 PM" produces a `todo` block with valid `remind` (`date`, `rm`, `txt`) and creates an Alexa Reminder (mocked in tests; real on device) with `alertToken` stored in `AlexaReminderLink`.
3. `Reminders.ReminderStarted` event returns HTTP 200 quickly and stores `AlexaPendingConfirm`.
4. "Alexa, ask Offidia notes yes" (or Launch → Yes) sets `block.checked = true` (CAS, `rev++`, SSE emitted) and writes prefs `offidia:remind-seen:<docId>` (`'a'`) in `PrefModel` matching `UsagePollService.jsAcked`; snooze writes future `offidia:remind-snooze:<docId>` and updates Alexa reminder schedule.
5. Invalid signature, tampered body, >150 s timestamp, wrong `applicationId`, or cert URL not `https://s3.amazonaws.com/echo.api/...` → rejected (400/401) with no DB mutation; `/api/alexa/pair-code`, `/api/alexa/link` still require Firebase auth in firebase mode (existing `tests/server-auth.test.js` behavior preserved).
6. Existing server tests (`server-auth`, `push-routes`), reminder tests (`todo-remind`, `date-chip-sync-dark`, `remind-force-action`), and build checks (`node tools/build.mjs --check` / `OFFIDIA_FAST=1 node tools/build.mjs --keep-doc`) pass.
7. Settings Alexa card renders correctly at 375/768/1440/1920 light/dark (frontend-visual-qa gate).

---

## 11. Resolved Decisions (user, 2026-12-30)

1. **Confirmation UX — Option A accepted:** Alexa Reminder speech carries the question + one-sentence confirm hint; user confirms with "Alexa, ask Offidia notes yes" or opens the skill ("Alexa, open Offidia notes") to hear the pending question with mic open; optional fixed-time Alexa Routine for hands-free Q&A documented in `alexa/README.md`.
2. **Hosting — external keep-alive ping (free):** an external monitor/cron pings `GET https://offidia.onrender.com/api/health` every 10 minutes (single free service fits Render's 750 h/month allowance; keep single instance per `render.yaml:10`). Documented as a manual setup step in `alexa/README.md`; service stays on Render `plan: free`.
3. **Voice data target — "Alexa Inbox" page:** link pairs to the Settings-current/default notebook (explicit `docId`, falling back to `offidia:default-doc`); `add_note` creates a standalone page; `add_reminder` appends the todo block with `remind` to one `Alexa Inbox` page unless the user names a target note.
4. **Invocation name & locales:** `offidia notes`, English locales `en-IN` and `en-US` (`alexa/interaction-model.en-IN.json`, `alexa/interaction-model.en-US.json`).

---

## 12. Deep Research: Can Alexa Become a Full Proactive Agent? (2026-12-30)

Question raised by the user: can Alexa itself be modified or extended so a backend can make an Echo speak arbitrary live text unprompted and hold a real conversation ("Have you taken your medicine?" -> user says yes/no), and can Offidia-originated reminders be silently pushed into Alexa Reminders?

### Direct answers

- **Modify Alexa's own code or talk to Echo locally:** not possible. Alexa cloud and Echo firmware are closed; there is no local speech ingress API and no public key/API grants arbitrary Echo TTS. Echo rooting exists only for old models (see below) and violates Amazon ToS / reverse-engineering clauses.
- **Arbitrary unprompted live speech from a third-party backend:** no official public API as of 2026-12-30. Every documented channel is one of: (1) Alexa Reminders (speaks custom text at a chosen time, but must be created in-session with per-reminder consent), (2) Alexa Timers `ANNOUNCE` / `LAUNCH_TASK` (in-session only, max 2 h, max 25), (3) customer-configured Routines, (4) fixed-schema notifications (Proactive Events / Alexa app push / smart-home fixed-state announcements), or (5) Alexa+ add-ons / MCP (request-driven only, Preview/select partners).
- **Name-free yes/no mic at reminder fire time:** no API opens a skill microphone from a Reminders/Timer/Notification. Closest official mechanisms: reminder speech includes a confirm hint + user says one phrase ("Alexa, ask Offidia notes yes"), opening the skill where Offidia asks the pending question with mic open (`shouldEndSession:false` + `reprompt`), or a fixed-time Alexa Routine whose Custom action launches Offidia's skill so Alexa speaks live server text and the mic opens for yes/no.
- **"In-session only / NOT_IN_SESSION" in plain words:** Amazon allows a skill to create an Alexa Reminder only while a voice conversation (session) with that skill is active, because the customer must explicitly consent to that reminder at that moment. Outside a session - even with a valid LWA token - `POST /v1/alerts/reminders` returns `NOT_IN_SESSION` ("Reminders can only be created in session"). Existing Alexa reminders **can** be updated/deleted out-of-session through the official Skill Messaging -> `Messaging.MessageReceived` -> fresh `apiAccessToken` flow. Offidia-originated reminders reach Echo via in-session "sync my reminders" (optionally triggered by a fixed-time Alexa Routine Custom action).
- **Proactive Events:** fixed `AMAZON.*` schemas (WeatherAlert, SportsEvent, MessageAlert, OrderStatus, Occasion, TrashCollectionAlert, MediaContent, SocialGameInvite) merged into Alexa Notifications templates; never live/arbitrary speech and requires the customer to open notifications. Not used in v1.
- **Reminders guidelines caveat:** Amazon Reminders usage guidelines ask skills not to put sensitive/medical details in reminder labels and require consent guidance; a personal development skill is not subject to store certification, but keep reminder labels neutral when possible and store full medical detail in Offidia.

### Routes evaluated (ranked by practicality)

| Route | Live arbitrary speech at chosen time | Opens mic for yes/no | Status / constraints | Risks |
|---|---|---|---|---|
| **1. Official Alexa Reminders API + confirm phrase / open-skill Q&A (this plan)** | Speaks developer-supplied reminder text at scheduled time | No (one phrase confirms, or skill launch asks question with mic open) | Live official API, in-session creation + consent, out-of-session edit/delete via Skill Messaging; events `ReminderStarted` / `ReminderStatusChanged` | Consent flow; medical text guideline; Render keep-alive |
| **2. Alexa Routine (fixed schedule) with Custom action** "ask offidia notes to read due reminders" | Yes - skill responds with live AI/server speech at scheduled times | Yes - routine launches skill session with mic open | Official consumer feature; user creates routine once in Alexa app (fixed times); works with dev skill; no approval | Fixed schedule only; user must set it up |
| **3. Routines Custom Triggers (developer preview)** | Indirect - backend dispatches trigger -> customer routine runs -> Custom action launches skill | Yes (via routine's Custom action) | Developer preview; en-US/en-CA only; published + certified skill + Amazon approval (`alexa-custom-triggers-support@amazon.com`); immediate only, no future scheduling; scope `alexa::routines:triggerinstances:write` | Gated; not available to unpublished personal skill today |
| **4. Timers API `ANNOUNCE` / `LAUNCH_TASK`** | Custom static text up to 2 h ahead | Yes/No confirm for launching a skill task | In-session create only; max 2 h; max 25 timers; no SSML; Alexa prepends "from <skill>" | Not for daily long-range reminders |
| **5. Alexa Smart Home / Alexa+ add-ons** | No (fixed device-state announcements only; Alexa+ add-ons are request-driven, Preview/select partners) | No | `Alexa.ProactiveNotificationSource` limited to Cooking/ModeController/RangeController; MCP Toolkit only during customer conversations | Partner gating; no arbitrary TTS |
| **6. Unofficial Alexa cloud APIs (`alexapy`, `alexa-remote2`, Home Assistant `alexa_devices` Speak/Announce)** | Yes - TTS/announcement to Echo via Amazon account login | No - announcement does not open custom skill mic | Active in 2026 (alexapy 1.42.0, alexa-remote2 9.0.0, HA `alexa_devices`); unofficial private endpoints; MFA/rate limits frequent breakage | ToS/account action risk; not sanctioned; needs Amazon password/MFA |
| **7. Root/mod old Echo hardware (Firebreak, EchoMuse, echo-dot-assist)** | Yes - local always-on custom voice assistant on Echo hardware | Yes - full local mic pipeline | Only old models (Echo Dot 2, Echo 2, Dot 3 early hw, Spot 1, Show 5 1st gen, etc.); newer Vega OS Echoes locked; EchoMuse = ESPHome/HA voice satellite | High risk: brick, no warranty, ToS violation; replaces Alexa entirely |
| **8. AVS / Alexa Built-in** | - | - | AVS Device SDK archived Jan 2024; developer tools no longer generally available | Closed; not viable |
| **9. Custom non-Alexa always-on assistant (Home Assistant Voice PE $69 / ESPHome + Wyoming + openWakeWord + Whisper + Piper, or extend Offidia Android app foreground wake-word service)** | Yes - fully live TTS | Yes - full duplex conversation | Mature open stack; controllable; integrates to Offidia HTTP backend | New hardware or Android wake-word engineering; battery/permissions |

### What can be done if the user wants "maximum possible" with Alexa

- Keep the planned official integration (Option A) - it is the only sanctioned way to create reminders by voice and get custom spoken reminders + two-way done/snooze from Alexa.
- Add the documented **fixed-time Alexa Routine recipe** (`alexa/README.md`): schedule -> Custom action "ask offidia notes to sync my reminders and read due reminders" -> live server speech + mic open for yes/no at those times. For arbitrary times, the reminder's confirm sentence plus one-phrase confirmation or opening the skill is the platform ceiling.
- If truly unprompted live speech + instant yes/no at any scheduled time is required, the honest engineering choice is either (a) unofficial Alexa cloud API (ToS risk, fragile), (b) rooted old Echo hardware running EchoMuse/Home Assistant Assist (risk/hardware-limited), or (c) a dedicated open voice assistant (Home Assistant Voice PE / ESP32 satellite / Offidia Android wake-word service) - not a modification of Alexa.

### Key official URLs

- Reminders overview/API/guidelines/out-of-session tutorial: `developer.amazon.com/en-US/docs/alexa/smapi/alexa-reminders-*.html`, `tutorial-update-reminder-from-outside-of-session.html`
- Proactive Events: `developer.amazon.com/en-US/docs/alexa/smapi/proactive-events-api.html`, `schemas-for-proactive-events.html`
- Asynchronous/Events: `developer.amazon.com/en-US/docs/alexa/smapi/add-events-to-your-skill-with-smapi.html`
- Routines custom triggers/tasks: `developer.amazon.com/en-US/docs/alexa/routines/get-started-custom-triggers-for-routines.html`, `integrate-custom-task-with-alexa-routines.html`
- Timers: `developer.amazon.com/en-US/docs/alexa/smapi/alexa-timers-api-reference.html`
- Alexa+ add-ons: `developer.amazon.com/docs/alexaplus/add-ons/mcp-toolkit-overview`
- HA `alexa_devices`: `www.home-assistant.io/integrations/alexa_devices/`
- Unofficial clients: `gitlab.com/keatontaylor/alexapy`, `github.com/Apollon77/alexa-remote`, `github.com/alandtse/alexa_media_player`
- Echo rooting: `github.com/bboe/firebreak`, `github.com/wilbowes/EchoMuse`, `github.com/Gamer92000/echo-dot-assist`
