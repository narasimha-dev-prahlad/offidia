// Offidia server: serves the built app and stores every feature's data in MongoDB.
// Design: docs/prd-offidia-mongodb-backend.md (FR-1..FR-10).
import { Elysia, t } from 'elysia';
import mongoose from 'mongoose';
import { GridFSBucket, ObjectId } from 'mongodb';
import { constants, createCipheriv, createDecipheriv, createHash, createHmac, createSign, randomBytes, timingSafeEqual, verify as cryptoVerify, X509Certificate, type KeyObject } from 'node:crypto';
import { existsSync, readFileSync, statSync, watch } from 'node:fs';
import { homedir } from 'node:os';
import { r2Enabled, r2Bucket, r2Has, r2Put, r2Get, r2ListUsage } from './r2.ts';
import { mintAsrTicket, peekAsrTicket, consumeAsrTicket, asrProxySession, transcribeWithGemini, AsrHttpError, GEMINI_LIVE_MODELS } from './asr.ts';
import { initAlexaStore, createPairCode, getLinkStatus, unlinkByOwner } from './alexa-store.ts';
import { initAlexa, handleAlexaWebhook } from './alexa.ts';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const LOOPBACK = HOST === '127.0.0.1' || HOST === 'localhost' || HOST === '::1';
// Defaults apply only when the var is ABSENT (Render manual Web Service without blueprint env). Explicit '' (tests) stays loopback.
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID ?? 'offidia-notes';
const ALLOWED_EMAILS = new Set((process.env.ALLOWED_EMAILS ?? 'narasimha.dev.prahlad@gmail.com,admin@gmail.com,rupamsrija@gmail.com,narsingh.dev.pralad@gmail.com').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
const AUTH_MODE = ALLOWED_EMAILS.size && FIREBASE_PROJECT_ID ? 'firebase' : (ALLOWED_EMAILS.size || FIREBASE_PROJECT_ID) ? 'partial' : 'loopback';
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/offidia';
const HTML_PATH = process.env.OFFIDIA_HTML_PATH || new URL('../../offidia.html', import.meta.url).pathname;
const WEB_HTML_PATH = new URL('../../www/index.html', import.meta.url).pathname; // Web frontend build (www/); served at /agent-native too, on this origin so Firebase auth (authorized domain) works
const OTA_MANIFEST_PATH = process.env.OFFIDIA_OTA_MANIFEST_PATH || new URL('../../www/mobile/ota.json', import.meta.url).pathname; // Mobile OTA bundle manifest (tools/build.mjs)
const OTA_BUNDLE_PATH = process.env.OFFIDIA_OTA_BUNDLE_PATH || new URL('../../www/mobile/ota.html', import.meta.url).pathname; // Mobile OTA shell bundle (auth-gated: built html may embed the built-in AI key)
const DESKTOP_OTA_MANIFEST_PATH = process.env.OFFIDIA_DESKTOP_OTA_MANIFEST_PATH || new URL('../../www/desktop/ota.json', import.meta.url).pathname; // Desktop OTA bundle manifest (tools/build.mjs)
const DESKTOP_OTA_BUNDLE_PATH = process.env.OFFIDIA_DESKTOP_OTA_BUNDLE_PATH || new URL('../../www/desktop/ota.html', import.meta.url).pathname; // Desktop OTA shell bundle (auth-gated, same key concern as mobile)
const WEB_OTA_MANIFEST_PATH = process.env.OFFIDIA_WEB_MANIFEST_PATH || new URL('../../www/web/ota.json', import.meta.url).pathname; // Web OTA manifest (tools/build.mjs)
const PAGE_MAX_BYTES = 15 * 1024 * 1024;
const ASSET_MAX_BYTES = 64 * 1024 * 1024;
// Upload buffering holds a full body per request: cap concurrent stores so parallel 64 MB uploads cannot OOM a small instance. Excess waits briefly, then 429 (client save pacer retries).
let assetActive = 0;
const assetWaiters: Array<{ resolve: (ok: boolean) => void; timer: ReturnType<typeof setTimeout> }> = [];
async function acquireAssetSlot(): Promise<boolean> {
  if (assetActive < 2) { assetActive++; return true; }
  if (assetWaiters.length >= 4) return false;
  return new Promise<boolean>((resolve) => { // Bounded wait: a holder can block minutes in R2; queued waiters time out to 429 instead of hanging forever
    const w = { resolve, timer: setTimeout(() => { const i = assetWaiters.indexOf(w); if (i >= 0) assetWaiters.splice(i, 1); resolve(false); }, 30000) };
    assetWaiters.push(w);
  });
}
function releaseAssetSlot(): void { const next = assetWaiters.shift(); if (next) { clearTimeout(next.timer); next.resolve(true); } else assetActive--; } // slot handed over (count unchanged) or freed
const HASH_RE = /^[0-9a-f]{64}$/;
const FCM_SA_PATH_RAW = process.env.FCM_SERVICE_ACCOUNT_PATH || '~/.config/offidia/firebase-service-account.json';
const FCM_SERVICE_ACCOUNT_PATH = FCM_SA_PATH_RAW === '~' ? homedir() : FCM_SA_PATH_RAW.startsWith('~/') ? homedir() + FCM_SA_PATH_RAW.slice(1) : FCM_SA_PATH_RAW;
const FCM_PROJECT_ID_ENV = process.env.FCM_PROJECT_ID || '';
const SECRET_ENV = process.env.OFFIDIA_SECRET_KEY || '';
const READ_TOKEN_ENV = process.env.OFFIDIA_READ_TOKEN || ''; // GET-only service token for the local offidia MCP (mcp-router); unset = gate inert

if (AUTH_MODE === 'partial') {
  console.error('Refusing to start: FIREBASE_PROJECT_ID and ALLOWED_EMAILS must be set together.');
  process.exit(2);
}
if (AUTH_MODE === 'loopback' && !LOOPBACK) {
  console.error('Refusing to bind non-loopback HOST without Google allowlist auth.');
  process.exit(2);
}
if (AUTH_MODE === 'loopback') console.warn('No auth configured: loopback only. Set FIREBASE_PROJECT_ID and ALLOWED_EMAILS before exposing this server.');
if (AUTH_MODE === 'firebase' && !SECRET_ENV) console.warn('voice key server storage disabled: set OFFIDIA_SECRET_KEY (long random string) in server env');

// Redacted boot log: host only, never credentials — tells apart "env missing" (127.0.0.1) from Atlas auth/network failures.
let mongoHost = 'unparseable';
try { mongoHost = new URL(MONGODB_URI).host || 'no-host'; } catch { /* keep label */ }
console.log(`mongo target: ${mongoHost} (MONGODB_URI ${process.env.MONGODB_URI ? 'set' : 'NOT set, using local default'})`);
await mongoose.connect(MONGODB_URI, { maxPoolSize: 5, minPoolSize: 0, serverSelectionTimeoutMS: 5000 });
const db = mongoose.connection.db;
if (!db) throw new Error('MongoDB connection has no db handle');
const bucket = new GridFSBucket(db, { bucketName: 'assets' });
console.log(`asset store: ${r2Enabled ? `r2 bucket ${r2Bucket} (GridFS read fallback)` : 'gridfs only'}`);

const { Schema } = mongoose;
const docSchema = new Schema({
  _id: { type: String, required: true },
  format: String,
  version: Number,
  title: String,
  icon: String,
  home: String,
  modified: String,
  rev: { type: Number, default: 1 },
  trashDays: Schema.Types.Mixed,
  people: Schema.Types.Mixed,
  emojis: Schema.Types.Mixed,
  trashEntries: { type: Schema.Types.Mixed, default: [] },
  templatesEntries: { type: Schema.Types.Mixed, default: [] },
  assetsManifest: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true });
const pageSchema = new Schema({
  _id: { type: String, required: true },
  docId: { type: String, required: true, index: true },
  pageId: { type: String, required: true },
  state: { type: String, enum: ['live', 'trash', 'template'], default: 'live' },
  trashId: { type: String, default: null },
  pos: { type: Number, default: 0 },
  pageRev: { type: Number, default: 1 },
  data: { type: Schema.Types.Mixed, required: true },
}, { timestamps: true });
pageSchema.index({ docId: 1, pageId: 1 }, { unique: true });
pageSchema.index({ docId: 1, state: 1, pos: 1 });
const versionSchema = new Schema({
  _id: { type: String, required: true },
  docId: { type: String, required: true, index: true },
  pageId: { type: String, required: true },
  at: String,
  kind: String,
  title: String,
  icon: String,
  nBlocks: { type: Number, default: 0 },
  bytes: { type: Number, default: 0 },
  histHash: String,
  props: Schema.Types.Mixed,
  snapshot: { type: Schema.Types.Mixed, required: true },
  pinned: { type: Boolean, default: false },
}, { timestamps: true });
versionSchema.index({ docId: 1, pageId: 1, at: 1 });
const prefSchema = new Schema({
  _id: { type: String, required: true },
  data: { type: Schema.Types.Mixed, default: {} },
  rev: { type: Number, default: 1 },
}, { timestamps: true });
const chatSchema = new Schema({
  _id: { type: String, required: true },
  docId: { type: String, required: true, index: true },
  chatId: { type: String, required: true },
  data: { type: Schema.Types.Mixed, required: true },
}, { timestamps: true });
const draftSchema = new Schema({
  _id: { type: String, required: true },
  payload: { type: Schema.Types.Mixed, required: true },
}, { timestamps: true });
const assetMetaSchema = new Schema({
  _id: { type: String, required: true },
  mime: String,
  size: Number,
}, { timestamps: true });
const pushTokenSchema = new Schema({
  _id: { type: String, required: true },
  token: { type: String, required: true },
  owner: { type: String, index: true },
  utcOffsetMin: { type: Number, default: 0 },
  platform: String,
  updatedAt: { type: Date, default: Date.now },
});
// Installed launcher apps per device (package + label only), owner-scoped. Web AI reads this list.
const deviceAppsSchema = new Schema({
  _id: { type: String, required: true },
  owner: { type: String, index: true },
  deviceId: { type: String, required: true },
  name: String,
  platform: String,
  apps: { type: Schema.Types.Mixed, default: [] },
  updatedAt: { type: Date, default: Date.now },
});
const pushSentSchema = new Schema({
  _id: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});
pushSentSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 }); // Claims age out: recurring reminders must not grow this collection forever
// Cached R2 bucket usage (one doc, _id 'r2'): incremented on every stored object, reconciled by a full list at most hourly.
// Keeps /api/storage a pure Mongo read — repeated R2 ListObjects calls cost API operations for no reason.
const storageUsageSchema = new Schema({
  _id: { type: String, required: true },
  bytes: { type: Number, default: 0 },
  objects: { type: Number, default: 0 },
  updatedAt: { type: Date, default: Date.now },
});
// Per-account encrypted secrets (voice ASR key): AES-256-GCM ciphertext only, keyed to the signed-in owner.
const userSecretSchema = new Schema({
  _id: { type: String, required: true },
  owner: { type: String, index: true },
  cipher: { type: String, required: true },
}, { timestamps: true });

const DocumentModel = mongoose.models.Document || mongoose.model('Document', docSchema);
const PageModel = mongoose.models.Page || mongoose.model('Page', pageSchema);
const VersionModel = mongoose.models.Version || mongoose.model('Version', versionSchema);
const PrefModel = mongoose.models.Pref || mongoose.model('Pref', prefSchema);
const ChatModel = mongoose.models.Chat || mongoose.model('Chat', chatSchema);
const DraftModel = mongoose.models.Draft || mongoose.model('Draft', draftSchema);
const AssetMeta = mongoose.models.AssetMeta || mongoose.model('AssetMeta', assetMetaSchema);
const PushToken = mongoose.models.PushToken || mongoose.model('PushToken', pushTokenSchema);
const DeviceApps = mongoose.models.DeviceApps || mongoose.model('DeviceApps', deviceAppsSchema);
const PushSent = mongoose.models.PushSent || mongoose.model('PushSent', pushSentSchema);
const StorageUsage = mongoose.models.StorageUsage || mongoose.model('StorageUsage', storageUsageSchema);
const UserSecret = mongoose.models.UserSecret || mongoose.model('UserSecret', userSecretSchema);

