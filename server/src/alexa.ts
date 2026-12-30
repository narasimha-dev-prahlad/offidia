// Alexa Custom Skill HTTPS webhook (POST /api/alexa): signature-verified dispatcher for voice intents,
// Reminders API (in-session), Skill Messaging updates (out-of-session), and reminder lifecycle events.
// Wire formats follow official Alexa docs; no new dependencies.
import { verifyAlexaRequest } from './alexa-verify.ts';
import {
  AlexaReminderLink, clearPendingConfirm, consumePairCode, formatLocalDateTime, getAlexaAccount,
  getPendingConfirm, getReminderAckMaps, getReminderLink, listDueReminders, markReminderDone, markSeen,
  saveReminderLink, setPendingConfirm, setSnooze, unlinkByUserId, updateAlexaAccount, updateReminderLink,
  zonedDateToMs,
} from './alexa-store.ts';
import { cleanSpeech, runAlexaBrain, type BrainResult } from './alexa-brain.ts';
import { runVoiceTool, type VoiceToolCtx } from './alexa-tools.ts';

const REMINDERS_SCOPE = 'alexa::alerts:reminders:skill:readwrite';
const DEFAULT_API_ENDPOINT = 'https://api.amazonalexa.com';
const IS_TEST = process.env.NODE_ENV === 'test';
const SUPPORTED_LOCALES = ['en-US', 'en-IN', 'en-GB', 'en-CA', 'en-AU'];

export type AlexaDeps = {
  resolveCcKey: (owner: string, given?: string) => Promise<string>;
  runAgent?: typeof runAlexaBrain;
};
let alexaDeps: AlexaDeps | null = null;
export function initAlexa(d: AlexaDeps): void { alexaDeps = d; }

function jsonResponse(obj: any, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json;charset=UTF-8' } });
}
function emptyAck(): Response { return jsonResponse({ version: '1.0', response: {} }, 200); }

function cleanOut(text: unknown): string {
  return cleanSpeech(text).slice(0, 6000) || 'Okay.';
}

function speak(text: string, opts: { end?: boolean; reprompt?: string; card?: any; directives?: any[]; sessionAttributes?: Record<string, unknown> } = {}): Response {
  const end = opts.end !== false;
  const response: any = { outputSpeech: { type: 'PlainText', text: cleanOut(text) }, shouldEndSession: end };
  if (!end && opts.reprompt) response.reprompt = { outputSpeech: { type: 'PlainText', text: cleanOut(opts.reprompt) } };
  if (opts.card) response.card = opts.card;
  if (opts.directives && opts.directives.length) response.directives = opts.directives;
  return jsonResponse({ version: '1.0', sessionAttributes: opts.sessionAttributes || {}, response });
}
function directiveResponse(directive: any): Response {
  // Connections.SendRequest is a dialog directive: no outputSpeech; Alexa plays the consent prompt itself.
  return jsonResponse({ version: '1.0', sessionAttributes: {}, response: { directives: [directive] } });
}
function consentDirective(token: string) {
  return {
    type: 'Connections.SendRequest',
    name: 'AskFor',
    payload: {
      '@type': 'AskForPermissionsConsentRequest',
      '@version': '2',
      permissionScopes: [{ permissionScope: REMINDERS_SCOPE, consentLevel: 'ACCOUNT' }],
    },
    token,
  };
}

function apiEndpointOf(raw: unknown): string {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (IS_TEST && /^http:\/\/127\.0\.0\.1:\d+$/.test(s)) return s;
  if (/^https:\/\/api(\.[a-z]+)?\.amazonalexa\.com$/.test(s) || /^https:\/\/api\.fe\.amazon\.com$/.test(s)) return s;
  return DEFAULT_API_ENDPOINT;
}
function localeOf(body: any): string {
  const l = String(body?.request?.locale || body?.context?.System?.user?.locale || 'en-US');
  return SUPPORTED_LOCALES.includes(l) ? l : 'en-US';
}
function grantedReminders(body: any): boolean {
  return body?.context?.System?.user?.permissions?.scopes?.[REMINDERS_SCOPE]?.status === 'GRANTED';
}
function alexaTime(ms: number): string { return new Date(ms).toISOString(); }
function baseOf(key: string): string { return String(key || '').replace(/\|(due|todo)$/, ''); }
function safeUserId(body: any): string { return String(body?.context?.System?.user?.userId || body?.session?.user?.userId || ''); }

function verifyDeps() {
  if (IS_TEST && process.env.ALEXA_TEST_CERT_PEM_B64) return { fetchCertChain: async () => Buffer.from(process.env.ALEXA_TEST_CERT_PEM_B64!, 'base64').toString('utf8') };
  return {};
}

// ---- Alexa API client ----

