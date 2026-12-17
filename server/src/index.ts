// Offidia server: serves the built app and stores every feature's data in MongoDB.
// Design: docs/prd-offidia-mongodb-backend.md (FR-1..FR-10).
import { Elysia, t } from 'elysia';
import mongoose from 'mongoose';
import { GridFSBucket, ObjectId } from 'mongodb';
import { constants, createHash, verify as cryptoVerify, X509Certificate, type KeyObject } from 'node:crypto';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const LOOPBACK = HOST === '127.0.0.1' || HOST === 'localhost' || HOST === '::1';
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || '';
const ALLOWED_EMAILS = new Set((process.env.ALLOWED_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
const DEMO_MODE = process.env.OFFIDIA_DEMO_MODE === '1' || process.env.OFFIDIA_DEMO_MODE === 'true';
const AUTH_MODE = ALLOWED_EMAILS.size && FIREBASE_PROJECT_ID ? 'firebase' : (ALLOWED_EMAILS.size || FIREBASE_PROJECT_ID) ? 'partial' : DEMO_MODE ? 'demo' : 'loopback';
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/offidia';
const HTML_PATH = process.env.OFFIDIA_HTML_PATH || new URL('../../offidia.html', import.meta.url).pathname;
const AGENT_HTML_PATH = new URL('../../agent-native/www/index.html', import.meta.url).pathname; // Agent-native frontend build; served on this origin so Firebase auth (authorized domain) works
const PAGE_MAX_BYTES = 15 * 1024 * 1024;
const ASSET_MAX_BYTES = 64 * 1024 * 1024;
const HASH_RE = /^[0-9a-f]{64}$/;

if (AUTH_MODE === 'partial') {
  console.error('Refusing to start: FIREBASE_PROJECT_ID and ALLOWED_EMAILS must be set together.');
  process.exit(2);
}
if (AUTH_MODE === 'firebase' && DEMO_MODE) console.warn('OFFIDIA_DEMO_MODE ignored: Google allowlist mode is active.');
if (AUTH_MODE === 'demo' && !LOOPBACK && HOST !== '0.0.0.0') {
  console.error('Refusing to start: demo mode is for loopback or 0.0.0.0 development binds only.');
  process.exit(2);
}
if (AUTH_MODE === 'demo') console.warn('OFFIDIA_DEMO_MODE=1: API auth disabled for local demo login. Never expose this server publicly.');
if (AUTH_MODE === 'loopback' && !LOOPBACK) {
  console.error('Refusing to bind non-loopback HOST without Google allowlist auth.');
  process.exit(2);
}
if (AUTH_MODE === 'loopback') console.warn('No auth configured: loopback only. Set FIREBASE_PROJECT_ID and ALLOWED_EMAILS before exposing this server.');

await mongoose.connect(MONGODB_URI, { maxPoolSize: 5, minPoolSize: 0, serverSelectionTimeoutMS: 5000 });
const db = mongoose.connection.db;
if (!db) throw new Error('MongoDB connection has no db handle');
const bucket = new GridFSBucket(db, { bucketName: 'assets' });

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

const DocumentModel = mongoose.models.Document || mongoose.model('Document', docSchema);
const PageModel = mongoose.models.Page || mongoose.model('Page', pageSchema);
const VersionModel = mongoose.models.Version || mongoose.model('Version', versionSchema);
const PrefModel = mongoose.models.Pref || mongoose.model('Pref', prefSchema);
const ChatModel = mongoose.models.Chat || mongoose.model('Chat', chatSchema);
const DraftModel = mongoose.models.Draft || mongoose.model('Draft', draftSchema);
const AssetMeta = mongoose.models.AssetMeta || mongoose.model('AssetMeta', assetMetaSchema);

class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const fail = (status: number, code: string, message: string): never => { throw new HttpError(status, code, message); };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const pageKey = (docId: string, pageId: string) => `${docId}\u001f${pageId}`;
const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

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
async function uploadDataUrl(dataUrl: string): Promise<{ hash: string; mime: string } | null> {
  const comma = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || comma < 0) return null;
  const mime = dataUrl.slice(5, comma).split(';')[0] || 'application/octet-stream';
  const buf = Buffer.from(dataUrl.slice(comma + 1), 'base64');
  const hash = sha256(buf);
  await gridfsPut(hash, buf);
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

async function assembleDoc(docId: string) {
  const doc = await DocumentModel.findById(docId).lean();
  if (!doc) return null;
  const pages = await PageModel.find({ docId }).sort({ pos: 1, _id: 1 }).lean();
  const pageRevs: Record<string, number> = {};
  for (const p of pages) pageRevs[p.pageId] = p.pageRev;
  const live = pages.filter((p: any) => p.state === 'live').map((p: any) => p.data);
  const byTrash = new Map<string, unknown[]>();
  for (const p of pages) {
    if (p.state === 'trash' && p.trashId) {
      const arr = byTrash.get(p.trashId) || [];
      arr.push(p.data);
      byTrash.set(p.trashId, arr);
    }
  }
  const byTpl = new Map<string, unknown[]>();
  for (const p of pages) {
    if (p.state === 'template' && p.trashId) {
      const arr = byTpl.get(p.trashId) || [];
      arr.push(p.data);
      byTpl.set(p.trashId, arr);
    }
  }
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
  const trashEntries = (doc.trashEntries || []).map((e: any) => ({ ...e, pages: byTrash.get(e.id) || [] }));
  if (trashEntries.length) out.trash = trashEntries;
  const tplEntries = (doc.templatesEntries || []).map((e: any) => ({ ...e, pages: byTpl.get(e.id) || [] }));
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
  return { rev: assembled?.rev ?? 1 };
}

const APP_ORIGIN = 'https://localhost'; // Capacitor Android app origin: the only cross-origin caller of /api (Bearer auth, no cookies)
const corsFor = (request: Request): Record<string, string> =>
  request.headers.get('origin') === APP_ORIGIN ? { 'access-control-allow-origin': APP_ORIGIN, vary: 'Origin' } : {};

const app = new Elysia()
  .onAfterResponse(({ request, set, response }) => {
    const cors = corsFor(request);
    if (!Object.keys(cors).length || !new URL(request.url).pathname.startsWith('/api/')) return;
    if (response instanceof Response) {
      const headers = new Headers(response.headers);
      for (const [k, v] of Object.entries(cors)) headers.set(k, v);
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    Object.assign(set.headers, cors);
  })
  // Object returns are serialized after onAfterResponse, so their CORS headers are set here instead (onAfterResponse above misses them — cross-origin health/list responses came back headerless and the browser blocked the app's boot probe)
  .onAfterHandle(({ request, set, response }) => {
    if (response instanceof Response) return response;
    const cors = corsFor(request);
    if (!Object.keys(cors).length || !new URL(request.url).pathname.startsWith('/api/')) return response;
    Object.assign(set.headers, cors);
    return response;
  })
  .onError(({ error, code, request }) => {
    if (error instanceof HttpError) return new Response(JSON.stringify({ error: { code: error.code, message: error.message } }), { status: error.status, headers: { 'content-type': 'application/json', ...corsFor(request) } });
    if (code === 'VALIDATION') return new Response(JSON.stringify({ error: { code: 'VALIDATION_ERROR', message: 'Invalid request' } }), { status: 400, headers: { 'content-type': 'application/json', ...corsFor(request) } });
    console.error('offidia server error', error);
    return new Response(JSON.stringify({ error: { code: 'INTERNAL', message: 'Internal error' } }), { status: 500, headers: { 'content-type': 'application/json', ...corsFor(request) } });
  })
  .onRequest(async ({ request, set }) => {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return;
    if (url.pathname === '/api/health') return;
    if (request.method === 'OPTIONS' && request.headers.get('origin') === APP_ORIGIN) {
      return new Response(null, { status: 204, headers: { ...corsFor(request), 'access-control-allow-methods': 'GET,PUT,POST,DELETE,OPTIONS', 'access-control-allow-headers': 'Authorization, Content-Type', 'access-control-max-age': '86400' } });
    }
    if (request.method === 'PUT' && /^\/api\/docs\/[^/]+\/pages\/[^/]+$/.test(url.pathname)) {
      const len = Number(request.headers.get('content-length') || 0);
      if (len > PAGE_MAX_BYTES + 1024 * 1024) {
        set.status = 413;
        return new Response(JSON.stringify({ error: { code: 'TOO_LARGE', message: 'Page too large' } }), { status: 413, headers: { 'content-type': 'application/json', ...corsFor(request) } });
      }
    }
    if (AUTH_MODE === 'firebase') {
      const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      const verified = given ? await verifyIdToken(given) : null;
      if (!verified || !verified.verified) {
        set.status = 401;
        return new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }), { status: 401, headers: { 'content-type': 'application/json', ...corsFor(request) } });
      }
      if (!ALLOWED_EMAILS.has(verified.email)) {
        set.status = 403;
        return new Response(JSON.stringify({ error: { code: 'EMAIL_NOT_ALLOWED', message: 'This Google account is not allowed' } }), { status: 403, headers: { 'content-type': 'application/json', ...corsFor(request) } });
      }
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const origin = request.headers.get('origin');
      if (origin) {
        try {
          if (origin !== APP_ORIGIN && new URL(origin).host !== url.host) {
            set.status = 403;
            return new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Forbidden origin' } }), { status: 403, headers: { 'content-type': 'application/json', ...corsFor(request) } });
          }
        } catch { /* malformed origin: ignore */ }
      }
    }
  })
  .get('/favicon.ico', () => new Response(null, { status: 204 }))
  .get('/health', () => ({ ok: true }))
  .get('/api/health', () => ({ ok: true, auth: AUTH_MODE === 'firebase', mode: AUTH_MODE, service: 'offidia' }))
  .get('/', () => Bun.file(HTML_PATH))
  .get('/offidia.html', () => Bun.file(HTML_PATH))
  .get('/agent-native', () => Bun.file(AGENT_HTML_PATH))
  .get('/agent-native/', () => Bun.file(AGENT_HTML_PATH))
  .get('/mobile/ota.json', () => Bun.file(new URL('../../mobile/www/ota.json', import.meta.url).pathname))
  .get('/mobile/ota.html', () => Bun.file(new URL('../../mobile/www/ota.html', import.meta.url).pathname))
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
    return { ok: true };
  })
  .post('/api/docs/:id/import', async ({ params, body }: any) => importDocument(params.id, body.doc), {
    body: t.Object({ doc: t.Any() }),
  })
  .get('/api/docs/:id/meta-rev', async ({ params }: any) => {
    const doc = await DocumentModel.findById(params.id).select('rev modified').lean();
    if (!doc) fail(404, 'NOT_FOUND', 'Document not found');
    const pages = await PageModel.find({ docId: params.id }).select('pageId pageRev').lean();
    const pageRevs: Record<string, number> = {};
    for (const p of pages) pageRevs[p.pageId] = p.pageRev;
    return { rev: doc.rev, modified: doc.modified, pageRevs };
  })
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
      if (d) return { rev: d.rev, conflict: false };
      await snapshotMetaConflict(params.id, existing);
      const cur: any = await DocumentModel.findById(params.id).lean();
      const d2: any = await DocumentModel.findOneAndUpdate({ _id: params.id, rev: cur.rev }, { $set: setFields, $inc: { rev: 1 } }, { returnDocument: 'after' }).lean();
      if (!d2) return new Response(JSON.stringify({ error: { code: 'CONFLICT', message: 'Meta conflict' }, rev: cur.rev }), { status: 409, headers: { 'content-type': 'application/json' } });
      return { rev: d2.rev, conflict: true };
    }
    const d: any = await DocumentModel.findByIdAndUpdate(params.id, { $set: setFields, $inc: { rev: 1 } }, { returnDocument: 'after' }).lean();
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
      return { pageRev: 0, rev: await bumpDocRev(docId), gone: true };
    }
    const page = body.page;
    if (!isObj(page) || page.id !== pageId) fail(400, 'VALIDATION_ERROR', 'page.id must match pageId');
    if (JSON.stringify(page).length > PAGE_MAX_BYTES) fail(413, 'TOO_LARGE', 'Page too large');
    const hashes: string[] = Array.isArray(body.assetHashes) ? body.assetHashes.filter((h: unknown) => typeof h === 'string' && HASH_RE.test(h)) : [];
    for (const h of hashes) {
      if (!(await AssetMeta.exists({ _id: h })) || !(await gridfsHas(h))) fail(400, 'ASSET_MISSING', `Asset ${h} has not been uploaded`);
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
    return { pageRev, rev: await bumpDocRev(docId), conflict };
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
  .post('/api/assets/check', async ({ body }: any) => {
    const hashes: string[] = (body.hashes || []).filter((h: unknown) => typeof h === 'string' && HASH_RE.test(h));
    const presentDocs = hashes.length ? await AssetMeta.find({ _id: { $in: hashes } }).select('_id').lean() : [];
    const present = new Set(presentDocs.map((d: any) => d._id));
    return { present: hashes.filter((h) => present.has(h)), missing: hashes.filter((h) => !present.has(h)) };
  }, { body: t.Object({ hashes: t.Array(t.String()) }) })
  .put('/api/assets/:hash', async ({ params, query, request }: any) => {
    if (!HASH_RE.test(params.hash)) fail(400, 'VALIDATION_ERROR', 'hash must be sha256 hex');
    const mime = typeof query.mime === 'string' && query.mime.length <= 100 ? query.mime : 'application/octet-stream';
    if (await gridfsHas(params.hash)) {
      for await (const _chunk of request.body) { /* drain: bytes already stored */ }
      await AssetMeta.findByIdAndUpdate(params.hash, { $set: { mime } }, { upsert: true }).lean();
      return { ok: true, hash: params.hash, exists: true };
    }
    const ws: any = bucket.openUploadStream(params.hash, { contentType: 'application/octet-stream' });
    const hasher = createHash('sha256');
    let size = 0;
    try {
      for await (const chunk of request.body) {
        const buf = Buffer.from(chunk as Uint8Array);
        size += buf.length;
        if (size > ASSET_MAX_BYTES) fail(413, 'TOO_LARGE', 'Asset too large');
        hasher.update(buf);
        if (!ws.write(buf)) await new Promise<void>((r) => ws.once('drain', r));
      }
      await new Promise<void>((resolve, reject) => { ws.on('error', reject); ws.on('finish', resolve); ws.end(); });
    } catch (e) {
      await bucket.delete(ws.id).catch(() => {});
      throw e;
    }
    if (hasher.digest('hex') !== params.hash) {
      await bucket.delete(ws.id).catch(() => {});
      fail(400, 'VALIDATION_ERROR', 'Asset bytes do not match hash');
    }
    await AssetMeta.findByIdAndUpdate(params.hash, { $set: { mime, size } }, { upsert: true }).lean();
    return { ok: true, hash: params.hash, size };
  })
  .get('/api/assets/:hash', async ({ params, set }: any) => {
    if (!HASH_RE.test(params.hash)) fail(400, 'VALIDATION_ERROR', 'hash must be sha256 hex');
    const meta: any = await AssetMeta.findById(params.hash).lean();
    if (!meta || !(await gridfsHas(params.hash))) fail(404, 'NOT_FOUND', 'Asset not found');
    let stream: any;
    try {
      stream = bucket.openDownloadStreamByName(params.hash);
    } catch {
      fail(404, 'NOT_FOUND', 'Asset not found');
    }
    const mime = String(meta.mime || '');
    const inlineType = /^(image\/(png|jpe?g|gif|webp|avif)|video\/[a-z0-9.+-]+|audio\/[a-z0-9.+-]+|application\/pdf)$/i.test(mime) ? mime : null;
    set.headers = {
      'content-type': inlineType || 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'content-security-policy': 'sandbox',
      'cache-control': 'private, max-age=31536000, immutable',
      ...(inlineType ? {} : { 'content-disposition': `attachment; filename="${params.hash}"` }),
    };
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
      if (k === 'offidia:notion' || k === 'offidia:demo-login' || k === 'offidia:fcm-token' || k.startsWith('offidia:cloud-')) continue;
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
  });

app.listen({ hostname: HOST, port: PORT }, () => {
  const port = (app.server as any)?.port ?? PORT;
  console.log(`OFFIDIA_READY ${port}`);
});

const shutdown = async () => {
  try { app.stop(); } catch { /* already stopped */ }
  await mongoose.disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