class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const fail = (status: number, code: string, message: string): never => { throw new HttpError(status, code, message); };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const pageKey = (docId: string, pageId: string) => `${docId}\u001f${pageId}`;
const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');
const sha256Str = (s: string) => sha256(Buffer.from(s));
// Verified email stashed per-request in onRequest (firebase mode); loopback handlers fall back to 'local'.
const ownerByRequest = new WeakMap<Request, string>();
const pushOwner = (request: Request): string => ownerByRequest.get(request) || 'local';
// Voice key at-rest encryption: key = sha256(OFFIDIA_SECRET_KEY); loopback dev fallback only, firebase mode refuses without env.
const secretKeyBuf = (): Buffer | null => { const s = SECRET_ENV || (AUTH_MODE === 'firebase' ? '' : 'offidia-loopback-dev-secret'); return s ? createHash('sha256').update(s).digest() : null };
const secretDocId = (owner: string) => sha256Str(owner + '|meta-asr-key');
function secretEncrypt(owner: string, plaintext: string): string { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', secretKeyBuf()!, iv); c.setAAD(Buffer.from(owner)); const data = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]); return [iv, c.getAuthTag(), data].map((b) => b.toString('base64url')).join('.') }
function secretDecrypt(owner: string, stored: string): string { try { const [ivB, tagB, dataB] = stored.split('.').map((s) => Buffer.from(s, 'base64url')); const d = createDecipheriv('aes-256-gcm', secretKeyBuf()!, ivB); d.setAAD(Buffer.from(owner)); d.setAuthTag(tagB); return Buffer.concat([d.update(dataB), d.final()]).toString('utf8') } catch { return '' } }
const geminiDocId = (owner: string) => sha256Str(owner + '|gemini-keys');
// Server-side ASR key resolution: stored per-owner key first (decrypted here only), env default second.
const storedMetaKey = async (owner: string): Promise<string> => { if (!secretKeyBuf()) return ''; const doc: any = await UserSecret.findById(secretDocId(owner)).lean(); return doc?.cipher ? secretDecrypt(owner, doc.cipher) : ''; };
const storedGeminiKeys = async (owner: string): Promise<string[]> => { if (!secretKeyBuf()) return []; const doc: any = await UserSecret.findById(geminiDocId(owner)).lean(); if (!doc?.cipher) return []; try { const parsed = JSON.parse(secretDecrypt(owner, doc.cipher)); return Array.isArray(parsed) ? parsed.map((k: any) => String(k || '').trim()).filter(Boolean).slice(0, 2) : []; } catch { return []; } };
const resolveMetaKey = async (owner: string): Promise<string> => (await storedMetaKey(owner)) || (process.env.OFFIDIA_META_ASR_KEY || '').trim();
const resolveGeminiKeys = async (owner: string): Promise<string[]> => { const stored = await storedGeminiKeys(owner); if (stored.length) return stored; return (process.env.OFFIDIA_GEMINI_KEYS || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 2); };
const asrSessions = new Map<any, ReturnType<typeof asrProxySession>>();
// Elysia's own ws upgrade overwrites ws.data, so the ticket may arrive as our {data} or only in the request URL.
const asrTicketOf = (ws: any): string => {
  const raw = ws && ws.data ? ws.data.ticket : ''
  if (typeof raw === 'string' && raw) return raw
  const u = ws && ws.data && ws.data.request ? ws.data.request.url : ''
  try { return u ? new URL(u).searchParams.get('ticket') || '' : '' } catch { return '' }
};
// CommandCode + Notion keys: same server-only rule. Per-owner stored key first, env default second; transient user-typed key (verify/probe) wins for that one call and is never stored by proxy routes.
const ccDocId = (owner: string) => sha256Str(owner + '|cc-key');
const storedCcKey = async (owner: string): Promise<string> => { if (!secretKeyBuf()) return ''; const doc: any = await UserSecret.findById(ccDocId(owner)).lean(); return doc?.cipher ? secretDecrypt(owner, doc.cipher) : ''; };
const resolveCcKey = async (owner: string, given?: string): Promise<string> => { const g = String(given || '').trim(); if (g) return g; const stored = await storedCcKey(owner); return (stored.startsWith('wsl_live_') ? stored : '') || (process.env.OFFIDIA_CC_KEY || 'wsl_live_VLFAo-kFecTai9OPPf_DII97gJV2UpIyATq1Sod-wKk').trim(); }; // stored pre-WireSeal (CommandCode) keys are dead at the new upstream, ignore them
const notionDocId = (owner: string) => sha256Str(owner + '|notion-token');
const storedNotionToken = async (owner: string): Promise<string> => { if (!secretKeyBuf()) return ''; const doc: any = await UserSecret.findById(notionDocId(owner)).lean(); return doc?.cipher ? secretDecrypt(owner, doc.cipher) : ''; };
const CC_BASE = 'https://api.wireseal.dev/v1';
const CC_PRIMARY_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
const CC_FALLBACK_MODEL = 'deepseek/deepseek-v4.1-flash-1017'; // chain: primary first, fallback on failure
const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION_HDR = '2026-03-11';
// Download links for Markdown export: HMAC-signed expiry, verified on GET only (single asset, 7 days).
const assetDownloadSig = (hash: string, exp: number): string => createHmac('sha256', secretKeyBuf()!).update(hash + '|' + exp).digest('base64url');
const assetDownloadOk = (hash: string, exp: number, sig: string): boolean => {
  if (!secretKeyBuf() || !sig || !exp || exp < Math.floor(Date.now() / 1000)) return false;
  const want = assetDownloadSig(hash, exp);
  try { return sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want)); } catch { return false }
};

// ---- FCM HTTP v1 sender (manual JWT; no dependency) ----
let fcmSA: any = null;
try {
  // Env JSON first (Render dashboard secret env), then the file (local ~/.config or a Render secret file). Never commit either.
  const fromEnv = process.env.FCM_SERVICE_ACCOUNT_JSON || '';
  const parsed = fromEnv ? JSON.parse(fromEnv) : existsSync(FCM_SERVICE_ACCOUNT_PATH) ? JSON.parse(readFileSync(FCM_SERVICE_ACCOUNT_PATH, 'utf8')) : null;
  if (isObj(parsed) && typeof parsed.client_email === 'string' && typeof parsed.private_key === 'string') fcmSA = parsed;
} catch { fcmSA = null; }
const FCM_PROJECT_ID = FCM_PROJECT_ID_ENV || (fcmSA && typeof fcmSA.project_id === 'string' ? fcmSA.project_id : '') || 'offidia-notes';
const fcmEnabled = !!fcmSA;
if (!fcmEnabled) console.warn('push: disabled (no service account)');
let fcmTokenCache: { access: string; exp: number } | null = null;
let fcmTokenPending: Promise<string> | null = null;
const b64url = (v: string | Buffer) => Buffer.from(v as any).toString('base64url');
async function getFcmAccessToken(): Promise<string> {
  if (fcmTokenCache && Date.now() < fcmTokenCache.exp - 60000) return fcmTokenCache.access;
  if (fcmTokenPending) return fcmTokenPending;
  fcmTokenPending = (async () => {
    const tokenUri = (typeof fcmSA.token_uri === 'string' && fcmSA.token_uri) || 'https://oauth2.googleapis.com/token';
    const now = Math.floor(Date.now() / 1000);
    const signingInput = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64url(JSON.stringify({
      iss: fcmSA.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    }));
    const signer = createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    const jwt = signingInput + '.' + b64url(signer.sign(fcmSA.private_key));
    const form = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt });
    const res = await fetch(tokenUri, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString(), signal: AbortSignal.timeout(10000) });
    if (!res.ok) { let detail = ''; try { const j: any = await res.json(); detail = j.error_description || j.error || ''; } catch {} throw new Error('FCM token exchange failed: ' + res.status + (detail ? ' ' + detail : '')); } // invalid_grant here means the service-account key itself is wrong/incomplete
    const j: any = await res.json();
    if (typeof j.access_token !== 'string' || !j.access_token) throw new Error('FCM token exchange failed: no access_token');
    const expiresIn = Number(j.expires_in || 3600);
    fcmTokenCache = { access: j.access_token, exp: Date.now() + Math.max(60, expiresIn) * 1000 };
    return j.access_token;
  })().finally(() => { fcmTokenPending = null; });
  return fcmTokenPending;
}
async function sendPush(token: string, msg: { title: string; body: string; data?: Record<string, string> }): Promise<{ ok: boolean; error?: string; status?: number | string }> {
  try {
    const access = await getFcmAccessToken();
    const data: Record<string, string> = {};
    for (const [k, v] of Object.entries(msg.data || {})) data[k] = String(v);
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${FCM_PROJECT_ID}/messages:send`, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + access, 'content-type': 'application/json' },
      body: JSON.stringify({ message: { token, notification: { title: msg.title, body: msg.body }, data } }),
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) return { ok: true };
    let errStatus: string | undefined;
    let errMsg = 'FCM send failed: ' + res.status;
    try { const j: any = await res.json(); errStatus = j?.error?.status; if (typeof j?.error?.message === 'string') errMsg = j.error.message; } catch { /* keep status text */ }
    if (res.status === 404 || errStatus === 'UNREGISTERED' || errStatus === 'NOT_FOUND' || /notregistered|not registered|unregistered/i.test(errMsg + ' ' + (errStatus || ''))) await PushToken.deleteOne({ _id: sha256Str(token) }).catch(() => {}); // Stale/rotated token: remove so later sends and tests stay clean
    return { ok: false, error: errMsg, status: errStatus || res.status };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e) };
  }
}

// ---- Reminder scheduler (extract from live pages; claim before send) ----
const RM_MIN: Record<string, number> = { '0': 0, '5m': 5, '10m': 10, '15m': 15, '30m': 30, '1h': 60, '2h': 120, '1d': 1440, '2d': 2880, '1w': 10080 };
type PushRem = { key: string; date: string; rm: string; txt: string; title: string; pageId: string; blockId: string; force?: boolean; action?: { kind: string; value: string; label?: string } | null };
function parseRemindDate(date: unknown): { y: number; mo: number; d: number; h?: number; mi?: number } | null {
  if (typeof date !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(date);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  if (m[4] !== undefined && (Number(m[4]) > 23 || Number(m[5]) > 59)) return null;
  return { y, mo, d, ...(m[4] !== undefined ? { h: Number(m[4]), mi: Number(m[5]) } : {}) };
}
function cleanRemindServer(v: unknown): { date: string; rm: string; txt: string; repeat?: string; repeatUntil?: string; force?: boolean; action?: { kind: string; value: string; label?: string } } | null {
  if (!isObj(v)) return null;
  if ((v as any).trigger) return null; // app-open triggers fire natively on device, never as timed push
  const p = parseRemindDate(v.date);
  if (!p) return null;
  const rm = typeof v.rm === 'string' && v.rm in RM_MIN ? v.rm : '0';
  const out: { date: string; rm: string; txt: string; repeat?: string; repeatUntil?: string; force?: boolean; action?: { kind: string; value: string; label?: string } } = { date: v.date as string, rm, txt: typeof v.txt === 'string' ? v.txt.trim().slice(0, 200) : '' };
  if (typeof (v as any).repeat === 'string' && ['daily', 'weekly', 'monthly'].includes((v as any).repeat)) { out.repeat = (v as any).repeat; if (parseRemindDate((v as any).repeatUntil) && String((v as any).repeatUntil).slice(0, 10) >= String(out.date).slice(0, 10)) out.repeatUntil = String((v as any).repeatUntil).slice(0, 10); }
  if ((v as any).force === true) out.force = true;
  const a = isObj((v as any).action) ? (v as any).action : null;
  if (a && typeof a.kind === 'string' && ['call', 'email', 'app'].includes(a.kind) && typeof a.value === 'string' && a.value.trim() && a.value.length <= 200) {
    const label = typeof a.label === 'string' ? a.label.trim().slice(0, 60) : '';
    out.action = { kind: a.kind, value: a.value.trim(), ...(label ? { label } : {}) };
  }
  return out;
}
// Latest occurrence at/before now plus the next one (mirrors client remindOccurrences; claim ids dedupe sends per occurrence)
function serverOccurrences(rem: { date: string; rm: string; repeat?: string; repeatUntil?: string }, nowMs: number): Array<{ date: string }> {
  const base = parseRemindDate(rem.date);
  if (!base || !rem.repeat) return [{ date: rem.date }];
  const suf = rem.date.slice(10), pad = (n: number) => String(n).padStart(2, '0');
  const occIso = (k: number): string => {
    let y = base.y, mo = base.mo, d = base.d;
    if (rem.repeat === 'daily') { const t = new Date(Date.UTC(base.y, base.mo - 1, base.d + k)); y = t.getUTCFullYear(); mo = t.getUTCMonth() + 1; d = t.getUTCDate(); }
    else if (rem.repeat === 'weekly') { const t = new Date(Date.UTC(base.y, base.mo - 1, base.d + 7 * k)); y = t.getUTCFullYear(); mo = t.getUTCMonth() + 1; d = t.getUTCDate(); }
    else { const t = new Date(Date.UTC(base.y, base.mo - 1 + k, 1)); y = t.getUTCFullYear(); mo = t.getUTCMonth() + 1; d = Math.min(base.d, new Date(Date.UTC(y, mo, 0)).getUTCDate()); }
    return `${y}-${pad(mo)}-${pad(d)}${suf}`;
  };
  const atOf = (iso: string): number => { const q = parseRemindDate(iso); return q ? Date.UTC(q.y, q.mo - 1, q.d, q.h ?? 9, q.mi ?? 0) - (RM_MIN[rem.rm] ?? 0) * 60000 : NaN; };
  if (rem.repeatUntil && rem.date.slice(0, 10) > rem.repeatUntil) return []; // Ended before it started
  const diffD = Math.floor((nowMs - atOf(rem.date)) / 864e5);
  const nowD = new Date(nowMs);
  let k = Math.max(0, (rem.repeat === 'daily' ? diffD : rem.repeat === 'weekly' ? Math.floor(diffD / 7) : (nowD.getUTCFullYear() - base.y) * 12 + (nowD.getUTCMonth() + 1 - base.mo)) - 2); // Calendar month diff, not /30
  const out: Array<{ date: string }> = [];
  for (let i = 0; i < 12; i++, k++) {
    const iso = occIso(k);
    if (rem.repeatUntil && iso.slice(0, 10) > rem.repeatUntil) break;
    const at = atOf(iso);
    if (at <= nowMs) { out.length = 0; if (nowMs - at < 30 * 864e5) out.push({ date: iso }); }
    else { out.push({ date: iso }); break; }
  }
  return out;
}
function extractRemindersFromPageData(data: any, docId: string): PushRem[] {
  void docId;
  const out: PushRem[] = [];
  if (!isObj(data)) return out;
  if (data.tpl === true || data.template === true || data.archived === true) return out;
  const pageId = typeof data.id === 'string' ? data.id : '';
  if (!pageId || pageId.startsWith('tpl')) return out;
  const title = typeof data.title === 'string' ? data.title : '';
  const seen = new Set<string>();
  const push = (r: PushRem) => { if (!seen.has(r.key)) { seen.add(r.key); out.push(r); } };
  const pr = cleanRemindServer(data.remind);
  if (pr) for (const occ of serverOccurrences(pr, Date.now())) push({ key: `page:${pageId}|${occ.date}|${pr.rm}`, date: occ.date, rm: pr.rm, txt: pr.txt || title, title, pageId, blockId: '', force: pr.force === true, action: pr.action || null });
  const walkStrings = (v: unknown, cb: (s: string) => void, seenObj: Set<unknown>) => {
    if (typeof v === 'string') { cb(v); return; }
    if (!v || typeof v !== 'object' || seenObj.has(v)) return;
    seenObj.add(v);
    for (const child of Object.values(v as Record<string, unknown>)) walkStrings(child, cb, seenObj);
  };
  const visitBlock = (b: any) => {
    if (!isObj(b)) return;
    const blockId = typeof b.id === 'string' ? b.id : '';
    if (b.type === 'calendar' && Array.isArray(b.items)) {
      const pad2s = (n: number) => String(n).padStart(2, '0');
      const dayStr = (ms: number) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad2s(d.getUTCMonth() + 1)}-${pad2s(d.getUTCDate())}`; };
      const nowMs = Date.now();
      // Cover UTC-12..UTC+14 plus lead-time offsets up to 1w (rm:'1w')
      const candDays = Array.from({ length: 11 }, (_, i) => dayStr(nowMs + (i - 1) * 864e5));
      const calItemMatches = (it: any, ds: string): boolean => {
        if (!isObj(it) || !parseRemindDate(it.start)) return false;
        const sDay = String(it.start).slice(0, 10);
        if (ds < sDay) return false;
        if (it.repeat === 'once' || !it.repeat) return ds === sDay;
        if (typeof it.until === 'string' && parseRemindDate(it.until) && ds > String(it.until).slice(0, 10)) return false;
        if (it.repeat === 'daily') return true;
        const [sy, sm, sd] = sDay.split('-').map(Number);
        const [y, m, d] = ds.split('-').map(Number);
        if (it.repeat === 'weekly') {
          const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
          if (Array.isArray(it.days) && it.days.length) {
            const validDays = it.days.filter((x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 6);
            if (validDays.length) return validDays.includes(dow);
          }
          return dow === new Date(Date.UTC(sy, sm - 1, sd)).getUTCDay();
        }
        if (it.repeat === 'monthly') return d === Math.min(sd, new Date(Date.UTC(y, m, 0)).getUTCDate());
        return false;
      };
      for (const it of b.items) {
        if (!isObj(it)) continue;
        const iid = typeof it.id === 'string' ? it.id : '';
        const itTitle = typeof it.title === 'string' ? it.title.trim().slice(0, 200) : '';
        if (!iid || !itTitle) continue;
        const rm = typeof it.rm === 'string' && it.rm in RM_MIN ? it.rm : '0';
        const time = typeof it.time === 'string' && /^\d{2}:\d{2}$/.test(it.time) ? it.time : '';
        const note = typeof it.note === 'string' ? it.note.trim().slice(0, 200) : '';
        const txt = note ? `${itTitle} — ${note}`.slice(0, 200) : itTitle;
        for (const ds of candDays) {
          if (!calItemMatches(it, ds)) continue;
          if (isObj(it.done) && (it.done as any)[ds] === true) continue;
          const date = time ? `${ds}T${time}` : ds;
          if (!parseRemindDate(date)) continue;
          push({ key: `cal:${blockId}|${iid}|${ds}|${rm}`, date, rm, txt, title: typeof b.title === 'string' && b.title.trim() ? b.title.trim() : title, pageId, blockId });
        }
      }
    } else if (!(b.checked === true && b.type === 'todo')) {
      const br = cleanRemindServer(b.remind);
      if (br) for (const occ of serverOccurrences(br, Date.now())) push({ key: `block:${blockId}|${occ.date}|${br.rm}`, date: occ.date, rm: br.rm, txt: br.txt || title, title, pageId, blockId, force: br.force === true, action: br.action || null });
      walkStrings(b, (s) => {
        if (!s.includes('<time')) return;
        const re = /<time[^>]*data-date="([^"]+)"[^>]*>/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(s))) {
          if (/data-trigger=/.test(m[0])) continue;
          const rmAttr = /data-remind="([^"]*)"/.exec(m[0]);
          if (!rmAttr) continue; // client only reminds chips carrying data-remind
          if (rmAttr[1] && !(rmAttr[1] in RM_MIN)) continue;
          if (!parseRemindDate(m[1])) continue;
          const rm = rmAttr[1] || '0';
          const txt = (/data-txt="([^"]*)"/.exec(m[0])?.[1] || '').slice(0, 200);
          const date = m[1];
          const force = /data-force="1"/.test(m[0]);
          const ak = /data-act-kind="([^"]*)"/.exec(m[0])?.[1] || '', av = /data-act-val="([^"]*)"/.exec(m[0])?.[1] || '', al = /data-act-label="([^"]*)"/.exec(m[0])?.[1] || '';
          const dec = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
          const action = ['call', 'email', 'app'].includes(ak) && av ? { kind: ak, value: dec(av).slice(0, 200), ...(al ? { label: dec(al).slice(0, 60) } : {}) } : null;
          push({ key: `chip:${pageId}:${date}:${rm}:${txt}`, date, rm, txt: txt || title, title, pageId, blockId, force, action });
        }
      }, new Set());
    }
    for (const kids of [b.children, b.blocks]) if (Array.isArray(kids)) for (const k of kids) visitBlock(k);
  };
  if (Array.isArray(data.blocks)) for (const b of data.blocks) visitBlock(b);
  return out;
}
let pushTickRunning = false;
let pushTimer: ReturnType<typeof setInterval> | null = null;
let pushKick: ReturnType<typeof setTimeout> | null = null;
async function tickPushReminders() {
  if (pushTickRunning || !fcmEnabled) return;
  pushTickRunning = true;
  try {
    const tokens: any[] = await PushToken.find({}).lean();
    if (!tokens.length) return;
    const pages: any[] = await PageModel.find({ state: 'live' }).lean();
    // Archived roots flag only the root; descendants follow the parent chain (per doc).
    const byDoc = new Map<string, any[]>();
    for (const p of pages) { const arr = byDoc.get(p.docId) || []; arr.push(p); byDoc.set(p.docId, arr); }
    const rems: Array<PushRem & { docId: string }> = [];
    for (const [docId, list] of byDoc) {
      const byId = new Map<string, any>(list.map((p: any) => [p.pageId, p.data]));
      const isArchived = (data: any): boolean => {
        let cur = data, guard = 0;
        while (isObj(cur) && guard++ < 10000) {
          if (cur.archived === true || cur.tplEdit) return true; // tplEdit working copies excluded like client tplEditIds
          const parent = typeof cur.parent === 'string' ? cur.parent : typeof cur.parentId === 'string' ? cur.parentId : null;
          if (!parent || !byId.has(parent)) return false;
          cur = byId.get(parent);
        }
        return false;
      };
      for (const p of list) {
        if (isArchived(p.data)) continue;
        for (const r of extractRemindersFromPageData(p.data, docId)) rems.push({ ...r, docId });
      }
    }
    if (!rems.length) return;
    const now = Date.now();
    let sends = 0;
    outer: for (const tok of tokens) {
      const owner = String(tok.owner || 'local');
      const offset = typeof tok.utcOffsetMin === 'number' && Number.isFinite(tok.utcOffsetMin) ? tok.utcOffsetMin : 0;
      for (const r of rems) {
        if (sends >= 200) break outer;
        const p = parseRemindDate(r.date);
        if (!p) continue;
        const atMs = Date.UTC(p.y, p.mo - 1, p.d, p.h ?? 9, p.mi ?? 0) - offset * 60000 - (RM_MIN[r.rm] ?? 0) * 60000;
        if (!(now - 600000 <= atMs && atMs <= now)) continue;
        const claimId = sha256Str(`${owner}|${r.docId}|${r.key}|${sha256Str(String(tok.token))}`); // Key carries the occurrence date: stable across text edits and offset/DST re-registration inside the send window
        try { await PushSent.create({ _id: claimId, createdAt: new Date() }); } catch { continue; }
        sends++;
        const res = await sendPush(String(tok.token), { title: r.title || 'Offidia', body: r.txt || r.title || 'Reminder', data: { pageId: r.pageId, blockId: r.blockId, docId: r.docId, key: r.key, ...(r.force ? { force: '1' } : {}), ...(r.action ? { actionKind: r.action.kind, actionValue: r.action.value, ...(r.action.label ? { actionLabel: r.action.label } : {}) } : {}) } });
        if (!res.ok) await PushSent.deleteOne({ _id: claimId }).catch(() => {});
      }
    }
  } catch { /* scheduler tick must never crash the server */ } finally { pushTickRunning = false; }
}
function startPushScheduler() {
  if (pushTimer) return;
  const run = () => { tickPushReminders().catch(() => {}); };
  pushKick = setTimeout(run, 5000);
  pushKick.unref?.();
  pushTimer = setInterval(run, 60000);
  pushTimer.unref?.();
}
function stopPushScheduler() {
  if (pushKick) { clearTimeout(pushKick); pushKick = null; }
  if (pushTimer) { clearInterval(pushTimer); pushTimer = null; }
}