async function alexaApi(endpoint: string, method: string, path: string, token: string, body?: any, timeoutMs = 3000): Promise<{ status: number; data: any }> {
  try {
    const res = await fetch(endpoint + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  } catch (e: any) {
    return { status: 0, data: { message: String(e?.message || e) } };
  }
}

// ---- Reminders API helpers ----

function localParts(ms: number, tz: string): { y: number; mo: number; d: number; h: number; mi: number; wd: number } {
  const local = formatLocalDateTime(ms, tz);
  const [date, time] = local.split('T');
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return { y, mo, d, h, mi, wd };
}
function buildRecurrence(repeat: string, startMs: number, tz: string, repeatUntil?: string): any | null {
  if (!repeat) return null;
  const p = localParts(startMs, tz);
  const byTime = `BYHOUR=${p.h};BYMINUTE=${p.mi};BYSECOND=0;INTERVAL=1;`;
  let rule = '';
  if (repeat === 'daily') rule = `FREQ=DAILY;${byTime}`;
  else if (repeat === 'weekly') rule = `FREQ=WEEKLY;BYDAY=${['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][p.wd]};${byTime}`;
  else if (repeat === 'monthly') rule = `FREQ=MONTHLY;BYMONTHDAY=${p.d};${byTime}`;
  else return null;
  const maxEnd = startMs + 31 * 86400_000; // Alexa max range for DAILY/WEEKLY/MONTHLY
  let endMs = maxEnd;
  if (repeatUntil) {
    const u = zonedDateToMs(repeatUntil + 'T23:59', tz);
    if (u != null) endMs = Math.min(u, maxEnd);
  }
  if (endMs <= startMs) return null;
  return { startDateTime: alexaTime(startMs), endDateTime: alexaTime(endMs), recurrenceRules: [rule] };
}
function spokenReminderText(text: string): string {
  const t = cleanOut(text).slice(0, 240);
  return `${t}. When done, say: Alexa, ask Offidia notes yes.`;
}

async function createAlexaReminder(input: {
  endpoint: string; token: string; locale: string; timeZone: string; text: string; dueMs: number; repeat?: string; repeatUntil?: string;
}): Promise<{ ok: true; alertToken: string } | { ok: false; consent: boolean; status: number }> {
  const build = (withRecurrence: boolean) => {
    const trigger: any = { type: 'SCHEDULED_ABSOLUTE', scheduledTime: alexaTime(input.dueMs), timeZoneId: input.timeZone };
    const rec = withRecurrence ? buildRecurrence(input.repeat || '', input.dueMs, input.timeZone, input.repeatUntil) : null;
    if (rec) trigger.recurrence = rec;
    return {
      requestTime: alexaTime(Date.now()),
      trigger,
      alertInfo: { title: cleanOut(input.text).slice(0, 100), spokenInfo: { content: [{ locale: input.locale, text: spokenReminderText(input.text) }] } },
      pushNotification: { status: 'ENABLED' },
    };
  };
  let payload = build(true);
  let res = await alexaApi(input.endpoint, 'POST', '/v1/alerts/reminders', input.token, payload, 3000);
  if (res.status === 400 && payload.trigger.recurrence) {
    payload = build(false);
    res = await alexaApi(input.endpoint, 'POST', '/v1/alerts/reminders', input.token, payload, 2500);
  }
  if ((res.status === 200 || res.status === 201) && res.data?.alertToken) return { ok: true, alertToken: String(res.data.alertToken) };
  const code = String(res.data?.code || '');
  const consent = res.status === 401 || res.status === 403 || code === 'UNAUTHORIZED' || code === 'NOT_IN_SESSION' || /not have appropriate permissions/i.test(String(res.data?.message || ''));
  return { ok: false, consent, status: res.status };
}

async function updateAlexaSchedule(endpoint: string, token: string, alertToken: string, dueMs: number): Promise<boolean> {
  const g = await alexaApi(endpoint, 'GET', `/v1/alerts/reminders/${encodeURIComponent(alertToken)}`, token, undefined, 1500);
  const rem = g.data;
  if (g.status !== 200 || !rem || rem.trigger?.recurrence) return false;
  const tz = String(rem.trigger?.timeZoneId || 'Asia/Kolkata');
  const putBody = {
    requestTime: alexaTime(Date.now()),
    trigger: { type: 'SCHEDULED_ABSOLUTE', scheduledTime: alexaTime(dueMs), timeZoneId: tz },
    alertInfo: rem.alertInfo,
    pushNotification: rem.pushNotification || { status: 'ENABLED' },
  };
  const p = await alexaApi(endpoint, 'PUT', `/v1/alerts/reminders/${encodeURIComponent(alertToken)}`, token, putBody, 1500);
  return p.status === 200;
}

// ---- Skill Messaging (out-of-session reminder update/delete via LWA alexa:skill_messaging) ----

let lwaCache: { token: string; exp: number } | null = null;
function lwaUrl(): string {
  if (IS_TEST && process.env.ALEXA_TEST_LWA_URL) return process.env.ALEXA_TEST_LWA_URL;
  return 'https://api.amazon.com/auth/o2/token';
}
async function lwaSkillMessagingToken(): Promise<string> {
  const id = (process.env.ALEXA_CLIENT_ID || '').trim();
  const secret = (process.env.ALEXA_CLIENT_SECRET || '').trim();
  if (!id || !secret) return '';
  if (lwaCache && Date.now() < lwaCache.exp - 60_000) return lwaCache.token;
  try {
    const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'alexa:skill_messaging' });
    const res = await fetch(lwaUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: form.toString(),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return '';
    const j: any = await res.json().catch(() => null);
    if (!j?.access_token) return '';
    lwaCache = { token: String(j.access_token), exp: Date.now() + Math.max(60, Number(j.expires_in) || 3600) * 1000 };
    return lwaCache.token;
  } catch {
    return '';
  }
}
async function sendSkillMessage(userId: string, data: Record<string, string>, endpoint = DEFAULT_API_ENDPOINT): Promise<void> {
  try {
    const token = await lwaSkillMessagingToken();
    if (!token) return;
    await fetch(endpoint + '/v1/skillmessages/users/' + encodeURIComponent(userId), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ data, expiresAfterSeconds: 3600 }),
      signal: AbortSignal.timeout(2500),
    });
  } catch { /* best effort: never fail the caller */ }
}

