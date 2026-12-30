# Offidia Notes — Amazon Alexa Custom Skill

Two-way voice bridge between Amazon Echo/Alexa and an Offidia notebook through the existing Offidia server (`POST /api/alexa`, implemented in `server/src/alexa.ts` + `alexa-*.ts`).

## What works

- **Voice → Offidia:** `Alexa, ask Offidia notes to add a note buy milk`, `...to remind me to take my medicine at 8 PM`, `...to search <query>` (server AI via CommandCode/DeepSeek with Offidia tools).
- **Voice reminder:** the reminder is stored as a to-do block in the **Alexa Inbox** page (or a named note) inside the linked notebook, and an **Alexa Reminder** is created with custom spoken text (`<text>. When done, say: Alexa, ask Offidia notes yes.`).
- **Reminder fires:** Echo speaks the reminder; backend receives `Reminders.ReminderStarted` and records a pending confirmation.
- **Confirm / snooze:** `Alexa, ask Offidia notes yes` (or `Alexa, open Offidia notes` → skill asks `"<text>. Have you completed it?"` with `shouldEndSession:false` + reprompt; or `"Alexa, ask Offidia notes done"` / `"I took it"`). Done ticks the to-do (`checked:true`), writes synced prefs `offidia:remind-seen:<docId>` (`'a'`) matching Android `UsagePollService.jsAcked`, and clears snooze. Snooze writes `offidia:remind-snooze:<docId>` and reschedules the Alexa reminder.
- **Sync:** `Alexa, ask Offidia notes to sync my reminders` creates Alexa reminders (in-session, up to 10) for upcoming Offidia reminders (next 7 days).
- **Unlink:** `Alexa, ask Offidia notes to unlink my account` (asks for confirmation) or Offidia Settings → Alexa → Unlink.

## Verified platform limits (do not expect more from Alexa)

- **No public API** makes an Echo speak **arbitrary live unprompted text** outside Alexa Reminders/Timers and customer-configured Routines; Echo firmware/Alexa cloud cannot be modified to connect to a custom server. AVS hobby tools are closed.
- **Alexa Reminders must be created in-session** (`POST /v1/alerts/reminders` outside a session returns `NOT_IN_SESSION`). Existing reminders can be updated/deleted out-of-session via Skill Messaging (`Messaging.MessageReceived` → fresh `apiAccessToken`) — used for cleanup/reschedule when `ALEXA_CLIENT_ID`/`ALEXA_CLIENT_SECRET` are set.
- **Reminder firing does not open a skill mic.** Confirmation is one phrase (`Alexa, ask Offidia notes yes`) or opening the skill. See **Fixed-time hands-free Q&A** below for auto-spoken + open-mic at fixed times.
- **Proactive Events** deliver only fixed-template notifications, never live speech.
- Amazon Reminders guidelines discourage sensitive/medical detail in reminder labels for published skills. This is a private development skill for personal use; keep labels neutral if you later publish it.

## Setup (manual console + server env)

### 1. Server env

Set on Render (`render.yaml` lists them as `sync:false`) or in the server environment:

| Variable | Required | Purpose |
|---|---|---|
| `ALEXA_SKILL_ID` | Yes | Skill ID from Alexa Developer Console (`amzn1.ask.skill....`); unset disables `POST /api/alexa` with 503 |
| `ALEXA_CLIENT_ID` | Optional | Tools → Permissions → Alexa Skill Messaging Client ID (out-of-session reminder update/delete) |
| `ALEXA_CLIENT_SECRET` | Optional | Alexa Skill Messaging Client Secret |
| `ALEXA_AI_MODEL` | Optional | Default `deepseek/deepseek-v4.1-flash` |

Uses the existing `OFFIDIA_CC_KEY` (or per-account stored CC key) via `resolveCcKey`, and the existing MongoDB/Firebase env. No new npm dependencies.

### 2. Keep Render awake (free plan decision)

Render `free` spins down after 15 minutes without inbound traffic (~1 minute cold start breaks Alexa's ~8 s timeout). Add an external uptime monitor/cron (e.g. UptimeRobot, cron-job.org) pinging `GET https://offidia.onrender.com/api/health` every 10 minutes (single free service fits Render's 750 h/month allowance; keep single instance per `render.yaml:10`).

### 3. Alexa Developer Console