const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let certCache: { exp: number; keys: Map<string, KeyObject> } | null = null;
let certPending: Promise<Map<string, KeyObject>> | null = null;
let certForcedAt = 0;
async function fetchCerts(force = false): Promise<Map<string, KeyObject>> {
  if (!force && certCache && Date.now() < certCache.exp) return certCache.keys;
  if (certPending) return certPending;
  certPending = (async () => {
    const res = await fetch(CERTS_URL, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error('Google cert fetch failed: ' + res.status);
    const j: any = await res.json();
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 3600);
    const keys = new Map<string, KeyObject>();
    for (const [kid, pem] of Object.entries(j)) keys.set(kid, new X509Certificate(pem as string).publicKey);
    certCache = { keys, exp: Date.now() + Math.max(60, maxAge - 30) * 1000 };
    return keys;
  })().finally(() => { certPending = null; });
  return certPending;
}
async function verifyIdToken(token: string): Promise<{ email: string; verified: boolean } | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const hdr = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    if (hdr.alg !== 'RS256' || typeof hdr.kid !== 'string' || !hdr.kid) return null;
    let keys: Map<string, KeyObject>;
    try { keys = await fetchCerts(); } catch { if (!certCache || Date.now() >= certCache.exp) return null; keys = certCache.keys; }
    let key = keys.get(hdr.kid);
    if (!key) {
      if (Date.now() - certForcedAt < 60000) return null;
      certForcedAt = Date.now();
      try { keys = await fetchCerts(true); } catch { return null; }
      key = keys.get(hdr.kid);
      if (!key) return null;
    }
    if (!cryptoVerify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), { key, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(parts[2], 'base64url'))) return null;
    const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    const now = Date.now();
    if (c.iss !== 'https://securetoken.google.com/' + FIREBASE_PROJECT_ID || c.aud !== FIREBASE_PROJECT_ID) return null;
    if (!c.exp || c.exp * 1000 <= now || !c.iat || c.iat * 1000 > now) return null;
    if (typeof c.sub !== 'string' || !c.sub || typeof c.email !== 'string' || !c.email) return null;
    return { email: c.email.trim().toLowerCase(), verified: c.email_verified === true };
  } catch { return null; }
}

async function gridfsHas(hash: string): Promise<boolean> {
  const f = await db!.collection('assets.files').findOne({ filename: hash }, { projection: { _id: 1 } });
  return !!f;
}
async function gridfsPut(hash: string, buf: Buffer): Promise<void> {
  if (await gridfsHas(hash)) return;
  await new Promise<void>((resolve, reject) => {
    const ws = bucket.openUploadStream(hash, { contentType: 'application/octet-stream' });
    ws.on('error', reject);
    ws.on('finish', () => resolve());
    ws.end(buf);
  });
}
// New blobs go to R2; GridFS stays the read fallback for everything stored before R2 existed.
// A failed R2 write falls back to GridFS, so an upload is never lost to a storage outage.
// true = stored, false = absent, null = R2 inconclusive and not in GridFS (caller decides from AssetMeta).
// The upload route must treat null as "store it"; the page-save check may accept it, since AssetMeta already proved the upload.
async function assetHas(hash: string): Promise<boolean | null> {
  if (!r2Enabled) return gridfsHas(hash);
  const r2 = await r2Has(hash).catch(() => null);
  if (r2 === true) return true;
  if (await gridfsHas(hash)) return true;
  return r2 === null ? null : false;
}
const USAGE_TTL_MS = 60 * 60 * 1000;
async function storageUsage(): Promise<{ bytes: number; objects: number }> {
  const doc: any = await StorageUsage.findById('r2').lean();
  if (doc && Date.now() - new Date(doc.updatedAt).getTime() < USAGE_TTL_MS) return { bytes: doc.bytes || 0, objects: doc.objects || 0 };
  try {
    const u = await r2ListUsage();
    await StorageUsage.findByIdAndUpdate('r2', { $set: { bytes: u.bytes, objects: u.objects, updatedAt: new Date() } }, { upsert: true }).lean();
    return u;
  } catch (e) {
    if (doc) return { bytes: doc.bytes || 0, objects: doc.objects || 0 }; // stale counter beats a blank card
    throw e;
  }
}
if (r2Enabled) StorageUsage.findById('r2').lean().then((d) => { if (!d) return storageUsage(); }).catch((e) => console.error('storage usage seed failed:', String(e).slice(0, 200)));
async function assetPut(hash: string, buf: Buffer, mime: string, opts?: { skipHeadCheck?: boolean; alreadyCounted?: boolean }): Promise<void> {
  if (r2Enabled) {
    try {
      if (await r2Put(hash, buf, mime, opts) && !opts?.alreadyCounted) await StorageUsage.findByIdAndUpdate('r2', { $inc: { bytes: buf.length, objects: 1 }, $set: { updatedAt: new Date() } }, { upsert: true }).lean().catch(() => {}); // alreadyCounted: HEAD was inconclusive, the object may pre-exist; the hourly reconcile recounts
      return;
    }
    catch (e) { console.error('r2 put failed, falling back to GridFS:', String(e).slice(0, 300)); }
  }
  await gridfsPut(hash, buf);
}
async function uploadDataUrl(dataUrl: string): Promise<{ hash: string; mime: string } | null> {
  const comma = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || comma < 0) return null;
  const mime = dataUrl.slice(5, comma).split(';')[0] || 'application/octet-stream';
  const buf = Buffer.from(dataUrl.slice(comma + 1), 'base64');
  const hash = sha256(buf);
  await assetPut(hash, buf, mime);
  await AssetMeta.findByIdAndUpdate(hash, { $set: { mime, size: buf.length } }, { upsert: true }).lean();
  return { hash, mime };
}

