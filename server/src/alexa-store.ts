// Alexa link st ore, Offidia page CAS mutations, and reminder ack/snooze prefs helpers.
// Existing Document/Page/Pref collections have no owner field: Alexa access is bound through AlexaAccount
// (alexaUserId -> owner + docId), and all writes use the same Mongo contracts as server/src/index.ts.
import mongoose from 'mongoose';
import { createHash, randomInt } from 'node:crypto';

const { Schema } = mongoose;

const alexaPairCodeSchema = new Schema({
  _id: { type: String, required: true },
  owner: { type: String, required: true, index: true },
  docId: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  usedAt: { type: Date, default: null },
}, { timestamps: true });
alexaPairCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const alexaAccountSchema = new Schema({
  _id: { type: String, required: true }, // alexaUserId (context.System.user.userId)
  owner: { type: String, required: true, index: true },
  docId: { type: String, required: true },
  inboxPageId: { type: String, default: '' },
  apiEndpoint: { type: String, default: 'https://api.amazonalexa.com' },
  timeZoneId: { type: String, default: 'Asia/Kolkata' },
  pendingReminder: { type: Schema.Types.Mixed, default: null },
  linkedAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

const alexaReminderLinkSchema = new Schema({
  _id: { type: String, required: true }, // alertToken
  owner: { type: String, required: true, index: true },
  alexaUserId: { type: String, required: true, index: true },
  docId: { type: String, required: true },
  pageId: { type: String, required: true },
  blockId: { type: String, required: true },
  remindKey: { type: String, default: '' },
  baseKey: { type: String, default: '' },
  text: { type: String, default: '' },
  scheduledTime: { type: String, default: '' },
  status: { type: String, default: 'ON' }, // ON | COMPLETED | DEFERRED | DELETED
  lastEventTs: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});
alexaReminderLinkSchema.index({ owner: 1, updatedAt: -1 });
alexaReminderLinkSchema.index({ docId: 1, pageId: 1, blockId: 1 });

const alexaPendingConfirmSchema = new Schema({
  _id: { type: String, required: true }, // alexaUserId
  owner: { type: String, required: true, index: true },
  docId: { type: String, required: true },
  alertToken: { type: String, default: '' },
  pageId: { type: String, default: '' },
  blockId: { type: String, default: '' },
  remindKey: { type: String, default: '' },
  baseKey: { type: String, default: '' },
  text: { type: String, default: '' },
  dueAt: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
alexaPendingConfirmSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AlexaPairCode = mongoose.models.AlexaPairCode || mongoose.model('AlexaPairCode', alexaPairCodeSchema);
export const AlexaAccount = mongoose.models.AlexaAccount || mongoose.model('AlexaAccount', alexaAccountSchema);
export const AlexaReminderLink = mongoose.models.AlexaReminderLink || mongoose.model('AlexaReminderLink', alexaReminderLinkSchema);
export const AlexaPendingConfirm = mongoose.models.AlexaPendingConfirm || mongoose.model('AlexaPendingConfirm', alexaPendingConfirmSchema);

export type AlexaStoreDeps = {
  DocumentModel: any;
  PageModel: any;
  PrefModel: any;
  bumpDocRev: (docId: string) => Promise<number>;
  emitDocRev: (docId: string, rev: number) => void;
};
let deps: AlexaStoreDeps | null = null;
export function initAlexaStore(d: AlexaStoreDeps): void { deps = d; }
function D(): AlexaStoreDeps {
  if (!deps) throw new Error('alexa store not initialized');
  return deps;
}

const sha256Str = (s: string) => createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex');
export const pageKey = (docId: string, pageId: string) => `${docId}\u001f${pageId}`;
export const isoNow = () => new Date().toISOString();
export function uid(prefix = 'b'): string {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += a[randomInt(0, a.length)];
  return prefix + '-' + s;
}
export function escapeHtml(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ---- Pairing ----

const linkFailures = new Map<string, { n: number; resetAt: number }>();
export function linkThrottled(userId: string, now = Date.now()): boolean {
  const f = linkFailures.get(userId);
  if (!f) return false;
  if (now > f.resetAt) { linkFailures.delete(userId); return false; }
  return f.n >= 5;
}
function noteLinkFailure(userId: string, now = Date.now()): void {
  const f = linkFailures.get(userId);
  if (!f || now > f.resetAt) linkFailures.set(userId, { n: 1, resetAt: now + 600_000 });
  else f.n += 1;
  if (linkFailures.size > 5000) linkFailures.clear();
}

export async function resolveDefaultDocId(preferred?: string): Promise<string | null> {
  const { DocumentModel, PrefModel } = D();
  const pick = typeof preferred === 'string' ? preferred.trim() : '';
  if (pick && (await DocumentModel.exists({ _id: pick }))) return pick;
  if (pick) return null;
  try {
    const pref: any = await PrefModel.findById('global').lean();
    const def = pref?.data?.['offidia:default-doc'];
    if (typeof def === 'string' && def && (await DocumentModel.exists({ _id: def }))) return def;
  } catch { /* fall through */ }
  const latest: any = await DocumentModel.findOne().sort({ modified: -1, updatedAt: -1 }).lean();
  return latest?._id || null;
}

export async function createPairCode(owner: string, preferredDocId?: string): Promise<{ code: string; docId: string; docTitle: string; expiresAt: string } | null> {
  const docId = await resolveDefaultDocId(preferredDocId);
  if (!docId) return null;
  const { DocumentModel } = D();
  const doc: any = await DocumentModel.findById(docId).select('title').lean();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const expiresAt = new Date(Date.now() + 600_000);
  await AlexaPairCode.create({ _id: sha256Str(code), owner: owner.toLowerCase(), docId, expiresAt, usedAt: null });
  return { code, docId, docTitle: doc?.title || '', expiresAt: expiresAt.toISOString() };
}

export async function consumePairCode(codeRaw: string, alexaUserId: string, apiEndpoint?: string): Promise<{ ok: true; owner: string; docId: string } | { ok: false; reason: string }> {
  const now = Date.now();
  if (linkThrottled(alexaUserId, now)) return { ok: false, reason: 'throttled' };
  const code = String(codeRaw || '').replace(/\D/g, '');
  if (code.length !== 6) { noteLinkFailure(alexaUserId, now); return { ok: false, reason: 'bad code' }; }
  const rec: any = await AlexaPairCode.findOneAndUpdate(
    { _id: sha256Str(code), usedAt: null, expiresAt: { $gt: new Date(now) } },
    { $set: { usedAt: new Date(now) } },
    { returnDocument: 'after' }
  ).lean();
  if (!rec) { noteLinkFailure(alexaUserId, now); return { ok: false, reason: 'invalid or expired code' }; }
  const endpoint = typeof apiEndpoint === 'string' && /^https:\/\/api(\.[a-z]+)?\.amazonalexa\.com$|^https:\/\/api\.fe\.amazon\.com$/.test(apiEndpoint)
    ? apiEndpoint : 'https://api.amazonalexa.com';
  await AlexaAccount.findOneAndUpdate(
    { _id: alexaUserId },
    { $set: { owner: rec.owner, docId: rec.docId, apiEndpoint: endpoint, inboxPageId: '', pendingReminder: null, linkedAt: new Date(now), updatedAt: new Date(now) } },
    { upsert: true, returnDocument: 'after' }
  ).lean();
  linkFailures.delete(alexaUserId);
  return { ok: true, owner: rec.owner, docId: rec.docId };
}

export async function getAlexaAccount(alexaUserId: string): Promise<any | null> {
  if (!alexaUserId) return null;
  return await AlexaAccount.findById(alexaUserId).lean();
}
export async function updateAlexaAccount(alexaUserId: string, patch: Record<string, unknown>): Promise<void> {
  await AlexaAccount.updateOne({ _id: alexaUserId }, { $set: { ...patch, updatedAt: new Date() } }).catch(() => {});
}
export async function unlinkByUserId(alexaUserId: string): Promise<void> {
  await AlexaAccount.deleteOne({ _id: alexaUserId }).catch(() => {});
  await AlexaPendingConfirm.deleteOne({ _id: alexaUserId }).catch(() => {});
}
export async function unlinkByOwner(owner: string): Promise<number> {
  const r: any = await AlexaAccount.deleteMany({ owner: owner.toLowerCase() });
  return r?.deletedCount || 0;
}
export async function getLinkStatus(owner: string): Promise<{ linked: boolean; docId?: string; docTitle?: string; linkedAt?: string; pendingConfirm?: boolean }> {
  const acc: any = await AlexaAccount.findOne({ owner: owner.toLowerCase() }).lean();
  if (!acc) return { linked: false };
  let docTitle = '';
  try { const d: any = await D().DocumentModel.findById(acc.docId).select('title').lean(); docTitle = d?.title || ''; } catch { /* title optional */ }
  const pending = await AlexaPendingConfirm.exists({ owner: owner.toLowerCase() });
  return { linked: true, docId: acc.docId, docTitle, linkedAt: acc.linkedAt ? new Date(acc.linkedAt).toISOString() : '', pendingConfirm: !!pending };
}

// ---- Offidia page helpers (mirror PUT /api/docs/:id/pages/:pageId contracts) ----

export type OffidiaBlock = { id: string; type: string; html?: string; text?: string; checked?: boolean; remind?: any; children?: OffidiaBlock[]; [k: string]: unknown };
export type OffidiaPage = { id: string; title: string; icon: string; parent: string | null; created: string; updated?: string; blocks: OffidiaBlock[]; remind?: any; [k: string]: unknown };

export function newOffidiaPage(title: string, blocks: OffidiaBlock[], extra: Record<string, unknown> = {}): OffidiaPage {
  const now = isoNow();
  const t = String(title || '').trim().slice(0, 300) || 'Untitled';
  return { id: uid('p'), title: t, icon: '', parent: null, created: now, updated: now, blocks: blocks.length ? blocks : [{ id: uid('b'), type: 'p', html: '' }], ...extra };
}
export function paragraphBlock(text: string): OffidiaBlock {
  return { id: uid('b'), type: 'p', html: escapeHtml(String(text || '').slice(0, 4000)) };
}
export function todoReminderBlock(text: string, date: string, rm = '0', extra: { repeat?: string; repeatUntil?: string } = {}): OffidiaBlock {
  const clean = String(text || '').trim().slice(0, 200) || 'Reminder';
  const remind: Record<string, unknown> = { date, rm, txt: clean };
  if (extra.repeat) remind.repeat = extra.repeat;
  if (extra.repeatUntil) remind.repeatUntil = extra.repeatUntil;
  return { id: uid('b'), type: 'todo', html: escapeHtml(clean), remind };
}

export async function getLivePage(docId: string, pageId: string): Promise<any | null> {
  if (!docId || !pageId) return null;
  const cur: any = await D().PageModel.findById(pageKey(docId, pageId)).lean();
  if (!cur || cur.state !== 'live' || !cur.data) return null;
  return cur;
}

export async function listLivePages(docId: string): Promise<any[]> {
  return await D().PageModel.find({ docId, state: 'live' }).sort({ pos: 1, _id: 1 }).lean();
}

export async function createPage(docId: string, page: OffidiaPage): Promise<{ pageRev: number; rev: number }> {
  const { DocumentModel, PageModel, bumpDocRev, emitDocRev } = D();
  if (!(await DocumentModel.exists({ _id: docId }))) throw new Error('Document not found');
  const created: any = await PageModel.create({
    _id: pageKey(docId, page.id), docId, pageId: page.id, state: 'live', trashId: null,
    pos: Date.now(), pageRev: 1, data: page,
  });
  const rev = await bumpDocRev(docId);
  emitDocRev(docId, rev);
  return { pageRev: created.pageRev, rev };
}

/** CAS read-merge-write on one live page; returns false when the mutator made no change. */
export async function updatePageData(docId: string, pageId: string, mutate: (page: any) => boolean | void): Promise<{ changed: boolean; rev: number; pageRev: number }> {
  const { PageModel, bumpDocRev, emitDocRev } = D();
  const key = pageKey(docId, pageId);
  for (let attempt = 0; attempt < 4; attempt++) {
    const cur: any = await PageModel.findById(key).lean();
    if (!cur || cur.state !== 'live' || !cur.data) throw new Error('Page not found');
    const next = JSON.parse(JSON.stringify(cur.data));
    const res = mutate(next);
    if (res === false) return { changed: false, rev: 0, pageRev: cur.pageRev };
    const upd: any = await PageModel.findOneAndUpdate(
      { _id: key, pageRev: cur.pageRev },
      { $set: { data: next }, $inc: { pageRev: 1 } },
      { returnDocument: 'after' }
    ).lean();
    if (upd) {
      const rev = await bumpDocRev(docId);
      emitDocRev(docId, rev);
      return { changed: true, rev, pageRev: upd.pageRev };
    }
  }
  throw new Error('Page changed concurrently; retry');
}

function findBlock(page: any, blockId: string): OffidiaBlock | null {
  const walk = (list: any): OffidiaBlock | null => {
    if (!Array.isArray(list)) return null;
    for (const b of list) {
      if (!b) continue;
      if (b.id === blockId) return b;
      const nested = walk(b.children);
      if (nested) return nested;
    }
    return null;
  };
  return walk(page?.blocks);
}

export async function appendBlocks(docId: string, pageId: string, blocks: OffidiaBlock[]): Promise<{ changed: boolean; rev: number; pageRev: number }> {
  const add = blocks.map((b) => JSON.parse(JSON.stringify(b)));
  return await updatePageData(docId, pageId, (page) => {
    if (!Array.isArray(page.blocks)) page.blocks = [];
    const blank = page.blocks.length === 1 && page.blocks[0]?.type === 'p' && !String(page.blocks[0]?.html || '').replace(/<[^>]*>/g, '').trim();
    if (blank) page.blocks.splice(0, 1, ...add);
    else page.blocks.push(...add);
    page.updated = isoNow();
    return true;
  });
}

/** Mark a linked reminder Done: todo block -> checked=true; non-todo block/page remind -> removed. */
export async function markReminderDone(docId: string, pageId: string, blockId: string): Promise<{ changed: boolean; rev: number; pageRev: number }> {
  return await updatePageData(docId, pageId, (page) => {
    if (blockId) {
      const blk = findBlock(page, blockId);
      if (!blk) return false;
      if (blk.type === 'todo') {
        if (blk.checked === true) return false;
        blk.checked = true;
      } else {
        if (!blk.remind) return false;
        delete blk.remind;
      }
      page.updated = isoNow();
      return true;
    }
    if (!page.remind) return false;
    delete page.remind;
    page.updated = isoNow();
    return true;
  });
}

/** Remove remind from a non-repeating reminder when snoozing? No: snooze updates only prefs unless date move needed. */
export async function findInboxPage(docId: string, accountId?: string): Promise<{ pageId: string; created: boolean }> {
  const { PageModel, DocumentModel } = D();
  const acc: any = accountId ? await AlexaAccount.findById(accountId).lean() : null;
  if (acc?.inboxPageId) {
    const cur: any = await PageModel.findById(pageKey(docId, acc.inboxPageId)).lean();
    if (cur && cur.state === 'live' && cur.data) return { pageId: acc.inboxPageId, created: false };
  }
  const pages = await listLivePages(docId);
  const found = pages.find((p: any) => String(p?.data?.title || '').trim().toLowerCase() === 'alexa inbox');
  if (found) {
    if (accountId) await updateAlexaAccount(accountId, { inboxPageId: found.pageId });
    return { pageId: found.pageId, created: false };
  }
  const page = newOffidiaPage('Alexa Inbox', []);
  if (!(await DocumentModel.exists({ _id: docId }))) throw new Error('Document not found');
  await createPage(docId, page);
  if (accountId) await updateAlexaAccount(accountId, { inboxPageId: page.id });
  return { pageId: page.id, created: true };
}

export interface DueReminderRow { key: string; pageId: string; blockId: string; title: string; pageTitle: string; text: string; date: string; at: number; repeat?: string; repeatUntil?: string }
export async function listDueReminders(docId: string, timeZone = 'Asia/Kolkata', now = Date.now()): Promise<DueReminderRow[]> {
  const pages = await listLivePages(docId);
  const out: DueReminderRow[] = [];
  for (const p of pages) {
    const d: any = p.data || {};
    if (d.archived || d.tplEdit) continue;
    if (d.remind && d.remind.date) {
      const at = zonedDateToMs(d.remind.date, timeZone);
      if (at != null) out.push({ key: `page:${p.pageId}|${d.remind.date}|${d.remind.rm || '0'}`, pageId: p.pageId, blockId: '', title: d.title || 'Note', pageTitle: d.title || '', text: String(d.remind.txt || d.title || ''), date: d.remind.date, at, ...(d.remind.repeat ? { repeat: String(d.remind.repeat) } : {}), ...(d.remind.repeatUntil ? { repeatUntil: String(d.remind.repeatUntil) } : {}) });
    }
    for (const b of Array.isArray(d.blocks) ? d.blocks : []) {
      if (!b || !b.remind || !b.remind.date) continue;
      if (b.type === 'todo' && b.checked) continue;
      const at = zonedDateToMs(b.remind.date, timeZone);
      if (at == null) continue;
      out.push({ key: `${b.id}|${b.remind.date}|${b.remind.rm || '0'}|todo`, pageId: p.pageId, blockId: b.id, title: String(b.remind.txt || stripTags(b.html || '') || d.title || 'Reminder'), pageTitle: d.title || '', text: String(b.remind.txt || stripTags(b.html || '') || ''), date: b.remind.date, at, ...(b.remind.repeat ? { repeat: String(b.remind.repeat) } : {}), ...(b.remind.repeatUntil ? { repeatUntil: String(b.remind.repeatUntil) } : {}) });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

function stripTags(s: string): string {
  return String(s || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}
export { stripTags };

/** Local wall-clock `YYYY-MM-DD[THH:MM]` interpreted in the given IANA timeZone (default Asia/Kolkata). */
export function zonedDateToMs(dateLocal: string, timeZone = 'Asia/Kolkata'): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(String(dateLocal || ''));
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]), h = Number(m[4] ?? 9), mi = Number(m[5] ?? 0);
  try {
    // Find UTC instant whose wall-clock in timeZone equals the requested local time.
    const target = Date.UTC(y, mo - 1, d, h, mi, 0);
    let guess = target;
    for (let i = 0; i < 4; i++) {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(guess));
      const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
      const seen = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
      const diff = target - seen;
      if (diff === 0) return guess;
      guess += diff;
    }
    return guess;
  } catch {
    return null;
  }
}

export function formatLocalDateTime(ms: number, timeZone = 'Asia/Kolkata'): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

// ---- Prefs seen / snooze (mirrors src/js/mention-date.js and Android UsagePollService.jsAcked) ----

async function readPrefs(scope: string): Promise<Record<string, any>> {
  const p: any = await D().PrefModel.findById(scope).lean();
  return { ...(p?.data || {}) };
}
async function writePrefs(scope: string, data: Record<string, any>): Promise<void> {
  const { PrefModel } = D();
  const existing: any = await PrefModel.findById(scope).lean();
  if (existing) await PrefModel.findByIdAndUpdate(scope, { $set: { data }, $inc: { rev: 1 } }).lean();
  else await PrefModel.create({ _id: scope, data, rev: 1 });
}

export async function markSeen(docId: string, keys: string[]): Promise<void> {
  const uniq = [...new Set(keys.filter(Boolean))];
  if (!uniq.length) return;
  const data = await readPrefs(docId);
  const seenKey = 'offidia:remind-seen:' + docId;
  const snoozeKey = 'offidia:remind-snooze:' + docId;
  const seen = { ...(data[seenKey] || {}) };
  for (const k of uniq) seen[k] = 'a';
  data[seenKey] = seen;
  if (data[snoozeKey] && typeof data[snoozeKey] === 'object') {
    const sn = { ...data[snoozeKey] };
    for (const k of uniq) delete sn[k];
    if (Object.keys(sn).length) data[snoozeKey] = sn; else delete data[snoozeKey];
  }
  await writePrefs(docId, data);
}

export async function getReminderAckMaps(docId: string): Promise<{ seen: Record<string, string>; snooze: Record<string, number> }> {
  const data = await readPrefs(docId);
  return {
    seen: (data['offidia:remind-seen:' + docId] && typeof data['offidia:remind-seen:' + docId] === 'object') ? data['offidia:remind-seen:' + docId] : {},
    snooze: (data['offidia:remind-snooze:' + docId] && typeof data['offidia:remind-snooze:' + docId] === 'object') ? data['offidia:remind-snooze:' + docId] : {},
  };
}

export async function setSnooze(docId: string, baseKey: string, untilMs: number, clearKeys: string[] = []): Promise<void> {
  if (!baseKey) return;
  const data = await readPrefs(docId);
  const seenKey = 'offidia:remind-seen:' + docId;
  const snoozeKey = 'offidia:remind-snooze:' + docId;
  const spokenKey = 'offidia:remind-spoken:' + docId;
  const snooze = { ...(data[snoozeKey] || {}) };
  for (const k of new Set([baseKey, ...clearKeys.filter(Boolean)])) snooze[k] = untilMs;
  data[snoozeKey] = snooze;
  for (const mk of [seenKey, spokenKey]) {
    if (data[mk] && typeof data[mk] === 'object') {
      const m = { ...data[mk] };
      for (const k of clearKeys.filter(Boolean)) delete m[k];
      if (Object.keys(m).length) data[mk] = m; else delete data[mk];
    }
  }
  await writePrefs(docId, data);
}

// ---- Reminder links & pending confirmations ----

export async function saveReminderLink(doc: {
  alertToken: string; owner: string; alexaUserId: string; docId: string; pageId: string; blockId: string;
  remindKey: string; baseKey: string; text: string; scheduledTime: string;
}): Promise<void> {
  const now = new Date();
  await AlexaReminderLink.findOneAndUpdate(
    { _id: doc.alertToken },
    { $set: { ...doc, status: 'ON', updatedAt: now }, $setOnInsert: { createdAt: now, lastEventTs: 0 } },
    { upsert: true }
  );
}
export async function getReminderLink(alertToken: string): Promise<any | null> {
  return await AlexaReminderLink.findById(alertToken).lean();
}
export async function updateReminderLink(alertToken: string, patch: Record<string, unknown>): Promise<any | null> {
  return await AlexaReminderLink.findByIdAndUpdate(alertToken, { $set: { ...patch, updatedAt: new Date() } }, { returnDocument: 'after' }).lean();
}
export async function setPendingConfirm(doc: {
  alexaUserId: string; owner: string; docId: string; alertToken?: string; pageId: string; blockId: string;
  remindKey: string; baseKey: string; text: string; dueAt?: number; ttlMs?: number;
}): Promise<void> {
  const now = Date.now();
  await AlexaPendingConfirm.findOneAndUpdate(
    { _id: doc.alexaUserId },
    { $set: {
      owner: doc.owner, docId: doc.docId, alertToken: doc.alertToken || '', pageId: doc.pageId || '', blockId: doc.blockId || '',
      remindKey: doc.remindKey || '', baseKey: doc.baseKey || '', text: doc.text || '', dueAt: doc.dueAt || now,
      expiresAt: new Date(now + (doc.ttlMs ?? 30 * 60_000)),
    } },
    { upsert: true }
  );
}
export async function getPendingConfirm(alexaUserId: string): Promise<any | null> {
  return await AlexaPendingConfirm.findOne({ _id: alexaUserId, expiresAt: { $gt: new Date() } }).lean();
}
export async function clearPendingConfirm(alexaUserId: string): Promise<void> {
  await AlexaPendingConfirm.deleteOne({ _id: alexaUserId }).catch(() => {});
}