1. Open <https://developer.amazon.com/alexa/console/ask> → **Create Skill** → name `Offidia Notes`, **Custom**, primary locale `English (US)` (add `English (IN)` too), hosting **Provision your own** (HTTPS endpoint).
2. **Invocation name:** `offidia notes` (two words).
3. **Build → Interaction Model → JSON Editor:** paste `alexa/interaction-model.en-US.json` (and `alexa/interaction-model.en-IN.json` for English India), save, **Build model**.
4. **Build → Endpoint:** HTTPS `https://offidia.onrender.com/api/alexa`; certificate type: *My development endpoint has a certificate from a trusted certificate authority* (Render's certificate is trusted; no wildcard needed).
5. **Build → Permissions:** enable **Reminders** (`alexa::alerts:reminders:skill:readwrite`).
6. **Build → Events:** subscribe to `REMINDER_STARTED`, `REMINDER_CREATED`, `REMINDER_UPDATED`, `REMINDER_DELETED`, `REMINDER_STATUS_CHANGED` using the same endpoint (`alexa/skill.json` shows the manifest shape).
7. Copy **Skill ID** to Render env `ALEXA_SKILL_ID`; optionally copy **Tools → Permissions → Alexa Skill Messaging** client ID/secret to `ALEXA_CLIENT_ID` / `ALEXA_CLIENT_SECRET`. Restart/redeploy the server.
8. **Test → Development** enable the skill for your account (Alexa app → Skills → Your Skills → Dev → Offidia Notes).

### 4. Link account

1. Open Offidia web/app → Settings → **Alexa** → **Generate link code** (pairs the current/default notebook; uses `POST /api/alexa/pair-code`).
2. Say: `Alexa, ask Offidia notes to link account 1 2 3 4 5 6` (say the six digits individually; code expires in 10 minutes, single use).

### 5. Device test checklist

- [ ] `Alexa, ask Offidia notes to add a note buy milk` → page appears and syncs live to open web/app (SSE).
- [ ] `Alexa, ask Offidia notes to remind me to take my medicine at 8 PM` → consent prompt (first time) → confirms; todo block appears in **Alexa Inbox** with `remind`.
- [ ] At 8 PM Echo speaks: `Here's your reminder from Offidia notes: Take medicine. When done, say: Alexa, ask Offidia notes yes.`
- [ ] Say `Alexa, ask Offidia notes yes` (or `Alexa, open Offidia notes` → answer `Yes`) → todo checked in Offidia web/app, prefs seen updated.
- [ ] Create another reminder, let it fire, say `Alexa, ask Offidia notes snooze 10 minutes` → Offidia snooze + Alexa reminder rescheduled.
- [ ] `Alexa, ask Offidia notes to sync my reminders` → upcoming reminders appear as Alexa reminders.
- [ ] Settings → Alexa shows Linked; Unlink works; link code is single-use.
- [ ] Unsigned `curl -X POST https://offidia.onrender.com/api/alexa` returns 400/401; `/api/alexa/pair-code` without Firebase token returns 401.

## Fixed-time hands-free Q&A (optional Alexa Routine)

Closest official way to have Echo speak live server text **and open the mic for yes/no** at fixed times:

1. Amazon Alexa app → **Routines** → `+` → **When this happens:** Schedule (e.g. 8:00 AM and 8:00 PM daily) → **Add an action** → **Custom** → type:
   `ask offidia notes what is due`
2. At that time Alexa launches the skill (development skills work in Routines); `ListRemindersIntent` checks for a due unconfirmed reminder and speaks `"<reminder> is due. Have you completed it?"` with `shouldEndSession:false` + reprompt, so the user answers `Yes` / `No` / `Snooze 10 minutes` directly without saying the invocation name.
3. For a daily morning reminder sync (Offidia-created reminders + Alexa), create another Routine with Custom action: `ask offidia notes to sync my reminders`.

## Known limitations / notes

- Live arbitrary unprompted Echo speech and name-free mic at reminder fire time are not available to third-party skills; see PRD section 12 for the verified research (Routines Custom Triggers preview, Timers, Alexa+ add-ons, unofficial `alexapy`/HA `alexa_devices`, rooted Echo hardware, custom Home Assistant Voice PE/ESP32/Offidia Android assistant options).
- Repeating reminders: the Alexa reminder carries an RRULE (daily/weekly/monthly, clamped to Alexa's 31-day window); Offidia recurrence remains authoritative. If Alexa rejects recurrence, it retries once as a one-off.
- Offidia-originated reminders (created in the app) cannot be pushed into Alexa Reminders silently (`NOT_IN_SESSION`); use `SyncRemindersIntent` or the Routine above.
- Prefs (`offidia:remind-seen:<docId>`, `offidia:remind-snooze:<docId>`) are read by open clients at boot and by the Android background poller every 60 s; page mutations (`checked:true`) propagate live through SSE.