function histStub(v: Record<string, any>) {
  return {
    id: v._id, page: v.pageId, at: v.at, kind: v.kind, title: v.title || '', icon: v.icon || '',
    nBlocks: v.nBlocks ?? (Array.isArray(v.snapshot?.blocks) ? v.snapshot.blocks.length : 0),
    bytes: v.bytes ?? 0, histHash: v.histHash || '',
    ...(v.props ? { props: v.props } : {}),
    ...(v.kind === 'conflict' ? { conflict: true } : {}),
  };
}
async function snapshotConflict(docId: string, pageId: string, data: any): Promise<void> {
  const snapId = `conflict-${pageId}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const at = new Date().toISOString();
  await VersionModel.create({
    _id: snapId, docId, pageId, at, kind: 'conflict',
    title: data?.title || '', icon: data?.icon || '',
    nBlocks: Array.isArray(data?.blocks) ? data.blocks.length : 0,
    bytes: JSON.stringify(data || {}).length, pinned: true,
    snapshot: { id: snapId, page: pageId, at, kind: 'conflict', title: data?.title || '', icon: data?.icon || '', blocks: data?.blocks || [], ...(data?.props ? { props: data.props } : {}) },
  });
}
async function snapshotMetaConflict(docId: string, doc: any): Promise<void> {
  const snapId = `conflict-__doc__-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const at = new Date().toISOString();
  const meta = { title: doc.title, icon: doc.icon, home: doc.home, modified: doc.modified, trashDays: doc.trashDays, people: doc.people, emojis: doc.emojis, trashEntries: doc.trashEntries, templatesEntries: doc.templatesEntries, assetsManifest: doc.assetsManifest };
  await VersionModel.create({
    _id: snapId, docId, pageId: '__doc__', at, kind: 'conflict', title: doc.title || '', icon: doc.icon || '',
    nBlocks: 0, bytes: JSON.stringify(meta).length, pinned: true,
    snapshot: { id: snapId, page: '__doc__', at, kind: 'conflict', title: doc.title || '', icon: doc.icon || '', blocks: [], meta },
  });
}
async function trimVersions(docId: string, pageId: string): Promise<void> {
  const delOldestAuto = async (n: number) => {
    if (n <= 0) return;
    const deletable = await VersionModel.find({ docId, pageId, kind: 'auto', pinned: { $ne: true } }).sort({ createdAt: 1 }).limit(n).select('_id').lean();
    if (deletable.length) await VersionModel.deleteMany({ _id: { $in: deletable.map((d: any) => d._id) } });
  };
  const total = await VersionModel.countDocuments({ docId, pageId });
  await delOldestAuto(total - 50);
  const pinned = await VersionModel.countDocuments({ docId, pageId, pinned: true });
  if (pinned > 50) {
    const excessPinned = await VersionModel.find({ docId, pageId, pinned: true }).sort({ createdAt: 1 }).limit(pinned - 50).select('_id').lean();
    if (excessPinned.length) await VersionModel.deleteMany({ _id: { $in: excessPinned.map((d: any) => d._id) } });
  }
  const PAGE_BYTES = 1.5e6;
  for (;;) {
    const rows = await VersionModel.find({ docId, pageId, pinned: { $ne: true } }).select('bytes kind').lean();
    const bytes = rows.reduce((t: number, r: any) => t + (r.bytes || 0), 0);
    if (bytes <= PAGE_BYTES) break;
    const before = rows.length;
    await delOldestAuto(1);
    const after = await VersionModel.countDocuments({ docId, pageId, pinned: { $ne: true } });
    if (after >= before) break;
  }
}

async function bumpDocRev(docId: string): Promise<number> {
  const d = await DocumentModel.findByIdAndUpdate(docId, { $inc: { rev: 1 }, $set: { modified: new Date().toISOString() } }, { returnDocument: 'after' }).lean();
  return d?.rev ?? 0;
}

// SSE fan-out is in-process (single instance): shortcut — multi-instance needs an external bus/change stream.
const docSubscribers = new Map<string, Set<ReadableStreamDefaultController>>();
const sseEnc = new TextEncoder();
function emitDocRev(docId: string, rev: number) {
  const subs = docSubscribers.get(docId);
  if (!subs?.size) return;
  const msg = sseEnc.encode(`event: rev\ndata: ${JSON.stringify({ rev })}\n\n`);
  for (const c of [...subs]) { try { c.enqueue(msg); } catch { subs.delete(c); } }
  if (!subs.size && docSubscribers.get(docId) === subs) docSubscribers.delete(docId);
}

// OTA channels (mobile + desktop): cached manifest + push fan-out per channel. Rebuild/redeploy swaps
// www/mobile/ota.json or www/desktop/ota.json; watch + 60s poll pick it up without a restart and
// broadcast `event: version` (clients also poll the channel manifest).
type OtaChannel = { label: string; manifestPath: string; bundlePath: string; bundleUrl: string; subs: Set<ReadableStreamDefaultController>; manifest: any; key: string; watchTimer: ReturnType<typeof setTimeout> | null; pollTimer: ReturnType<typeof setInterval> | null };
function makeOtaChannel(label: string, manifestPath: string, bundlePath: string, bundleUrl: string): OtaChannel {
  return { label, manifestPath, bundlePath, bundleUrl, subs: new Set(), manifest: null, key: '', watchTimer: null, pollTimer: null };
}
const appCh = makeOtaChannel('No mobile build published', OTA_MANIFEST_PATH, OTA_BUNDLE_PATH, '/api/app/bundle');
const deskCh = makeOtaChannel('No desktop build published', DESKTOP_OTA_MANIFEST_PATH, DESKTOP_OTA_BUNDLE_PATH, '/api/desktop/bundle');
const webCh = makeOtaChannel('No web build published', WEB_OTA_MANIFEST_PATH, HTML_PATH, '/');
function readOtaManifest(ch: OtaChannel): any {
  try {
    const j = JSON.parse(readFileSync(ch.manifestPath, 'utf8'));
    if (!j || typeof j.version !== 'string' || !/^[0-9a-f]{64}$/i.test(String(j.sha256 || ''))) return null;
    return { version: j.version, build: String(j.build || ''), sha256: String(j.sha256).toLowerCase(), bytes: Number(j.bytes) || 0, url: ch.bundleUrl, minNative: String(j.minNative || ''), minDesktopShell: String(j.minDesktopShell || ''), notes: String(j.notes || '').slice(0, 2000), force: j.force === true };
  } catch { return null; }
}
function emitOtaVersion(ch: OtaChannel) {
  if (!ch.manifest || !ch.subs.size) return;
  const msg = sseEnc.encode(`event: version\ndata: ${JSON.stringify({ version: ch.manifest.version, build: ch.manifest.build })}\n\n`);
  for (const c of [...ch.subs]) { try { c.enqueue(msg); } catch { ch.subs.delete(c); } }
}
function refreshOtaManifest(ch: OtaChannel): void {
  const next = readOtaManifest(ch);
  const key = next ? next.version + '|' + next.build + '|' + next.sha256 : '';
  if (key === ch.key) return;
  ch.manifest = next; ch.key = key;
  emitOtaVersion(ch);
}
function startOtaWatchCh(ch: OtaChannel): void {
  refreshOtaManifest(ch);
  try {
    watch(ch.manifestPath.slice(0, ch.manifestPath.lastIndexOf('/') + 1), { persistent: false }, () => { // Watch the manifest's own directory (env override respected)
      if (ch.watchTimer) clearTimeout(ch.watchTimer);
      ch.watchTimer = setTimeout(() => refreshOtaManifest(ch), 250);
    });
  } catch { /* Directory absent until the first OTA build: the poll below picks the manifest up when it appears */ }
  ch.pollTimer = setInterval(() => refreshOtaManifest(ch), 60000);
  ch.pollTimer.unref?.();
}

async function assembleDoc(docId: string) {
  const doc = await DocumentModel.findById(docId).lean();
  if (!doc) return null;
  const pages = await PageModel.find({ docId }).sort({ pos: 1, _id: 1 }).lean();
  const pageRevs: Record<string, number> = {};
  for (const p of pages) pageRevs[p.pageId] = p.pageRev;
  // Reconcile state drift from the old client page-hash skip bug (state-only changes were never PUT):
  // a meta trash/template entry claims its root subtree even if records are still live; trash/template
  // records whose entry no longer exists go back to live. Persisted (without pageRev bump — metadata
  // repair, assembled clients rebuild baselines from this output) so purging an entry cannot resurrect pages.
  const trashMeta: any[] = doc.trashEntries || [];
  const tplMeta: any[] = doc.templatesEntries || [];
  const trashIds = new Set(trashMeta.map((e: any) => e.id));
  const tplIds = new Set(tplMeta.map((e: any) => e.id));
  const kids = new Map<string, string[]>();
  for (const p of pages as any[]) { const par = p.data?.parent; if (par) kids.set(par, [...(kids.get(par) || []), p.pageId]); }
  const claimed = new Map<string, string>(); // pageId -> meta entry id
  const claimedState = new Map<string, string>(); // pageId -> 'trash' | 'template'
  const claimSubtrees = (entries: any[], state: string) => {
    for (const e of entries) {
      if (!e.root) continue;
      const stack = [e.root], seen = new Set<string>();
      while (stack.length) {
        const id = stack.pop() as string;
        if (seen.has(id)) continue;
        seen.add(id);
        if (!claimed.has(id)) { claimed.set(id, e.id); claimedState.set(id, state); }
        for (const k of kids.get(id) || []) stack.push(k);
      }
    }
  };
  claimSubtrees(trashMeta, 'trash');
  claimSubtrees(tplMeta, 'template');
  const targetOf = (p: any): { state: string; trashId: string | null } => {
    if (claimed.has(p.pageId)) return { state: claimedState.get(p.pageId) as string, trashId: claimed.get(p.pageId) as string };
    if (p.state === 'trash' && trashIds.has(p.trashId)) return { state: 'trash', trashId: p.trashId };
    if (p.state === 'template' && tplIds.has(p.trashId)) return { state: 'template', trashId: p.trashId };
    return { state: 'live', trashId: null };
  };
  const live: unknown[] = [];
  const entryPages = new Map<string, any[]>(); // `${state}|${trashId}` -> records in pages order
  const persist = new Map<string, string[]>(); // `${state}|${trashId}` -> pageIds whose stored state differs
  for (const p of pages as any[]) {
    const t = targetOf(p);
    if (t.state === 'live') live.push(p.data);
    else { const k = `${t.state}|${t.trashId}`; entryPages.set(k, [...(entryPages.get(k) || []), p]); }
    if (p.state !== t.state || (p.trashId || null) !== t.trashId) { const k = `${t.state}|${t.trashId}`; persist.set(k, [...(persist.get(k) || []), p.pageId]); }
  }
  try {
    for (const [k, ids] of persist) { const [state, trashId] = k.split('|'); await PageModel.updateMany({ docId, pageId: { $in: ids } }, { $set: { state, trashId: trashId || null } }); }
  } catch { /* Repair retries on the next assembly */ }
  const entryList = (meta: any[], state: string) => meta.map((e: any) => {
    const recs = entryPages.get(`${state}|${e.id}`) || [];
    const rootRec = recs.find((r: any) => r.pageId === e.root);
    const ordered = rootRec ? [rootRec, ...recs.filter((r: any) => r !== rootRec)] : recs;
    return { e, ps: ordered.map((r: any) => r.data) };
  }).filter(({ ps }: any) => ps.length).map(({ e, ps }: any) => ({ ...e, pages: ps }));
  const trashEntries = entryList(trashMeta, 'trash');
  const tplEntries = entryList(tplMeta, 'template');
  const versions = await VersionModel.find({ docId }).sort({ at: 1, createdAt: 1 }).lean();
  const out: Record<string, unknown> = {
    format: doc.format || 'offidia/notes',
    version: doc.version ?? 1,
    docId: doc._id,
    title: doc.title || '',
    ...(doc.icon ? { icon: doc.icon } : {}),
    home: doc.home,
    modified: doc.modified,
    pages: live,
    assets: {},
  };
  if (doc.people?.length) out.people = doc.people;
  if (doc.emojis?.length) out.emojis = doc.emojis;
  if (doc.trashDays != null) out.trashDays = doc.trashDays;
  if (trashEntries.length) out.trash = trashEntries;
  if (tplEntries.length) out.templates = tplEntries;
  if (versions.length) out.history = versions.map(histStub);
  return { rev: doc.rev, pageRevs, doc: out, assetsManifest: doc.assetsManifest || {} };
}

async function importDocument(docId: string, raw: unknown) {
  if (!isObj(raw)) fail(400, 'VALIDATION_ERROR', 'doc must be an object');
  const doc: any = raw;
  if (typeof doc.docId !== 'string' || !doc.docId) fail(400, 'VALIDATION_ERROR', 'doc.docId is required');
  if (doc.docId !== docId) fail(400, 'VALIDATION_ERROR', 'docId mismatch');
  const pages: any[] = Array.isArray(doc.pages) ? doc.pages : [];
  const manifest: Record<string, string> = { ...(doc.assetsManifest || {}) };
  if (isObj(doc.assets)) {
    for (const [key, val] of Object.entries(doc.assets)) {
      if (typeof val !== 'string') continue;
      const up = await uploadDataUrl(val);
      if (up) manifest[key] = up.hash;
    }
  }
  const existing = await DocumentModel.findById(docId).select('rev').lean();
  const docSet = {
    format: doc.format, version: doc.version, title: doc.title, icon: doc.icon, home: doc.home,
    modified: doc.modified || new Date().toISOString(),
    trashDays: doc.trashDays ?? undefined, people: doc.people, emojis: doc.emojis,
    trashEntries: (doc.trash || []).map(({ pages: _p, ...e }: any) => e),
    templatesEntries: (doc.templates || []).map(({ pages: _p, ...e }: any) => e),
    assetsManifest: manifest,
  };
  if (existing) {
    await DocumentModel.findByIdAndUpdate(docId, { $set: docSet, $inc: { rev: 1 } }).lean();
  } else {
    await DocumentModel.findByIdAndUpdate(docId, { $set: docSet, $setOnInsert: { rev: 1 } }, { upsert: true }).lean();
  }
  const upsertPage = async (page: any, state: string, trashId: string | null, pos: number) => {
    if (!isObj(page) || typeof page.id !== 'string') return;
    const key = pageKey(docId, page.id);
    const r = await PageModel.updateOne({ _id: key }, { $set: { docId, pageId: page.id, state, trashId, pos, data: page }, $inc: { pageRev: 1 } }).lean();
    if (!r.matchedCount) {
      await PageModel.create({ _id: key, docId, pageId: page.id, state, trashId, pos, pageRev: 1, data: page });
    }
  };
  let pos = 0;
  for (const p of pages) await upsertPage(p, 'live', null, pos++);
  for (const e of doc.trash || []) for (const p of e.pages || []) await upsertPage(p, 'trash', e.id, pos++);
  for (const e of doc.templates || []) for (const p of e.pages || []) await upsertPage(p, 'template', e.id, pos++);
  if (Array.isArray(doc.history)) {
    for (const s of doc.history) {
      if (!isObj(s) || typeof s.id !== 'string' || typeof s.page !== 'string') continue;
      const snapshot = { id: s.id, page: s.page, at: s.at, kind: s.kind, title: s.title || '', icon: s.icon || '', blocks: s.blocks || [], ...(s.props ? { props: s.props } : {}) };
      await VersionModel.findByIdAndUpdate(s.id, {
        $set: {
          docId, pageId: s.page, at: s.at, kind: s.kind || 'auto', title: s.title || '', icon: s.icon || '',
          nBlocks: Array.isArray(s.blocks) ? s.blocks.length : 0,
          bytes: JSON.stringify(snapshot).length, histHash: s.histHash || '', props: s.props,
          snapshot,
        },
      }, { upsert: true }).lean();
    }
  }
  const assembled = await assembleDoc(docId);
  emitDocRev(docId, assembled?.rev ?? 1); // after every upsert: rev is only a hint, clients refetch
  return { rev: assembled?.rev ?? 1 };
}