// ---- Linking helpers ----

function linkHelpSpeech(): string {
  return 'Please link your Offidia account first. Open Offidia Settings, generate a link code, then say: Alexa, ask Offidia notes to link account, followed by the six digit code.';
}
function normalizeLinkCode(raw: string): string {
  const words: Record<string, string> = { zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
  const cleaned = String(raw || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (/^\d{4,8}$/.test(cleaned)) return cleaned;
  const out: string[] = [];
  for (const tok of cleaned.split(' ')) {
    if (!tok) continue;
    if (words[tok] !== undefined) out.push(words[tok]);
    else if (/^\d+$/.test(tok)) out.push(tok);
  }
  return out.join('').replace(/\D/g, '');
}

// ---- Agent + target resolution ----

async function runAgentSafe(query: string, ctx: VoiceToolCtx): Promise<BrainResult> {
  if (!alexaDeps) return { reply: "The AI planner isn't configured.", actions: [] };
  const run = alexaDeps.runAgent || runAlexaBrain;
  try {
    return await run({ query, ctx, deps: { resolveCcKey: alexaDeps.resolveCcKey } });
  } catch {
    return { reply: "I couldn't reach the AI just now. Please try again.", actions: [] };
  }
}

type ReminderTarget = { pageId: string; blockId: string; remindKey: string; baseKey: string; text: string; alertToken?: string };
async function findActionTarget(userId: string, acc: any): Promise<ReminderTarget | null> {
  const pending = await getPendingConfirm(userId).catch(() => null);
  if (pending && pending.docId === acc.docId) {
    const remindKey = String(pending.remindKey || '');
    return {
      pageId: String(pending.pageId || ''), blockId: String(pending.blockId || ''),
      remindKey, baseKey: String(pending.baseKey || baseOf(remindKey)),
      text: String(pending.text || 'reminder'), alertToken: pending.alertToken ? String(pending.alertToken) : undefined,
    };
  }
  const rows = await listDueReminders(acc.docId, acc.timeZoneId || 'Asia/Kolkata');
  const now = Date.now();
  const { seen, snooze } = await getReminderAckMaps(acc.docId);
  const due = rows.filter((r) => r.at <= now && r.at >= now - 24 * 3600_000).sort((a, b) => b.at - a.at);
  for (const r of due) {
    const base = baseOf(r.key);
    const sn = snooze[base];
    if (sn === -1 || (typeof sn === 'number' && sn > now)) continue;
    if (seen[r.key] === 'a' || seen[base] === 'a') continue;
    return { pageId: r.pageId, blockId: r.blockId, remindKey: r.key, baseKey: base, text: r.text || r.title || 'reminder' };
  }
  return null;
}

async function markTargetDone(target: ReminderTarget, userId: string, acc: any, viaEvent: boolean): Promise<void> {
  await markReminderDone(acc.docId, target.pageId, target.blockId).catch(() => null);
  await markSeen(acc.docId, [target.remindKey, target.baseKey].filter(Boolean)).catch(() => {});
  await clearPendingConfirm(userId).catch(() => {});
  const token = target.alertToken || '';
  if (token) {
    await updateReminderLink(token, { status: 'COMPLETED' }).catch(() => null);
    if (!viaEvent) void sendSkillMessage(userId, { kind: 'delete', alertToken: token }, acc.apiEndpoint || DEFAULT_API_ENDPOINT).catch(() => {});
  }
}

async function snoozeTarget(target: ReminderTarget, userId: string, acc: any, minutes: number, endpoint: string, apiToken: string): Promise<number> {
  const until = Date.now() + minutes * 60_000;
  const base = target.baseKey || baseOf(target.remindKey);
  await setSnooze(acc.docId, base, until, [target.remindKey, base].filter(Boolean)).catch(() => {});
  await clearPendingConfirm(userId).catch(() => {});
  if (target.alertToken) {
    if (apiToken) await updateAlexaSchedule(endpoint, apiToken, target.alertToken, until).catch(() => false);
    else void sendSkillMessage(userId, { kind: 'update-schedule', alertToken: target.alertToken, scheduledTime: alexaTime(until) }, endpoint).catch(() => {});
  }
  return until;
}

function isYesText(q: string): boolean { return /^(yes|yeah|yep|yup|done|finished|completed|i took|i've taken|i have taken|taken it|took it|took my|i did|confirm)\b/i.test(q.trim()); }
function isNoText(q: string): boolean { return /^(no|nope|not yet|not done|didn't|did not)\b/i.test(q.trim()); }
function isSnoozeText(q: string): boolean { return /^(snooze|remind me (again )?in|delay|pause)\b/i.test(q.trim()); }
function snoozeMinutesFromText(q: string, slotMinutes?: string): number {
  const n = Number(String(slotMinutes || '').replace(/[^\d.]/g, ''));
  if (Number.isFinite(n) && n > 0) return Math.min(1440, Math.max(1, Math.round(n)));
  const m = /(\d+)\s*(min|minute|hour|hr)/i.exec(q);
  if (m) {
    const v = Number(m[1]);
    return Math.min(1440, Math.max(1, Math.round(/hour|hr/i.test(m[2]) ? v * 60 : v)));
  }
  if (/half an hour/i.test(q)) return 30;
  if (/\b(one|a)\s+hour\b/i.test(q)) return 60;
  if (/\btwo\s+hours?\b/i.test(q)) return 120;
  return 10;
}
function localTimeText(ms: number, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz || 'Asia/Kolkata', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}

// ---- Brain result -> Alexa reply (+ Alexa reminder creation / voice consent) ----

type PendingReminderDraft = {
  text: string; pageId: string; blockId: string; dateLocal: string; rm: string;
  repeat: string; repeatUntil: string; dueMs: number; remindKey: string; baseKey: string; locale: string; reply: string;
};

function draftFromAction(a: any, locale: string, reply: string): PendingReminderDraft | null {
  const r = a?.result || {};
  const dueMs = Number(r.at);
  if (!r.ok || !r.page_id || !r.block_id || !Number.isFinite(dueMs)) return null;
  const dateLocal = String(r.date_local || '');
  const rm = String(r.rm || '0');
  const text = cleanOut(r.text || a?.args?.text || 'Reminder').slice(0, 100) || 'Reminder';
  return {
    text, pageId: String(r.page_id), blockId: String(r.block_id), dateLocal, rm,
    repeat: String(r.repeat || ''), repeatUntil: String(r.repeat_until || ''),
    dueMs, remindKey: `${r.block_id}|${dateLocal}|${rm}|todo`, baseKey: `${r.block_id}|${dateLocal}|${rm}`,
    locale, reply: cleanOut(reply || 'Reminder set.'),
  };
}

async function createAlexaReminderForDraft(draft: PendingReminderDraft, acc: any, userId: string, endpoint: string, apiToken: string): Promise<{ ok: true; alertToken: string } | { ok: false; consent: boolean }> {
  if (!apiToken) return { ok: false, consent: false };
  if (!(draft.dueMs > Date.now())) return { ok: false, consent: false };
  const out = await createAlexaReminder({
    endpoint, token: apiToken, locale: draft.locale, timeZone: acc.timeZoneId || 'Asia/Kolkata',
    text: draft.text, dueMs: draft.dueMs, repeat: draft.repeat, repeatUntil: draft.repeatUntil,
  });
  if (!out.ok) return { ok: false, consent: out.consent };
  await saveReminderLink({
    alertToken: out.alertToken, owner: acc.owner, alexaUserId: userId, docId: acc.docId,
    pageId: draft.pageId, blockId: draft.blockId, remindKey: draft.remindKey, baseKey: draft.baseKey,
    text: draft.text, scheduledTime: alexaTime(draft.dueMs),
  }).catch(() => {});
  return { ok: true, alertToken: out.alertToken };
}

async function finalizeBrainResult(res: BrainResult, body: any, acc: any, userId: string, ctx: VoiceToolCtx): Promise<Response> {
  const remActions = (res.actions || []).filter((a) => a.tool === 'add_reminder' && a.result?.ok).slice(0, 3);
  let speech = cleanOut(res.reply || (res.actions?.some((a) => a.result?.ok) ? 'Done.' : "I couldn't do that right now. Please try again."));
  if (!remActions.length) return speak(speech, { end: true });
  if (!grantedReminders(body)) {
    const draft = draftFromAction(remActions[0], localeOf(body), speech);
    if (draft) {
      await updateAlexaAccount(userId, { pendingReminder: draft }).catch(() => {});
      return directiveResponse(consentDirective('remind-consent'));
    }
    return speak(speech, { end: true });
  }
  const apiToken = String(body?.context?.System?.apiAccessToken || '');
  const endpoint = apiEndpointOf(body?.context?.System?.apiEndpoint);
  let created = 0;
  for (const a of remActions) {
    const draft = draftFromAction(a, localeOf(body), speech);
    if (!draft) continue;
    const out = await createAlexaReminderForDraft(draft, acc, userId, endpoint, apiToken);
    if (out.ok) { created++; continue; }
    if (out.consent) {
      await updateAlexaAccount(userId, { pendingReminder: draft }).catch(() => {});
      return directiveResponse(consentDirective('remind-consent'));
    }
  }
  if (!created) speech += " It is saved in Offidia, but I couldn't create the Alexa reminder right now.";
  return speak(speech, { end: true });
}

// ---- Request handlers ----

async function onLaunch(body: any): Promise<Response> {
  const userId = safeUserId(body);
  const acc = await getAlexaAccount(userId);
  if (!acc) return speak(linkHelpSpeech(), { end: true });
  const target = await findActionTarget(userId, acc).catch(() => null);
  if (target) {
    return speak(`${target.text}. Have you completed it?`, {
      end: false,
      reprompt: `Did you complete ${target.text}? Say yes or no.`,
      sessionAttributes: { pendingAsk: true },
    });
  }
  const rows = await listDueReminders(acc.docId, acc.timeZoneId || 'Asia/Kolkata').catch(() => []);
  const next = rows.find((r) => r.at > Date.now());
  if (next) {
    return speak(`Offidia notes is ready. Next reminder: ${next.text || next.title} at ${localTimeText(next.at, acc.timeZoneId || 'Asia/Kolkata')}. You can also add a note or set a new reminder.`, { end: true });
  }
  return speak('Offidia notes is ready. You can say add a note, or remind me to take my medicine at 8 PM.', { end: true });
}

async function onIntent(body: any): Promise<Response> {
  const req = body?.request || {};
  const intent = req.intent || {};
  const name = String(intent.name || '');
  const slots = intent.slots || {};
  const slotVal = (k: string): string => String(slots?.[k]?.value ?? '').trim();
  const sessionAttributes = body?.session?.attributes || {};
  const userId = safeUserId(body);
  const endpoint = apiEndpointOf(body?.context?.System?.apiEndpoint);
  const apiToken = String(body?.context?.System?.apiAccessToken || '');

  if (!userId) return speak('Please try again.', { end: true });

  // Built-ins that never need an account
  if (name === 'AMAZON.StopIntent' || name === 'AMAZON.CancelIntent') return speak('Okay.', { end: true });
  if (name === 'AMAZON.HelpIntent') {
    return speak('You can say: add a note buy milk. Remind me to take my medicine at 8 PM. What is due. Confirm with yes. Or sync my reminders.', { end: true });
  }

  if (name === 'LinkAccountIntent') {
    const rawCode = slotVal('code') || slotVal('query') || slotVal('text');
    const code = normalizeLinkCode(rawCode);
    if (code.length !== 6) {
      return speak('Please say your six digit link code, one digit at a time. For example: Alexa, ask Offidia notes to link account, one two three four five six.', { end: true });
    }
    const out = await consumePairCode(code, userId, body?.context?.System?.apiEndpoint);
    if (out.ok) return speak('Linked to your Offidia notebook. You can now ask me to add notes or set reminders.', { end: true });
    if (out.reason === 'throttled') return speak('Too many wrong codes. Please try again in ten minutes.', { end: true });
    return speak("That link code didn't work. Generate a new code in Offidia Settings and try again.", { end: true });
  }

  const acc = await getAlexaAccount(userId);
  if (!acc) {
    if (name === 'AMAZON.FallbackIntent') return speak(linkHelpSpeech(), { end: true });
    return speak(linkHelpSpeech(), { end: true });
  }
  const ctx: VoiceToolCtx = { owner: acc.owner, alexaUserId: userId, docId: acc.docId, timeZone: acc.timeZoneId || 'Asia/Kolkata' };

  if (name === 'UnlinkIntent') {
    return speak('Are you sure you want to unlink your Offidia account? Say yes to unlink, or no to cancel.', {
      end: false, reprompt: 'Say yes to unlink, or no to cancel.', sessionAttributes: { confirmUnlink: true },
    });
  }

  if (name === 'AMAZON.FallbackIntent') {
    return speak("Sorry, I didn't catch that. You can ask me to add a note, set a reminder, or ask what is due.", { end: true });
  }

  if (name === 'AMAZON.YesIntent') {
    if (sessionAttributes?.confirmUnlink === true) {
      await unlinkByUserId(userId).catch(() => {});
      return speak('Unlinked from Offidia.', { end: true });
    }
    return await confirmDone(acc, userId, endpoint, apiToken);
  }
  if (name === 'AMAZON.NoIntent') {
    if (sessionAttributes?.confirmUnlink === true) return speak('Cancelled. Your account stays linked.', { end: true });
    const target = await findActionTarget(userId, acc).catch(() => null);
    if (!target) return speak('Okay.', { end: true });
    const until = await snoozeTarget(target, userId, acc, 10, endpoint, apiToken).catch(() => 0);
    return speak(until ? `Okay. I'll remind you again in 10 minutes, at ${localTimeText(until, ctx.timeZone)}.` : 'Okay.', { end: true });
  }
  if (name === 'ConfirmReminderIntent') {
    return await confirmDone(acc, userId, endpoint, apiToken);
  }
  if (name === 'SnoozeReminderIntent') {
    const target = await findActionTarget(userId, acc).catch(() => null);
    if (!target) return speak('There is nothing to snooze right now.', { end: true });
    const mins = snoozeMinutesFromText('', slotVal('minutes'));
    const until = await snoozeTarget(target, userId, acc, mins, endpoint, apiToken).catch(() => 0);
    return speak(until ? `Snoozed for ${mins} minutes. I'll remind you again at ${localTimeText(until, ctx.timeZone)}.` : "I couldn't snooze that right now.", { end: true });
  }
  if (name === 'CaptureNoteIntent') {
    const text = slotVal('text') || slotVal('query');
    if (!text) return speak('What should I write in the note?', { end: true });
    const r = await runVoiceTool('add_note', { text }, ctx).catch(() => ({ ok: false }));
    return speak(r.ok ? 'Saved your note.' : "I couldn't save that note right now. Please try again.", { end: true });
  }
  if (name === 'AddReminderIntent') {
    const raw = slotVal('query') || slotVal('text') || slotVal('task');
    if (!raw) return speak('What should I remind you about, and when?', { end: true });
    const query = /^(remind|set a reminder)/i.test(raw) ? raw : (/^to\s+/i.test(raw) ? 'Remind me ' + raw : 'Remind me to ' + raw);
    const res = await runAgentSafe(query, ctx);
    return await finalizeBrainResult(res, body, acc, userId, ctx);
  }
  if (name === 'ListRemindersIntent') {
    const target = await findActionTarget(userId, acc).catch(() => null);
    if (target) {
      // Due reminder: ask the question with the mic open (works hands-free via a fixed-time Alexa Routine).
      return speak(`${target.text} is due. Have you completed it?`, {
        end: false, reprompt: `Did you complete ${target.text}? Say yes or no.`, sessionAttributes: { pendingAsk: true },
      });
    }
    const rows = await listDueReminders(acc.docId, ctx.timeZone).catch(() => []);
    const now = Date.now();
    const upcoming = rows.filter((r) => r.at >= now - 30 * 60_000).slice(0, 5);
    if (!upcoming.length) return speak('You have no upcoming reminders.', { end: true });
    const parts = upcoming.map((r) => `${r.text || r.title} ${r.at <= now ? 'is due now' : 'at ' + localTimeText(r.at, ctx.timeZone)}`);
    return speak(parts.join('. ') + '.', { end: true });
  }
  if (name === 'SyncRemindersIntent') {
    return await syncReminders(body, acc, userId, ctx);
  }
  if (name === 'AskOffidiaIntent') {
    const q = slotVal('query') || slotVal('text');
    if (!q) return speak('What would you like me to do?', { end: true });
    if (isYesText(q) || isNoText(q) || isSnoozeText(q)) {
      const target = await findActionTarget(userId, acc).catch(() => null);
      if (target) {
        if (isYesText(q)) return await confirmDone(acc, userId, endpoint, apiToken);
        if (isNoText(q)) {
          const until = await snoozeTarget(target, userId, acc, 10, endpoint, apiToken).catch(() => 0);
          return speak(until ? `Okay. I'll remind you again in 10 minutes, at ${localTimeText(until, ctx.timeZone)}.` : 'Okay.', { end: true });
        }
        const mins = snoozeMinutesFromText(q);
        const until = await snoozeTarget(target, userId, acc, mins, endpoint, apiToken).catch(() => 0);
        return speak(until ? `Snoozed for ${mins} minutes. I'll remind you again at ${localTimeText(until, ctx.timeZone)}.` : "I couldn't snooze that right now.", { end: true });
      }
    }
    const res = await runAgentSafe(q, ctx);
    return await finalizeBrainResult(res, body, acc, userId, ctx);
  }
  return speak("I'm not sure how to help with that yet. Try asking me to add a note or set a reminder.", { end: true });
}

async function confirmDone(acc: any, userId: string, endpoint: string, apiToken: string): Promise<Response> {
  const target = await findActionTarget(userId, acc).catch(() => null);
  if (!target) return speak('There is nothing to confirm right now.', { end: true });
  await markTargetDone(target, userId, acc, false);
  return speak(`Done. Marked ${target.text} as completed in Offidia.`, { end: true });
}

async function syncReminders(body: any, acc: any, userId: string, ctx: VoiceToolCtx): Promise<Response> {
  if (!grantedReminders(body)) {
    return directiveResponse(consentDirective('sync-consent'));
  }
  const apiToken = String(body?.context?.System?.apiAccessToken || '');
  if (!apiToken) return speak("I can't sync reminders right now. Please try again.", { end: true });
  const endpoint = apiEndpointOf(body?.context?.System?.apiEndpoint);
  const now = Date.now();
  const rows = await listDueReminders(acc.docId, ctx.timeZone).catch(() => []);
  const upcoming = rows.filter((r) => r.at > now - 60_000 && r.at < now + 7 * 86400_000).slice(0, 10);
  const toAdd: typeof upcoming = [];
  for (const r of upcoming) {
    const base = baseOf(r.key);
    const exists = await AlexaReminderLink.findOne({ docId: acc.docId, pageId: r.pageId, blockId: r.blockId, baseKey: base, status: 'ON' }).lean().catch(() => null);
    if (!exists) toAdd.push(r);
  }
  if (!toAdd.length) return speak('All upcoming reminders are already synced to Alexa.', { end: true });
  const batch = toAdd.slice(0, 10);
  const locale = localeOf(body);
  const results = await Promise.allSettled(batch.map(async (r) => {
    const draft: PendingReminderDraft = {
      text: cleanOut(r.text || r.title || 'Reminder').slice(0, 100) || 'Reminder',
      pageId: r.pageId, blockId: r.blockId, dateLocal: r.date, rm: '0',
      repeat: r.repeat || '', repeatUntil: r.repeatUntil || '', dueMs: r.at,
      remindKey: r.key, baseKey: baseOf(r.key), locale, reply: 'Reminder set.',
    };
    return await createAlexaReminderForDraft(draft, acc, userId, endpoint, apiToken);
  }));
  const count = results.filter((x) => x.status === 'fulfilled' && (x.value as any).ok).length;
  if (!count) {
    const consentNeeded = results.some((x) => x.status === 'fulfilled' && (x.value as any).consent);
    if (consentNeeded) {
      await updateAlexaAccount(userId, { pendingReminder: { syncPending: true } }).catch(() => {});
      return directiveResponse(consentDirective('sync-consent'));
    }
    return speak("I couldn't sync the reminders to Alexa right now.", { end: true });
  }
  return speak(`Synced ${count} reminder${count === 1 ? '' : 's'} to Alexa.`, { end: true });
}

async function onConnectionsResponse(body: any): Promise<Response> {
  const req = body?.request || {};
  const userId = safeUserId(body);
  const name = String(req.name || '');
  if (!userId || name !== 'AskFor') return speak('Okay.', { end: true });
  const payload = req.payload || {};
  let status = '';
  if (Array.isArray(payload.permissionScopes)) {
    const it = payload.permissionScopes.find((s: any) => s && s.permissionScope === REMINDERS_SCOPE) || payload.permissionScopes[0];
    status = String(it?.status || it?.consentStatus || '');
  }
  if (!status && typeof payload.permissionAccepted === 'boolean') status = payload.permissionAccepted ? 'ACCEPTED' : 'DENIED';
  if (!status && typeof payload.status === 'string') status = payload.status;
  status = status.toUpperCase();

  const acc = await getAlexaAccount(userId);
  if (!acc) return speak('Please link your Offidia account first.', { end: true });
  const draft = acc.pendingReminder;
  if (status === 'NOT_ANSWERED') {
    // Alexa re-prompts the customer itself; keep the pending draft.
    return speak('I still need reminders permission to set the Alexa reminder.', { end: true });
  }
  await updateAlexaAccount(userId, { pendingReminder: null }).catch(() => {});
  if (status !== 'ACCEPTED') {
    return speak('Okay. I did not create the Alexa reminder. The reminder is still saved in Offidia.', { end: true });
  }
  if (!draft || draft.syncPending) {
    return speak('Reminders permission granted. Say sync my reminders again.', { end: true });
  }
  const apiToken = String(body?.context?.System?.apiAccessToken || '');
  const endpoint = apiEndpointOf(body?.context?.System?.apiEndpoint);
  const out = await createAlexaReminderForDraft(draft as PendingReminderDraft, acc, userId, endpoint, apiToken).catch(() => ({ ok: false as const, consent: false }));
  if (out.ok) return speak(`${cleanOut((draft as PendingReminderDraft).reply || 'Reminder set.')} Alexa will remind you.`, { end: true });
  return speak("I saved the reminder in Offidia, but I couldn't create the Alexa reminder right now.", { end: true });
}

async function onSkillMessage(body: any): Promise<Response> {
  const req = body?.request || {};
  const message = req.message && typeof req.message === 'object' ? req.message : {};
  const kind = String(message.kind || message.operation || '').toUpperCase();
  const alertToken = String(message.alertToken || message.alert_token || '');
  const apiToken = String(body?.context?.System?.apiAccessToken || '');
  const endpoint = apiEndpointOf(body?.context?.System?.apiEndpoint);
  try {
    if (!alertToken || !apiToken) return emptyAck();
    if (kind === 'DELETE') {
      await alexaApi(endpoint, 'DELETE', `/v1/alerts/reminders/${encodeURIComponent(alertToken)}`, apiToken, undefined, 2000);
      await updateReminderLink(alertToken, { status: 'DELETED' }).catch(() => null);
    } else if (kind === 'UPDATE-SCHEDULE' || kind === 'UPDATE') {
      const when = String(message.scheduledTime || '');
      const ms = Date.parse(when);
      if (Number.isFinite(ms)) await updateAlexaSchedule(endpoint, apiToken, alertToken, ms).catch(() => false);
    }
  } catch { /* ack regardless so Alexa stops redelivering */ }
  return emptyAck();
}

async function onReminderEvent(body: any): Promise<Response> {
  const req = body?.request || {};
  const type = String(req.type || '');
  const evtTs = Date.parse(String(req.timestamp || '')) || 0;
  const rbody = req.body || {};
  try {
    if (type === 'Reminders.ReminderStarted') {
      const alertToken = String(rbody.alertToken || '');
      if (alertToken) {
        const link: any = await getReminderLink(alertToken).catch(() => null);
        if (link) {
          if (!link.lastEventTs || evtTs > link.lastEventTs) await updateReminderLink(alertToken, { lastEventTs: evtTs }).catch(() => null);
          await setPendingConfirm({
            alexaUserId: link.alexaUserId, owner: link.owner, docId: link.docId, alertToken,
            pageId: link.pageId, blockId: link.blockId, remindKey: link.remindKey || '', baseKey: link.baseKey || '',
            text: link.text || 'reminder', dueAt: Date.now(), ttlMs: 30 * 60_000,
          }).catch(() => {});
        }
      }
      return emptyAck();
    }
    if (type === 'Reminders.ReminderDeleted') {
      const raw = rbody.alertTokens;
      const tokens: string[] = Array.isArray(raw) ? raw.map(String) : (rbody.alertToken ? [String(rbody.alertToken)] : []);
      for (const token of tokens) {
        const link: any = await getReminderLink(token).catch(() => null);
        if (link && evtTs >= (link.lastEventTs || 0)) await updateReminderLink(token, { status: 'DELETED', lastEventTs: evtTs }).catch(() => null);
      }
      return emptyAck();
    }
    if (type === 'Reminders.ReminderUpdated' || type === 'Reminders.ReminderStatusChanged') {
      const alertToken = String(rbody.alertToken || '');
      const status = String(rbody.status || '').toUpperCase();
      if (alertToken) {
        const link: any = await getReminderLink(alertToken).catch(() => null);
        if (link && evtTs > (link.lastEventTs || 0)) {
          if (status === 'COMPLETED') {
            await markTargetDone({
              pageId: link.pageId, blockId: link.blockId, remindKey: link.remindKey || '', baseKey: link.baseKey || baseOf(link.remindKey || ''),
              text: link.text || 'reminder', alertToken,
            }, link.alexaUserId, { docId: link.docId, apiEndpoint: DEFAULT_API_ENDPOINT }, true).catch(() => {});
            await updateReminderLink(alertToken, { status: 'COMPLETED', lastEventTs: evtTs }).catch(() => null);
          } else if (status === 'DEFERRED') {
            const until = Date.now() + 600_000;
            await setSnooze(link.docId, link.baseKey || baseOf(link.remindKey || ''), until, [link.remindKey, link.baseKey].filter(Boolean)).catch(() => {});
            await clearPendingConfirm(link.alexaUserId).catch(() => {});
            await updateReminderLink(alertToken, { status: 'DEFERRED', lastEventTs: evtTs }).catch(() => null);
          } else {
            await updateReminderLink(alertToken, { lastEventTs: evtTs, ...(status ? { status } : {}) }).catch(() => null);
          }
        }
      }
      return emptyAck();
    }
    if (rbody.alertToken) {
      const token = String(rbody.alertToken);
      const link: any = await getReminderLink(token).catch(() => null);
      if (link && evtTs > (link.lastEventTs || 0)) await updateReminderLink(token, { lastEventTs: evtTs }).catch(() => null);
    }
  } catch { /* event ack must return 200 */ }
  return emptyAck();
}

async function onSkillEvent(body: any): Promise<Response> {
  const type = String(body?.request?.type || '');
  const userId = safeUserId(body);
  try {
    if (type === 'AlexaSkillEvent.SkillDisabled' && userId) await unlinkByUserId(userId);
  } catch { /* ack */ }
  return emptyAck();
}

// ---- Entry point ----

export async function handleAlexaWebhook(rawBody: string, headers: Headers): Promise<Response> {
  const skillId = (process.env.ALEXA_SKILL_ID || '').trim();
  if (!skillId) return jsonResponse({ error: 'alexa disabled: ALEXA_SKILL_ID not configured' }, 503);
  const verified = await verifyAlexaRequest(headers, rawBody, skillId, verifyDeps());
  if (!verified.ok) return jsonResponse({ error: verified.reason }, verified.status);
  const body = verified.body;
  const type = String(body?.request?.type || '');
  try {
    if (type === 'SessionEndedRequest') return emptyAck();
    if (type === 'LaunchRequest') return await onLaunch(body);
    if (type === 'IntentRequest') return await onIntent(body);
    if (type === 'Connections.Response') return await onConnectionsResponse(body);
    if (type === 'Messaging.MessageReceived') return await onSkillMessage(body);
    if (type.startsWith('Reminders.')) return await onReminderEvent(body);
    if (type.startsWith('AlexaSkillEvent.')) return await onSkillEvent(body);
    return emptyAck();
  } catch {
    if (type === 'IntentRequest' || type === 'LaunchRequest') {
      return speak('Something went wrong. Please try again.', { end: true });
    }
    return emptyAck();
  }
}