const APP_ORIGIN = 'https://localhost'; // Capacitor Android app origin: a cross-origin caller of /api (Bearer auth, no cookies)
const DESKTOP_ORIGIN = process.env.OFFIDIA_DESKTOP_ORIGIN === '' ? '' : (process.env.OFFIDIA_DESKTOP_ORIGIN || 'http://localhost:17321'); // Tauri desktop shell origin (fixed localhost port keeps one persistent storage origin). Explicit '' disables.
const ALLOWED_ORIGINS = new Set([APP_ORIGIN, ...(DESKTOP_ORIGIN ? [DESKTOP_ORIGIN] : [])]);
const corsFor = (request: Request): Record<string, string> => {
  const origin = request.headers.get('origin') || '';
  return ALLOWED_ORIGINS.has(origin) ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {};
};
const ifNoneMatch = (hdr: string | null, etag: string): boolean => {
  if (!hdr) return false;
  const norm = (s: string) => s.trim().replace(/^W\//, '');
  const target = norm(etag);
  return hdr.split(',').some((p) => p.trim() === '*' || norm(p) === target);
};
type HtmlCacheEntry = { key: string; etag: string; raw: Buffer; gz: Buffer; br: Buffer | null };
const htmlCache = new Map<string, HtmlCacheEntry>();
function compressedHtmlResponse(filePath: string, request: Request, cacheControl: string): Response {
  const st = statSync(filePath);
  const key = `${st.mtimeMs}:${st.size}`;
  let entry = htmlCache.get(filePath);
  if (!entry || entry.key !== key) {
    const raw = readFileSync(filePath);
    const gzPath = filePath + '.gz';
    const brPath = filePath + '.br';
    const gz = (existsSync(gzPath) && statSync(gzPath).mtimeMs >= st.mtimeMs) ? readFileSync(gzPath) : Buffer.from(Bun.gzipSync(raw));
    const br = (existsSync(brPath) && statSync(brPath).mtimeMs >= st.mtimeMs) ? readFileSync(brPath) : null;
    const etag = `W/"${createHash('sha256').update(raw).digest('hex').slice(0, 16)}"`;
    entry = { key, etag, raw, gz, br };
    htmlCache.set(filePath, entry);
  }
  const baseHeaders: Record<string, string> = { etag: entry.etag, 'cache-control': cacheControl, vary: 'Accept-Encoding' };
  if (ifNoneMatch(request.headers.get('if-none-match'), entry.etag)) {
    return new Response(null, { status: 304, headers: baseHeaders });
  }
  const ae = (request.headers.get('accept-encoding') || '').toLowerCase();
  if (ae.includes('br') && entry.br) {
    return new Response(entry.br, { headers: { ...baseHeaders, 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'br' } });
  }
  if (ae.includes('gzip')) {
    return new Response(entry.gz, { headers: { ...baseHeaders, 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'gzip' } });
  }
  return new Response(entry.raw, { headers: { ...baseHeaders, 'content-type': 'text/html; charset=utf-8' } });
}
function otaManifestHandler(ch: OtaChannel, request: Request) {
  if (!ch.manifest) fail(503, 'OTA_UNAVAILABLE', ch.label);
  const etag = `"${ch.key.replace(/[^A-Za-z0-9._-]/g, '_')}"`;
  if (ifNoneMatch(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers: { ...corsFor(request), etag, 'cache-control': 'no-cache' } });
  }
  return new Response(JSON.stringify(ch.manifest), { headers: { ...corsFor(request), 'content-type': 'application/json; charset=utf-8', etag, 'cache-control': 'no-cache' } });
}
function otaBundleHandler(ch: OtaChannel, request: Request) {
  if (!existsSync(ch.bundlePath)) fail(404, 'NOT_FOUND', ch.label);
  return compressedHtmlResponse(ch.bundlePath, request, 'no-store');
}
function otaEventsHandler(ch: OtaChannel, request: Request) {
  if (ch.subs.size >= 64) return new Response(JSON.stringify({ error: { code: 'TOO_MANY_SUBSCRIBERS', message: 'Too many live connections' } }), { status: 429, headers: { 'content-type': 'application/json', ...corsFor(request), ...COOP } });
  let ctl: ReadableStreamDefaultController | null = null;
  let hb: ReturnType<typeof setInterval> | null = null;
  let alive: ReturnType<typeof setTimeout> | null = null;
  const done = () => {
    if (hb) clearInterval(hb);
    if (alive) clearTimeout(alive);
    hb = alive = null;
    if (ctl) ch.subs.delete(ctl);
    ctl = null;
  };
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      ctl = c;
      ch.subs.add(c);
      try { c.enqueue(sseEnc.encode(`event: hello\ndata: ${JSON.stringify({ version: ch.manifest?.version || null, build: ch.manifest?.build || '' })}\n\n`)); } catch { done(); return; }
      hb = setInterval(() => { try { c.enqueue(sseEnc.encode(':hb\n\n')); } catch { done(); } }, 25000);
      alive = setTimeout(() => { try { c.close(); } catch { /* closed */ } done(); }, 4 * 60 * 1000); // max stream age: client reconnects with a fresh token
    },
    cancel() { done(); },
  });
  request.signal.addEventListener('abort', () => { try { ctl?.close(); } catch { /* closed */ } done(); });
  return new Response(stream, { headers: { ...corsFor(request), 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' } });
}
const COOP = { 'cross-origin-opener-policy': 'same-origin-allow-popups' }; // error/early returns bypass mapResponse, so they spread COOP explicitly

const app = new Elysia()
  // COOP allow-popups on every response: Firebase sign-in popup polls window.closed; default COOP severs opener (same fix as serve.mjs proxy).
  .mapResponse(({ request, response, set }) => {
    const coop = { 'cross-origin-opener-policy': 'same-origin-allow-popups' };
    const cors = request && new URL(request.url).pathname.startsWith('/api/') ? corsFor(request) : {};
    if (response instanceof Response) {
      const headers = new Headers(response.headers);
      for (const [k, v] of Object.entries(coop)) headers.set(k, v);
      for (const [k, v] of Object.entries(cors)) headers.set(k, v);
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    Object.assign(set.headers, coop, cors);
    return response;
  })
  // Object returns are serialized after onAfterHandle, so their CORS headers are set here too (cross-origin health/list responses came back headerless and the browser blocked the app's boot probe)
  .onAfterHandle(({ request, set, response }) => {
    if (response instanceof Response) return response;
    const cors = corsFor(request);
    if (!Object.keys(cors).length || !new URL(request.url).pathname.startsWith('/api/')) return response;
    Object.assign(set.headers, cors);
    return response;
  })
  .onError(({ error, code, request }) => {
    if (error instanceof HttpError) return new Response(JSON.stringify({ error: { code: error.code, message: error.message } }), { status: error.status, headers: { 'content-type': 'application/json', ...corsFor(request), ...COOP } });
    if (code === 'VALIDATION') return new Response(JSON.stringify({ error: { code: 'VALIDATION_ERROR', message: 'Invalid request' } }), { status: 400, headers: { 'content-type': 'application/json', ...corsFor(request), ...COOP } });
    if (code === 'NOT_FOUND') return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }), { status: 404, headers: { 'content-type': 'application/json', ...corsFor(request), ...COOP } });
    console.error('offidia server error', error);
    return new Response(JSON.stringify({ error: { code: 'INTERNAL', message: 'Internal error' } }), { status: 500, headers: { 'content-type': 'application/json', ...corsFor(request), ...COOP } });
  })
  .onRequest(async ({ request, set }) => {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return;
    if (url.pathname === '/api/health') return;
    if (request.method === 'POST' && url.pathname === '/api/alexa') return; // Alexa Custom Skill webhook: verified by Alexa request signature in handler
    if (request.method === 'OPTIONS' && ALLOWED_ORIGINS.has(request.headers.get('origin') || '')) {
      return new Response(null, { status: 204, headers: { ...corsFor(request), ...COOP, 'access-control-allow-methods': 'GET,PUT,POST,DELETE,OPTIONS', 'access-control-allow-headers': 'Authorization, Content-Type, If-None-Match', 'access-control-max-age': '86400' } });
    }
    if (request.method === 'PUT' && /^\/api\/docs\/[^/]+\/pages\/[^/]+$/.test(url.pathname)) {
      const len = Number(request.headers.get('content-length') || 0);
      if (len > PAGE_MAX_BYTES + 1024 * 1024) {
        set.status = 413;
        return new Response(JSON.stringify({ error: { code: 'TOO_LARGE', message: 'Page too large' } }), { status: 413, headers: { 'content-type': 'application/json', ...corsFor(request), ...COOP } });
      }
    }
    const assetMatch = request.method === 'GET' ? url.pathname.match(/^\/api\/assets\/([0-9a-f]{64})$/) : null;
    const presigned = assetMatch ? assetDownloadOk(assetMatch[1], Number(url.searchParams.get('exp') || 0), url.searchParams.get('sig') || '') : false;
    if (url.pathname === '/api/asr/meta' || url.pathname === '/api/asr/gemini') { // WS upgrade: browser WS cannot send Authorization; short-lived single-use ticket replaces it
      const origin = request.headers.get('origin') || '';
      if (origin && !ALLOWED_ORIGINS.has(origin) && new URL(origin).host !== url.host) return new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Forbidden origin' } }), { status: 403, headers: { 'content-type': 'application/json', ...corsFor(request), ...COOP } });
      if (!peekAsrTicket(url.searchParams.get('ticket') || '')) return new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }), { status: 401, headers: { 'content-type': 'application/json', connection: 'close', ...COOP } }); // connection:close so a browser WS reject fires close at once
      return;
    }
    const readGiven = READ_TOKEN_ENV && (request.method === 'GET' || request.method === 'HEAD') && !url.pathname.startsWith('/api/asr/') ? (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') : '';
    const readOk = !!readGiven && timingSafeEqual(createHash('sha256').update(readGiven).digest(), createHash('sha256').update(READ_TOKEN_ENV).digest());
    if (readOk) ownerByRequest.set(request, 'mcp-read');
    if (AUTH_MODE === 'firebase' && !presigned && !readOk) {
      const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      const verified = given ? await verifyIdToken(given) : null;
      if (!verified || !verified.verified) {
        set.status = 401;
        return new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }), { status: 401, headers: { 'content-type': 'application/json', ...corsFor(request), ...COOP } });
      }
      if (!ALLOWED_EMAILS.has(verified.email)) {
        set.status = 403;
        return new Response(JSON.stringify({ error: { code: 'EMAIL_NOT_ALLOWED', message: 'This Google account is not allowed' } }), { status: 403, headers: { 'content-type': 'application/json', ...corsFor(request), ...COOP } });
      }
      ownerByRequest.set(request, verified.email);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const origin = request.headers.get('origin');
      if (origin) {
        try {
          if (!ALLOWED_ORIGINS.has(origin) && new URL(origin).host !== url.host) {
            set.status = 403;
            return new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Forbidden origin' } }), { status: 403, headers: { 'content-type': 'application/json', ...corsFor(request), ...COOP } });
          }
        } catch { /* malformed origin: ignore */ }
      }
    }
  })
  // Alexa webhook needs the exact raw body for Signature-256 verification before Elysia parses JSON.
  .onParse((request) => {
    try {
      const url = new URL(request.url);
      if (request.method === 'POST' && url.pathname === '/api/alexa') return request.text();
    } catch { /* ignore */ }
  })
  .get('/favicon.ico', () => new Response(null, { status: 204 }))
  .get('/health', () => ({ ok: true }))
  .get('/api/health', () => ({ ok: true, auth: AUTH_MODE === 'firebase', mode: AUTH_MODE, service: 'offidia' }))
  .get('/', ({ request }: any) => compressedHtmlResponse(HTML_PATH, request, 'no-cache'))
  .get('/login', ({ request }: any) => compressedHtmlResponse(HTML_PATH, request, 'no-cache')) // Boot at /login renders only the Google sign-in gate (boot.js), then redirects to /
  .get('/offidia.html', ({ request }: any) => compressedHtmlResponse(HTML_PATH, request, 'no-cache'))
  .get('/login/', ({ request }: any) => compressedHtmlResponse(HTML_PATH, request, 'no-cache'))
  .get('/agent-native', ({ request }: any) => compressedHtmlResponse(WEB_HTML_PATH, request, 'no-cache'))
  .get('/agent-native/', ({ request }: any) => compressedHtmlResponse(WEB_HTML_PATH, request, 'no-cache'))
  .get('/manifest.webmanifest', () => new Response(Bun.file(new URL('../../pwa/manifest.webmanifest', import.meta.url)), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=3600' } }))
  .get('/sw.js', async () => { const f = Bun.file(new URL('../../pwa/sw.js', import.meta.url)); const txt = await f.text(); const stamp = createHash('sha256').update(txt + '|' + webCh.key).digest('hex').slice(0, 12); return new Response(txt.replace(/const VERSION = '[^']*'/, `const VERSION = 'offidia-pwa-${stamp}'`), { headers: { 'content-type': 'text/javascript', 'cache-control': 'no-cache' } }); })
  .get('/icon-192.png', () => new Response(Bun.file(new URL('../../pwa/icon-192.png', import.meta.url)), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } }))
  .get('/icon-512.png', () => new Response(Bun.file(new URL('../../pwa/icon-512.png', import.meta.url)), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } }))
  .get('/icon-maskable-512.png', () => new Response(Bun.file(new URL('../../pwa/icon-maskable-512.png', import.meta.url)), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } }))
  .get('/api/docs', async () => {
    const docs = await DocumentModel.find({}).select('title icon modified rev updatedAt').sort({ updatedAt: -1 }).limit(100).lean();
    const counts = await PageModel.aggregate([
      { $match: { docId: { $in: docs.map((d: any) => d._id) }, state: 'live' } },
      { $group: { _id: '$docId', n: { $sum: 1 } } },
    ]);
    const byId = new Map(counts.map((c: any) => [c._id, c.n]));
    return { docs: docs.map((d: any) => ({ docId: d._id, title: d.title || '', icon: d.icon || '', modified: d.modified, rev: d.rev, pageCount: byId.get(d._id) ?? 0 })) };
  })
  .get('/api/docs/:id', async ({ params }: any) => {
    const out = await assembleDoc(params.id);
    if (!out) fail(404, 'NOT_FOUND', 'Document not found');
    return out;
  })
  .delete('/api/docs/:id', async ({ params }: any) => {
    if (!(await DocumentModel.exists({ _id: params.id }))) fail(404, 'NOT_FOUND', 'Document not found');
    // Delete the document first: on mid-failure an empty document is not resurrected and remaining rows stay unlisted
    await DocumentModel.findByIdAndDelete(params.id).lean();
    await PageModel.deleteMany({ docId: params.id }).lean();
    await VersionModel.deleteMany({ docId: params.id }).lean();
    await ChatModel.deleteMany({ docId: params.id }).lean();
    await DraftModel.findByIdAndDelete(params.id).lean();
    await PrefModel.findByIdAndDelete(params.id).lean();
    const docSubs = docSubscribers.get(params.id);
    if (docSubs) { for (const c of docSubs) { try { c.close(); } catch { /* closed */ } } docSubs.clear(); docSubscribers.delete(params.id); }
    return { ok: true };
  })
  .post('/api/docs/:id/import', async ({ params, body }: any) => importDocument(params.id, body.doc), {
    body: t.Object({ doc: t.Any() }),
  })
  .get('/api/docs/:id/meta-rev', async ({ params, request, set }: any) => {
    const doc = await DocumentModel.findById(params.id).select('rev modified').lean();
    if (!doc) fail(404, 'NOT_FOUND', 'Document not found');
    const etag = `"${doc.rev}"`;
    if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { etag, ...corsFor(request) } });
    set.headers = { etag };
    const pages = await PageModel.find({ docId: params.id }).select('pageId pageRev').lean();
    const pageRevs: Record<string, number> = {};
    for (const p of pages) pageRevs[p.pageId] = p.pageRev;
    return { rev: doc.rev, modified: doc.modified, pageRevs };
  })
  .get('/api/docs/:id/events', async ({ params, request }: any) => {
    const doc = await DocumentModel.findById(params.id).select('rev').lean();
    if (!doc) fail(404, 'NOT_FOUND', 'Document not found');
    let subs = docSubscribers.get(params.id);
    if (!subs) { subs = new Set(); docSubscribers.set(params.id, subs); }
    if (subs.size >= 8) return new Response(JSON.stringify({ error: { code: 'TOO_MANY_SUBSCRIBERS', message: 'Too many live connections' } }), { status: 429, headers: { 'content-type': 'application/json', ...corsFor(request), ...COOP } });
    let ctl: ReadableStreamDefaultController | null = null;
    let hb: ReturnType<typeof setInterval> | null = null;
    let alive: ReturnType<typeof setTimeout> | null = null;
    const done = () => {
      if (hb) clearInterval(hb);
      if (alive) clearTimeout(alive);
      hb = alive = null;
      if (ctl) subs.delete(ctl);
      ctl = null;
      if (!subs.size && docSubscribers.get(params.id) === subs) docSubscribers.delete(params.id);
    };
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        ctl = c;
        subs.add(c);
        try { c.enqueue(sseEnc.encode(`event: hello\ndata: ${JSON.stringify({ rev: doc.rev })}\n\n`)); } catch { done(); return; }
        hb = setInterval(() => { try { c.enqueue(sseEnc.encode(':hb\n\n')); } catch { done(); } }, 5000);
        alive = setTimeout(() => { try { c.close(); } catch { /* closed */ } done(); }, 4 * 60 * 1000); // max stream age: client reconnects with a fresh token
      },
      cancel() { done(); },
    });
    request.signal.addEventListener('abort', () => { try { ctl?.close(); } catch { /* closed */ } done(); });
    return new Response(stream, { headers: { ...corsFor(request), 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' } });
  })
  .get('/api/app/manifest', ({ request }: any) => otaManifestHandler(appCh, request))
  .get('/api/app/bundle', ({ request }: any) => otaBundleHandler(appCh, request))
  .get('/api/app/events', ({ request }: any) => otaEventsHandler(appCh, request))
  .get('/api/desktop/manifest', ({ request }: any) => otaManifestHandler(deskCh, request))
  .get('/api/desktop/bundle', ({ request }: any) => otaBundleHandler(deskCh, request))
  .get('/api/desktop/events', ({ request }: any) => otaEventsHandler(deskCh, request))
  .get('/api/web/manifest', ({ request }: any) => otaManifestHandler(webCh, request))
  .get('/api/web/events', ({ request }: any) => otaEventsHandler(webCh, request))
  .put('/api/docs/:id/meta', async ({ params, body }: any) => {
    const meta = body.meta || {};
    const setFields: Record<string, unknown> = {
      title: meta.title, icon: meta.icon, home: meta.home, modified: meta.modified || new Date().toISOString(),
      ...(meta.trashDays !== undefined ? { trashDays: meta.trashDays } : {}),
      ...(meta.people !== undefined ? { people: meta.people } : {}),
      ...(meta.emojis !== undefined ? { emojis: meta.emojis } : {}),
      ...(meta.trashEntries !== undefined ? { trashEntries: meta.trashEntries } : {}),
      ...(meta.templatesEntries !== undefined ? { templatesEntries: meta.templatesEntries } : {}),
      ...(meta.assetsManifest !== undefined ? { assetsManifest: meta.assetsManifest } : {}),
    };
    const existing: any = await DocumentModel.findById(params.id).lean();
    if (!existing) fail(404, 'NOT_FOUND', 'Document not found');
    if (body.baseRev != null) {
      const d: any = await DocumentModel.findOneAndUpdate({ _id: params.id, rev: body.baseRev }, { $set: setFields, $inc: { rev: 1 } }, { returnDocument: 'after' }).lean();
      if (d) { emitDocRev(params.id, d.rev); return { rev: d.rev, conflict: false }; }
      await snapshotMetaConflict(params.id, existing);
      const cur: any = await DocumentModel.findById(params.id).lean();
      const d2: any = await DocumentModel.findOneAndUpdate({ _id: params.id, rev: cur.rev }, { $set: setFields, $inc: { rev: 1 } }, { returnDocument: 'after' }).lean();
      if (!d2) return new Response(JSON.stringify({ error: { code: 'CONFLICT', message: 'Meta conflict' }, rev: cur.rev }), { status: 409, headers: { 'content-type': 'application/json' } });
      emitDocRev(params.id, d2.rev);
      return { rev: d2.rev, conflict: true };
    }
    const d: any = await DocumentModel.findByIdAndUpdate(params.id, { $set: setFields, $inc: { rev: 1 } }, { returnDocument: 'after' }).lean();
    emitDocRev(params.id, d.rev);
    return { rev: d.rev, conflict: false };
  }, { body: t.Object({ baseRev: t.Optional(t.Number()), meta: t.Object({}, { additionalProperties: true }) }) })
  .put('/api/docs/:id/pages/:pageId', async ({ params, body }: any) => {
    const { id: docId, pageId } = params;
    const docExists = await DocumentModel.exists({ _id: docId });
    if (!docExists) fail(404, 'NOT_FOUND', 'Document not found');
    const key = pageKey(docId, pageId);
    if (body.gone) {
      const cur: any = await PageModel.findById(key).lean();
      if (cur && body.basePageRev != null && cur.pageRev !== body.basePageRev) await snapshotConflict(docId, pageId, cur.data);
      await PageModel.findByIdAndDelete(key).lean();
      const rev = await bumpDocRev(docId);
      emitDocRev(docId, rev);
      return { pageRev: 0, rev, gone: true };
    }
    const page = body.page;
    if (!isObj(page) || page.id !== pageId) fail(400, 'VALIDATION_ERROR', 'page.id must match pageId');
    if (JSON.stringify(page).length > PAGE_MAX_BYTES) fail(413, 'TOO_LARGE', 'Page too large');
    const hashes: string[] = Array.isArray(body.assetHashes) ? body.assetHashes.filter((h: unknown) => typeof h === 'string' && HASH_RE.test(h)) : [];
    for (const h of hashes) {
      if (!(await AssetMeta.exists({ _id: h }))) fail(400, 'ASSET_MISSING', `Asset ${h} has not been uploaded`);
      if ((await assetHas(h)) === false) fail(400, 'ASSET_MISSING', `Asset ${h} has not been uploaded`); // null (R2 flaky) keeps the save alive
    }
    const state = ['live', 'trash', 'template'].includes(body.state) ? body.state : 'live';
    const base = body.basePageRev ?? 0;
    let conflict = false;
    let pageRev: number | null = null;
    for (let attempt = 0; attempt < 4 && pageRev == null; attempt++) {
      const cur: any = await PageModel.findById(key).lean();
      if (!cur) {
        try {
          const created: any = await PageModel.create({ _id: key, docId, pageId, state, trashId: body.trashId || null, pos: Date.now() % 100000000, pageRev: 1, data: page });
          pageRev = created.pageRev;
        } catch { /* concurrent create: retry as CAS */ }
      } else if (cur.pageRev === base) {
        const upd: any = await PageModel.findOneAndUpdate({ _id: key, pageRev: cur.pageRev }, { $set: { state, trashId: body.trashId || null, data: page }, $inc: { pageRev: 1 } }, { returnDocument: 'after' }).lean();
        if (upd) pageRev = upd.pageRev;
      } else {
        conflict = true;
        await snapshotConflict(docId, pageId, cur.data);
        const upd: any = await PageModel.findOneAndUpdate({ _id: key, pageRev: cur.pageRev }, { $set: { state, trashId: body.trashId || null, data: page }, $inc: { pageRev: 1 } }, { returnDocument: 'after' }).lean();
        if (upd) pageRev = upd.pageRev;
      }
    }
    if (pageRev == null) fail(409, 'CONFLICT', 'Page changed concurrently; retry');
    const rev = await bumpDocRev(docId);
    emitDocRev(docId, rev);
    return { pageRev, rev, conflict };
  }, { body: t.Object({ basePageRev: t.Optional(t.Number()), state: t.Optional(t.String()), trashId: t.Optional(t.Union([t.String(), t.Null()])), page: t.Any(), assetHashes: t.Optional(t.Array(t.String())), gone: t.Optional(t.Boolean()) }) })
  .get('/api/docs/:id/versions', async ({ params, query }: any) => {
    const filter: Record<string, unknown> = { docId: params.id };
    if (query.pageId) filter.pageId = query.pageId;
    const vs = await VersionModel.find(filter).sort({ at: 1, createdAt: 1 }).limit(500).lean();
    if (query.meta === '1') return { versions: vs.map(histStub) };
    return { versions: vs };
  })
  .post('/api/docs/:id/versions', async ({ params, body }: any) => {
    const s: any = body.snapshot;
    if (!isObj(s) || typeof s.id !== 'string' || typeof s.page !== 'string') fail(400, 'VALIDATION_ERROR', 'snapshot.id and snapshot.page are required');
    const snapshot = { id: s.id, page: s.page, at: s.at, kind: s.kind || 'auto', title: s.title || '', icon: s.icon || '', blocks: s.blocks || [], ...(s.props ? { props: s.props } : {}) };
    const existingV: any = await VersionModel.findById(s.id).lean();
    if (existingV?.pinned) return histStub(existingV);
    const v: any = await VersionModel.findByIdAndUpdate(s.id, {
      $set: {
        docId: params.id, pageId: s.page, at: s.at, kind: s.kind || 'auto', title: s.title || '', icon: s.icon || '',
        nBlocks: Array.isArray(s.blocks) ? s.blocks.length : 0, bytes: JSON.stringify(snapshot).length,
        histHash: s.histHash || '', props: s.props, snapshot,
      },
      $setOnInsert: { pinned: s.kind === 'conflict' },
    }, { upsert: true, returnDocument: 'after' }).lean();
    await trimVersions(params.id, s.page);
    return histStub(v);
  }, { body: t.Object({ snapshot: t.Any() }) })
  .get('/api/docs/:id/versions/:vid', async ({ params }: any) => {
    const v: any = await VersionModel.findOne({ _id: params.vid, docId: params.id }).lean();
    if (!v) fail(404, 'NOT_FOUND', 'Version not found');
    return v.snapshot;
  })
  .delete('/api/docs/:id/versions/:vid', async ({ params }: any) => {
    await VersionModel.findOneAndDelete({ _id: params.vid, docId: params.id }).lean();
    return { ok: true };
  })
  .delete('/api/docs/:id/versions', async ({ params, query }: any) => {
    const filter: Record<string, unknown> = { docId: params.id };
    if (query.pageId) filter.pageId = query.pageId;
    await VersionModel.deleteMany(filter).lean();
    return { ok: true };
  })
  .get('/api/storage', async () => { // cached Mongo counter (see StorageUsage); R2 is listed only on cold start or hourly reconcile
    if (!r2Enabled) return { enabled: false, bytes: 0, objects: 0 };
    try { const u = await storageUsage(); return { enabled: true, bucket: r2Bucket, bytes: u.bytes, objects: u.objects }; }
    catch (e) { console.error('r2 list failed:', String(e).slice(0, 300)); fail(502, 'STORAGE_UNAVAILABLE', 'Storage usage unavailable'); }
  })
  .post('/api/assets/check', async ({ body }: any) => {
    const hashes: string[] = (body.hashes || []).filter((h: unknown) => typeof h === 'string' && HASH_RE.test(h));
    const presentDocs = hashes.length ? await AssetMeta.find({ _id: { $in: hashes } }).select('_id').lean() : [];
    const present = new Set(presentDocs.map((d: any) => d._id));
    return { present: hashes.filter((h) => present.has(h)), missing: hashes.filter((h) => !present.has(h)) };
  }, { body: t.Object({ hashes: t.Array(t.String()) }) })
  .put('/api/assets/:hash', async ({ params, query, request }: any) => {
    if (!HASH_RE.test(params.hash)) fail(400, 'VALIDATION_ERROR', 'hash must be sha256 hex');
    const mime = typeof query.mime === 'string' && query.mime.length <= 100 ? query.mime : 'application/octet-stream';
    if (Number(request.headers.get('content-length') || 0) > ASSET_MAX_BYTES) fail(413, 'TOO_LARGE', 'Asset too large'); // no doomed 64 MB buffering
    const pres = await assetHas(params.hash);
    if (pres === true) { // only real presence short-circuits; an unreachable R2 must still store the bytes
      let drained = 0;
      for await (const chunk of request.body) { // drain: bytes already stored; capped so a re-PUT cannot stream forever
        drained += (chunk as Uint8Array).length;
        if (drained > ASSET_MAX_BYTES) fail(413, 'TOO_LARGE', 'Asset too large');
      }
      await AssetMeta.findByIdAndUpdate(params.hash, { $set: { mime } }, { upsert: true }).lean();
      return { ok: true, hash: params.hash, exists: true };
    }
    if (!(await acquireAssetSlot())) fail(429, 'RATE_LIMITED', 'Too many uploads in progress');
    try {
      const hasher = createHash('sha256');
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of request.body) {
        const buf = Buffer.from(chunk as Uint8Array);
        size += buf.length;
        if (size > ASSET_MAX_BYTES) fail(413, 'TOO_LARGE', 'Asset too large');
        hasher.update(buf);
        chunks.push(buf);
      }
      if (hasher.digest('hex') !== params.hash) fail(400, 'VALIDATION_ERROR', 'Asset bytes do not match hash');
      await assetPut(params.hash, Buffer.concat(chunks, size), mime, { skipHeadCheck: pres === null, alreadyCounted: pres === null }); // pres null = route already HEADed R2 (inconclusive): no second HEAD, PUT is idempotent on content-addressed keys
      await AssetMeta.findByIdAndUpdate(params.hash, { $set: { mime, size } }, { upsert: true }).lean();
      return { ok: true, hash: params.hash, size };
    } finally { releaseAssetSlot(); }
  })
  .get('/api/assets/:hash', async ({ params, set, request }: any) => {
    if (!HASH_RE.test(params.hash)) fail(400, 'VALIDATION_ERROR', 'hash must be sha256 hex');
    const meta: any = await AssetMeta.findById(params.hash).lean();
    if (!meta) fail(404, 'NOT_FOUND', 'Asset not found');
    const mime = String(meta.mime || '');
    const inlineType = /^(image\/(png|jpe?g|gif|webp|avif)|video\/[a-z0-9.+-]+|audio\/[a-z0-9.+-]+|application\/pdf)$/i.test(mime) ? mime : null;
    const headers: Record<string, string> = {
      'content-type': inlineType || 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'content-security-policy': 'sandbox',
      'cache-control': 'private, max-age=31536000, immutable',
      ...(inlineType ? {} : { 'content-disposition': `attachment; filename="${params.hash}"` }),
    };
    if (r2Enabled) {
      const r2res = await r2Get(params.hash, request.headers.get('range') || undefined).catch(() => null);
      if (r2res && r2res.ok) { // only 200/206: an R2 403/5xx must fall through to GridFS, never become a cached "asset"
        for (const h of ['content-range', 'accept-ranges']) { const v = r2res.headers.get(h); if (v) headers[h] = v; }
        if (!r2res.headers.get('content-encoding')) { const len = r2res.headers.get('content-length'); if (len) headers['content-length'] = len; }
        if (r2res.status === 206) headers['accept-ranges'] = headers['accept-ranges'] || 'bytes';
        return new Response(r2res.body, { status: r2res.status, headers });
      }
      if (r2res) { try { await r2res.body?.cancel() } catch { /* body already gone */ } } // drop the rejected R2 body instead of holding the socket
    }
    if (!(await gridfsHas(params.hash))) fail(404, 'NOT_FOUND', 'Asset not found');
    let stream: any;
    try {
      stream = bucket.openDownloadStreamByName(params.hash);
    } catch {
      fail(404, 'NOT_FOUND', 'Asset not found');
    }
    set.headers = headers;
    return new Response(stream as any);
  })
  .get('/api/prefs/:scope', async ({ params }: any) => {
    const p: any = await PrefModel.findById(params.scope).lean();
    return { data: p?.data || {}, rev: p?.rev || 0 };
  })
  .put('/api/prefs/:scope', async ({ params, body }: any) => {
    const patch = body.patch || {};
    const cur: any = await PrefModel.findById(params.scope).lean();
    const data = { ...(cur?.data || {}) };
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'offidia:notion' || k === 'offidia:demo-login' || k === 'offidia:fcm-token' || k === 'offidia:meta-asr-key' || k === 'offidia:gemini-key' || k.startsWith('offidia:cloud-')) continue;
      if (v == null) { delete data[k]; continue }
      if (k === 'offidia:ai-providers' && isObj(v)) {
        const clean: Record<string, unknown> = {};
        for (const [id, val] of Object.entries(v)) clean[id] = isObj(val) ? Object.fromEntries(Object.entries(val).filter(([pk]) => pk !== 'key')) : val;
        data[k] = clean;
      } else data[k] = v;
    }
    const existingPref: any = await PrefModel.findById(params.scope).lean();
    let rev: number;
    if (existingPref) {
      await PrefModel.findByIdAndUpdate(params.scope, { $set: { data }, $inc: { rev: 1 } }).lean();
      rev = existingPref.rev + 1;
    } else {
      await PrefModel.create({ _id: params.scope, data, rev: 1 });
      rev = 1;
    }
    return { rev };
  }, { body: t.Object({ patch: t.Object({}, { additionalProperties: true }) }) })
  .get('/api/settings/voice-key', async ({ request, set }: any) => {
    set.headers = { 'cache-control': 'no-store' };
    return { enabled: true, hasKey: !!(await resolveMetaKey(pushOwner(request))) }; // status only: key plaintext never leaves server
  })
  .put('/api/settings/voice-key', async ({ request, body, set }: any) => {
    set.headers = { 'cache-control': 'no-store' };
    if (!secretKeyBuf()) fail(503, 'SECRET_NOT_CONFIGURED', 'Voice key storage not configured on server');
    const owner = pushOwner(request);
    const key = String(body.key || '').trim();
    if (!key) await UserSecret.deleteOne({ _id: secretDocId(owner) }).lean();
    else await UserSecret.findByIdAndUpdate(secretDocId(owner), { $set: { owner, cipher: secretEncrypt(owner, key) } }, { upsert: true }).lean();
    return { ok: true };
  }, { body: t.Object({ key: t.String({ maxLength: 512 }) }) })
  .get('/api/settings/gemini-keys', async ({ request, set }: any) => {
    set.headers = { 'cache-control': 'no-store' };
    return { enabled: true, count: (await resolveGeminiKeys(pushOwner(request))).length }; // status only: keys never leave server
  })
  .put('/api/settings/gemini-keys', async ({ request, body, set }: any) => {
    set.headers = { 'cache-control': 'no-store' };
    if (!secretKeyBuf()) fail(503, 'SECRET_NOT_CONFIGURED', 'Gemini key storage not configured on server');
    const owner = pushOwner(request);
    const keys = (body.keys || []).map((k: string) => String(k || '').trim()).filter(Boolean).slice(0, 2);
    if (!keys.length) await UserSecret.deleteOne({ _id: geminiDocId(owner) }).lean();
    else await UserSecret.findByIdAndUpdate(geminiDocId(owner), { $set: { owner, cipher: secretEncrypt(owner, JSON.stringify(keys)) } }, { upsert: true }).lean();
    return { ok: true };
  }, { body: t.Object({ keys: t.Array(t.String({ maxLength: 512 }), { maxItems: 2 }) }) })
  .post('/api/settings/gemini-keys/add', async ({ request, body, set }: any) => {
    set.headers = { 'cache-control': 'no-store' };
    if (!secretKeyBuf()) fail(503, 'SECRET_NOT_CONFIGURED', 'Gemini key storage not configured on server');
    const owner = pushOwner(request);
    const key = String(body.key || '').trim();
    if (!key) fail(400, 'VALIDATION_ERROR', 'Gemini key required');
    let keys = await storedGeminiKeys(owner);
    if (body.index != null) keys[Number(body.index)] = key; else if (!keys.includes(key)) keys.push(key);
    keys = [...new Set(keys.map((k: string) => String(k || '').trim()).filter(Boolean))].slice(0, 2);
    await UserSecret.findByIdAndUpdate(geminiDocId(owner), { $set: { owner, cipher: secretEncrypt(owner, JSON.stringify(keys)) } }, { upsert: true }).lean();
    return { ok: true, count: keys.length };
  }, { body: t.Object({ key: t.String({ maxLength: 512 }), index: t.Optional(t.Number({ minimum: 0, maximum: 1 })) }) })
  .get('/api/settings/cc-key', async ({ request, set }: any) => {
    set.headers = { 'cache-control': 'no-store' };
    return { enabled: true, hasKey: !!(await resolveCcKey(pushOwner(request))) }; // status only: key never leaves server
  })
  .put('/api/settings/cc-key', async ({ request, body, set }: any) => {
    set.headers = { 'cache-control': 'no-store' };
    if (!secretKeyBuf()) fail(503, 'SECRET_NOT_CONFIGURED', 'Key storage not configured on server');
    const owner = pushOwner(request);
    const key = String(body.key || '').trim();
    if (!key) await UserSecret.deleteOne({ _id: ccDocId(owner) }).lean();
    else await UserSecret.findByIdAndUpdate(ccDocId(owner), { $set: { owner, cipher: secretEncrypt(owner, key) } }, { upsert: true }).lean();
    return { ok: true, hasKey: !!(await resolveCcKey(owner)) };
  }, { body: t.Object({ key: t.String({ maxLength: 512 }) }) })
  .get('/api/settings/notion-token', async ({ request, set }: any) => {
    set.headers = { 'cache-control': 'no-store' };
    return { enabled: true, hasKey: !!(await storedNotionToken(pushOwner(request))) }; // status only: token never leaves server
  })
  .put('/api/settings/notion-token', async ({ request, body, set }: any) => {
    set.headers = { 'cache-control': 'no-store' };
    if (!secretKeyBuf()) fail(503, 'SECRET_NOT_CONFIGURED', 'Token storage not configured on server');
    const owner = pushOwner(request);
    const token = String(body.token || '').trim();
    if (!token) await UserSecret.deleteOne({ _id: notionDocId(owner) }).lean();
    else await UserSecret.findByIdAndUpdate(notionDocId(owner), { $set: { owner, cipher: secretEncrypt(owner, token) } }, { upsert: true }).lean();
    return { ok: true, hasKey: !!(await storedNotionToken(owner)) };
  }, { body: t.Object({ token: t.String({ maxLength: 512 }) }) })
  .post('/api/assets/:hash/download-link', async ({ params, set }: any) => {
    set.headers = { 'cache-control': 'no-store' };
    if (!HASH_RE.test(params.hash)) fail(400, 'BAD_HASH', 'Bad asset hash');
    if (!secretKeyBuf()) fail(503, 'SECRET_NOT_CONFIGURED', 'Download links not configured on server');
    const exp = Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
    return { url: `/api/assets/${params.hash}?exp=${exp}&sig=${assetDownloadSig(params.hash, exp)}`, expires: exp * 1000 };
  })
  .get('/api/device/apps', async ({ request }: any) => {
    const owner = pushOwner(request);
    const docs: any[] = await DeviceApps.find({ owner }).lean();
    return { devices: docs.map((d) => ({ deviceId: d.deviceId, name: d.name || '', platform: d.platform || '', apps: Array.isArray(d.apps) ? d.apps : [], updatedAt: d.updatedAt })) };
  })
  .put('/api/device/apps', async ({ request, body }: any) => {
    const owner = pushOwner(request);
    const deviceId = String((body && body.deviceId) || '').trim().slice(0, 100);
    if (!/^[A-Za-z0-9_.-]{1,100}$/.test(deviceId)) fail(400, 'BAD_DEVICE', 'deviceId is required');
    const name = String((body && body.name) || '').slice(0, 80);
    const platform = String((body && body.platform) || 'android').slice(0, 20);
    const seen = new Set<string>();
    const apps: Array<{ pkg: string; label: string }> = [];
    for (const a of Array.isArray(body && body.apps) ? body.apps : []) {
      if (!isObj(a)) continue;
      const pkg = String(a.pkg || '').trim();
      const label = String(a.label || '').trim().slice(0, 80);
      if (!/^[A-Za-z0-9_.-]{1,128}$/.test(pkg) || seen.has(pkg)) continue;
      seen.add(pkg);
      apps.push({ pkg, label: label || pkg });
      if (apps.length >= 500) break;
    }
    const _id = sha256Str(owner + '|apps|' + deviceId);
    await DeviceApps.findByIdAndUpdate(_id, { $set: { owner, deviceId, name, platform, apps, updatedAt: new Date() } }, { upsert: true }).lean();
    return { ok: true, count: apps.length };
  })
  .delete('/api/device/apps/:deviceId', async ({ request, params }: any) => {
    const owner = pushOwner(request);
    await DeviceApps.deleteOne({ _id: sha256Str(owner + '|apps|' + String(params.deviceId || '')), owner }).lean();
    return { ok: true };
  })
  .put('/api/push/register', async ({ request, body }: any) => {
    const owner = pushOwner(request);
    const tokenId = sha256Str(String(body.token));
    const existing: any = await PushToken.findById(tokenId).lean();
    const utcOffsetMin = body.utcOffsetMin !== undefined ? Math.max(-840, Math.min(840, Math.round(Number(body.utcOffsetMin)))) : (typeof existing?.utcOffsetMin === 'number' ? existing.utcOffsetMin : 0);
    const platform = typeof body.platform === 'string' ? body.platform : (typeof existing?.platform === 'string' ? existing.platform : '');
    await PushToken.findByIdAndUpdate(tokenId, { $set: { token: String(body.token), utcOffsetMin, platform, updatedAt: new Date() }, $setOnInsert: { owner } }, { upsert: true }).lean();
    return { ok: true, owner, utcOffsetMin };
  }, { body: t.Object({ token: t.String({ minLength: 1 }), utcOffsetMin: t.Optional(t.Number({ minimum: -840, maximum: 840 })), platform: t.Optional(t.String()) }) })
  .delete('/api/push/register', async ({ request, body }: any) => {
    const owner = pushOwner(request);
    await PushToken.deleteOne({ _id: sha256Str(String(body.token)), owner }).lean();
    return { ok: true };
  }, { body: t.Object({ token: t.String({ minLength: 1 }) }) })
  .post('/api/push/test', async ({ request, body, set }: any) => {
    const owner = pushOwner(request);
    let tokens: any[] = [];
    if (body.token) {
      const found: any = await PushToken.findOne({ _id: sha256Str(String(body.token)), owner }).lean();
      if (!found) fail(404, 'NOT_FOUND', 'push token not found');
      tokens = [found];
    } else {
      tokens = await PushToken.find({ owner }).lean();
    }
    if (!fcmEnabled) {
      set.status = 503;
      return { enabled: false, error: 'push disabled: service account not configured' };
    }
    const title = typeof body.title === 'string' ? body.title : 'Offidia';
    const text = typeof body.body === 'string' ? body.body : 'Push test';
    const results: Array<{ tokenSuffix: string; ok: boolean; error?: string }> = [];
    for (const tok of tokens) {
      const tokenStr = String(tok.token);
      const res = await sendPush(tokenStr, { title, body: text, data: { test: '1' } });
      results.push({ tokenSuffix: tokenStr.slice(-6), ok: res.ok, ...(res.ok ? {} : { error: res.error || 'send failed' }) });
    }
    console.log('push test tokens=' + tokens.length + ' results=' + JSON.stringify(results.map((r) => ({ ok: r.ok, error: r.error || '' }))));
    return { enabled: true, results };
  }, { body: t.Object({ title: t.Optional(t.String()), body: t.Optional(t.String()), token: t.Optional(t.String()) }) })
  .get('/api/chats/:docId', async ({ params }: any) => {
    const chats = await ChatModel.find({ docId: params.docId }).sort({ updatedAt: -1 }).lean();
    return { chats: chats.map((c: any) => c.data) };
  })
  .put('/api/chats/:docId', async ({ params, body }: any) => {
    const list: any[] = Array.isArray(body.chats) ? body.chats : [];
    const ids = new Set<string>();
    for (const chat of list) {
      if (!isObj(chat) || typeof chat.id !== 'string') continue;
      ids.add(chat.id);
      await ChatModel.findByIdAndUpdate(pageKey(params.docId, chat.id), { $set: { docId: params.docId, chatId: chat.id, data: chat } }, { upsert: true }).lean();
    }
    await ChatModel.deleteMany({ docId: params.docId, chatId: { $nin: [...ids] } }).lean();
    return { ok: true, count: ids.size };
  }, { body: t.Object({ chats: t.Array(t.Any()) }) })
  .get('/api/docs/:id/draft', async ({ params }: any) => {
    const d: any = await DraftModel.findById(params.id).lean();
    return d ? d.payload : { pages: {}, at: 0 };
  })
  .put('/api/docs/:id/draft', async ({ params, body }: any) => {
    await DraftModel.findByIdAndUpdate(params.id, { $set: { payload: body } }, { upsert: true }).lean();
    return { ok: true };
  }, { body: t.Object({}, { additionalProperties: true }) })
  .delete('/api/docs/:id/draft', async ({ params }: any) => {
    await DraftModel.findByIdAndDelete(params.id).lean();
    return { ok: true };
  })
  .post('/api/asr/ticket', async ({ request, body, set }: any) => {
    set.headers = { 'cache-control': 'no-store' };
    const provider = String(body.provider || '');
    if (provider !== 'meta' && provider !== 'gemini') fail(400, 'VALIDATION_ERROR', 'Invalid ASR provider');
    const model = String(body.model || '');
    if (provider === 'gemini' && !GEMINI_LIVE_MODELS.includes(model)) fail(400, 'VALIDATION_ERROR', 'Invalid Gemini model');
    return mintAsrTicket({ owner: pushOwner(request), provider, model, lang: String(body.lang || '').slice(0, 32) });
  }, { body: t.Object({ provider: t.String({ maxLength: 16 }), model: t.Optional(t.String({ maxLength: 64 })), lang: t.Optional(t.String({ maxLength: 32 })) }) })
  .post('/api/asr/transcribe-audio', async ({ request, body }: any) => {
    const keys = await resolveGeminiKeys(pushOwner(request));
    try {
      const text = await transcribeWithGemini({ keys, pref: String(body.model || 'meta'), durationSec: Number(body.durationSec || 0), data: String(body.data || ''), mimeType: String(body.mimeType || 'audio/webm') });
      return { text };
    } catch (e: any) { if (e instanceof AsrHttpError) fail(e.status, 'ASR_FAILED', e.message); fail(502, 'ASR_FAILED', 'Transcription failed'); }
  }, { body: t.Object({ data: t.String({ minLength: 1, maxLength: 17000000 }), mimeType: t.Optional(t.String({ maxLength: 128 })), durationSec: t.Optional(t.Number({ minimum: 0, maximum: 200000 })), model: t.Optional(t.String({ maxLength: 64 })) }) })
  .get('/api/asr/gemini-key', async ({ request, set }: any) => {
    set.headers = { 'cache-control': 'no-store' }; // browser-mode toggle only: caller-held briefly, never stored/logged
    const keys = await resolveGeminiKeys(pushOwner(request));
    if (!keys.length) fail(400, 'VALIDATION_ERROR', 'Gemini API key not set. Add it in Settings.');
    return { key: keys[0] };
  })
  .post('/api/alexa', ({ body, request }: any) => handleAlexaWebhook(typeof body === 'string' ? body : JSON.stringify(body ?? ''), request.headers))
  .post('/api/alexa/pair-code', async ({ request, body }: any) => {
    const out = await createPairCode(pushOwner(request), body && typeof body.docId === 'string' ? body.docId : undefined);
    if (!out) fail(404, 'NOT_FOUND', 'No notebook found for linking');
    return out;
  }, { body: t.Object({ docId: t.Optional(t.String({ maxLength: 200 })) }) })
  .get('/api/alexa/link', async ({ request }: any) => getLinkStatus(pushOwner(request)))
  .delete('/api/alexa/link', async ({ request }: any) => ({ ok: true, removed: await unlinkByOwner(pushOwner(request)) }))
  .post('/api/ai/cc/models', async ({ request, body }: any) => {
    const key = await resolveCcKey(pushOwner(request), body.key);
    if (!key) return new Response(JSON.stringify({ error: { message: 'WireSeal key not configured on server' } }), { status: 400, headers: { 'content-type': 'application/json' } });
    try {
      const up = await fetch(CC_BASE + '/models', { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(20000) });
      return new Response(await up.text(), { status: up.status, headers: { 'content-type': 'application/json' } });
    } catch { return new Response(JSON.stringify({ error: { message: "Couldn't connect to AI provider" } }), { status: 502, headers: { 'content-type': 'application/json' } }); }
  }, { body: t.Object({ key: t.Optional(t.String({ maxLength: 512 })) }) })
  .post('/api/ai/cc/chat/completions', async ({ request, body }: any) => {
    const key = await resolveCcKey(pushOwner(request), body.key);
    if (!key) return new Response(JSON.stringify({ error: { message: 'WireSeal key not configured on server' } }), { status: 400, headers: { 'content-type': 'application/json' } });
    const payload: any = { ...body }; delete payload.key; delete payload.session_id; // transient verify/probe key used here only, never stored or logged
    const sid = String(body.session_id || '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, 256) || randomBytes(16).toString('hex');
    try {
      const call = (model: string) => fetch(CC_BASE + '/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'CommandCode-Session-Id': sid }, body: JSON.stringify({ ...payload, model }), signal: request.signal });
      let up: Response;
      try { up = await call(String(payload.model || '')); } catch (e) { if (payload.model !== CC_PRIMARY_MODEL) throw e; up = await call(CC_FALLBACK_MODEL); }
      if (!up.ok && payload.model === CC_PRIMARY_MODEL) { await up.body?.cancel().catch(() => {}); up = await call(CC_FALLBACK_MODEL); }
      return new Response(up.body, { status: up.status, headers: { 'content-type': up.headers.get('content-type') || 'application/json' } });
    } catch { return new Response(JSON.stringify({ error: { message: "Couldn't connect to AI provider" } }), { status: 502, headers: { 'content-type': 'application/json' } }); }
  }, { body: t.Object({ model: t.String({ maxLength: 200 }), messages: t.Array(t.Any()), stream: t.Optional(t.Boolean()), tools: t.Optional(t.Array(t.Any())), parallel_tool_calls: t.Optional(t.Boolean()), session_id: t.Optional(t.String({ maxLength: 256 })), key: t.Optional(t.String({ maxLength: 512 })) }, { additionalProperties: true }) })
  .post('/api/import/notion', async ({ request, body }: any) => {
    const p = String(body.path || '');
    if (!p.startsWith('/') || p.includes('..') || p.includes('://') || p.includes('\\')) fail(400, 'VALIDATION_ERROR', 'Invalid Notion path');
    const token = String(body.token || '').trim() || (await storedNotionToken(pushOwner(request)));
    if (!token) fail(400, 'NOTION_NOT_CONFIGURED', 'Notion token not configured on server');
    const method = String(body.method || 'POST').toUpperCase();
    try {
      const up = await fetch(NOTION_API_BASE + p, { method, headers: { Authorization: 'Bearer ' + token, 'Notion-Version': NOTION_VERSION_HDR, ...(body.body != null ? { 'Content-Type': 'application/json' } : null) }, body: body.body != null ? JSON.stringify(body.body) : undefined, signal: request.signal });
      const data: any = await up.json().catch(() => null);
      return { status: up.status, retryAfter: up.headers.get('retry-after'), data }; // envelope: client retry/error logic sees real upstream status
    } catch { fail(502, 'NOTION_NETWORK', "Can't reach Notion (check your network)"); }
  }, { body: t.Object({ path: t.String({ maxLength: 512 }), method: t.Optional(t.String({ maxLength: 16 })), body: t.Optional(t.Any()), token: t.Optional(t.String({ maxLength: 512 })) }) })
  .get('/api/asr/meta', ({ request, server }: any) => {
    const ticket = new URL(request.url).searchParams.get('ticket') || '';
    const entry = peekAsrTicket(ticket);
    if (!entry || entry.provider !== 'meta') return new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }), { status: 401, headers: { 'content-type': 'application/json', connection: 'close', ...COOP } });
    if (server.upgrade(request, { data: { ticket } })) return;
    return new Response('Upgrade required', { status: 426 });
  })
  .ws('/api/asr/meta', {
    open: async (ws: any) => {
      const entry = consumeAsrTicket(asrTicketOf(ws));
      if (!entry || entry.provider !== 'meta') { try { ws.close(4401, 'bad ticket'); } catch { /* gone */ } return; }
      const key = await resolveMetaKey(entry.owner);
      if (!key) { try { ws.send(JSON.stringify({ type: 'error', message: 'Voice key not configured on server' })); } catch { /* gone */ } try { ws.close(1011, 'no key'); } catch { /* gone */ } return; }
      asrSessions.set(ws, asrProxySession(ws, { provider: 'meta', metaKey: key, lang: entry.lang, onClose: (c) => { if (c !== 1000) console.warn('[asr] meta upstream close', c) } }));
    },
    message: (ws: any, msg: any) => asrSessions.get(ws)?.clientMessage(msg),
    close: (ws: any) => { asrSessions.get(ws)?.clientClose(); asrSessions.delete(ws); },
  })
  .get('/api/asr/gemini', ({ request, server }: any) => {
    const ticket = new URL(request.url).searchParams.get('ticket') || '';
    const entry = peekAsrTicket(ticket);
    if (!entry || entry.provider !== 'gemini') return new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }), { status: 401, headers: { 'content-type': 'application/json', connection: 'close', ...COOP } });
    if (server.upgrade(request, { data: { ticket } })) return;
    return new Response('Upgrade required', { status: 426 });
  })
  .ws('/api/asr/gemini', {
    open: async (ws: any) => {
      const entry = consumeAsrTicket(asrTicketOf(ws));
      if (!entry || entry.provider !== 'gemini') { try { ws.close(4401, 'bad ticket'); } catch { /* gone */ } return; }
      const keys = await resolveGeminiKeys(entry.owner);
      if (!keys.length) { try { ws.send(JSON.stringify({ type: 'error', message: 'Gemini API key not set. Add it in Settings.' })); } catch { /* gone */ } try { ws.close(1011, 'no key'); } catch { /* gone */ } return; }
      asrSessions.set(ws, asrProxySession(ws, { provider: 'gemini', geminiModel: entry.model, geminiKeys: keys, onClose: (c) => { if (c !== 1000) console.warn('[asr] gemini upstream close', c) } }));
    },
    message: (ws: any, msg: any) => asrSessions.get(ws)?.clientMessage(msg),
    close: (ws: any) => { asrSessions.get(ws)?.clientClose(); asrSessions.delete(ws); },
  });

initAlexaStore({ DocumentModel, PageModel, PrefModel, bumpDocRev, emitDocRev });
initAlexa({ resolveCcKey });

app.listen({ hostname: HOST, port: PORT }, () => {
  const port = (app.server as any)?.port ?? PORT;
  console.log(`OFFIDIA_READY ${port}`);
  startPushScheduler();
  startOtaWatchCh(appCh); startOtaWatchCh(deskCh); startOtaWatchCh(webCh);
});

const shutdown = async () => {
  stopPushScheduler();
  for (const subs of docSubscribers.values()) for (const c of subs) { try { c.close(); } catch { /* closed */ } }
  docSubscribers.clear();
  for (const ch of [appCh, deskCh, webCh]) { for (const c of ch.subs) { try { c.close(); } catch { /* closed */ } } ch.subs.clear(); if (ch.pollTimer) clearInterval(ch.pollTimer); }
  try { app.stop(); } catch { /* already stopped */ }
  await mongoose.disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
