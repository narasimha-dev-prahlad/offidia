import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme } from 'react-native';
import type { Doc, Page, Prefs } from './types';
import { seedDoc } from './seed';
import { apiCheckAssets, apiGetDoc, apiHealth, apiListDocs, apiPutAsset, apiPutMeta, apiPutPage } from './api';
import { changedPropKeys, pageById, runAutomations } from './lib';

export const DEFAULT_SERVER = 'https://offidia.advancequiz.cloud';
const PREF_KEY = 'offidia-uniwind:prefs';
const docKey = (id: string) => 'offidia-uniwind:doc:' + id;

function lsGet(k: string): string | null { try { return typeof localStorage !== 'undefined' ? localStorage.getItem(k) : null; } catch { return null; } }
function lsSet(k: string, v: string | null) { try { if (typeof localStorage !== 'undefined') { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } } catch { /* private mode */ } }
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function defaultPrefs(): Prefs {
  return {
    serverBase: DEFAULT_SERVER,
    token: '',
    docId: '',
    dark: 'system',
    aiBase: 'https://api.commandcode.ai/provider/v1',
    aiKey: '',
    aiModel: 'deepseek/deepseek-v4.1-flash',
    fcmToken: '',
    seenReminders: {},
  };
}

function loadPrefs(): Prefs {
  try {
    const raw = lsGet(PREF_KEY);
    if (!raw) return defaultPrefs();
    return { ...defaultPrefs(), ...JSON.parse(raw) };
  } catch { return defaultPrefs(); }
}

type SyncState = 'off' | 'connecting' | 'on' | 'saving' | 'saved' | 'error';

type Store = {
  doc: Doc;
  prefs: Prefs;
  setPrefs: (patch: Partial<Prefs>) => void;
  dark: boolean;
  sync: SyncState;
  syncMsg: string;
  serverDocs: { docId: string; title: string; icon?: string; pageCount?: number }[];
  commit: (mut: (d: Doc) => Doc | void, undoable?: boolean) => void;
  updatePage: (pageId: string, mut: (p: Page) => Page | void) => void;
  flushSync: () => Promise<boolean>;
  reloadDoc: (docId: string) => Promise<boolean>;
  undo: () => void;
  canUndo: boolean;
  assetUrl: (key: string) => string | undefined;
  uploadAsset: (key: string, dataUrl: string) => Promise<boolean>;
  setDocAsset: (key: string, dataUrl: string) => void;
};

const Ctx = createContext<Store | null>(null);
export function useStore(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside provider');
  return v;
}

function collectSyncPages(doc: Doc): { page: Page; state: string; trashId: string | null }[] {
  const out: { page: Page; state: string; trashId: string | null }[] = [];
  for (const p of doc.pages || []) out.push({ page: p, state: 'live', trashId: null });
  for (const e of doc.trash || []) for (const p of e.pages || []) out.push({ page: p, state: 'trash', trashId: e.id });
  for (const e of doc.templates || []) for (const p of e.pages || []) out.push({ page: p, state: 'template', trashId: e.id });
  return out;
}

function metaOf(doc: Doc, manifest: Record<string, string>) {
  return {
    title: doc.title, icon: doc.icon, home: doc.home, modified: doc.modified,
    trashDays: doc.trashDays, people: doc.people, emojis: doc.emojis,
    trashEntries: (doc.trash || []).map(({ pages, ...e }: any) => e),
    templatesEntries: (doc.templates || []).map(({ pages, ...e }: any) => e),
    assetsManifest: manifest,
  };
}

function pageSyncHash(item: { page: Page; state: string; trashId: string | null }): string {
  return item.state + '|' + (item.trashId || '') + '|' + JSON.stringify(item.page);
}
function assetHashesOf(page: any, manifest: Record<string, string>): string[] {
  const refs = new Set<string>();
  for (const m of JSON.stringify(page).matchAll(/asset:([A-Za-z0-9_-]+)/g)) refs.add(m[1]);
  return [...refs].map((k) => manifest[k]).filter(Boolean);
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const systemDark = useColorScheme() === 'dark';
  const [prefs, setPrefsState] = useState<Prefs>(() => loadPrefs());
  const [doc, setDoc] = useState<Doc>(() => {
    const p = loadPrefs();
    const id = p.docId || 'offidia-demo';
    try {
      const raw = lsGet(docKey(id));
      if (raw) { const d = JSON.parse(raw); if (d && Array.isArray(d.pages)) return d; }
    } catch { /* fall through */ }
    return seedDoc();
  });
  const [sync, setSync] = useState<SyncState>('off');
  const [syncMsg, setSyncMsg] = useState('');
  const [serverDocs, setServerDocs] = useState<Store['serverDocs']>([]);
  const [canUndo, setCanUndo] = useState(false);

  const docRef = useRef(doc);
  docRef.current = doc;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const pageRevs = useRef<Record<string, number>>({});
  const syncedHash = useRef<Record<string, string>>({});
  const syncedMetaHash = useRef('');
  const docRev = useRef<number | null>(null);
  const manifest = useRef<Record<string, string>>({});
  const undoStack = useRef<string[]>([]);
  const saveTimer = useRef<any>(null);
  const booted = useRef(false);

  const dark = prefs.dark === 'system' ? systemDark : prefs.dark === 'dark';

  const setPrefs = useCallback((patch: Partial<Prefs>) => {
    setPrefsState((prev) => {
      const next = { ...prev, ...patch };
      lsSet(PREF_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const persistLocal = useCallback((d: Doc) => { lsSet(docKey(d.docId), JSON.stringify(d)); }, []);

  const commit = useCallback((mut: (d: Doc) => Doc | void, undoable = true) => {
    const prev = docRef.current;
    if (undoable) {
      undoStack.current.push(JSON.stringify(prev));
      if (undoStack.current.length > 60) undoStack.current.shift();
      setCanUndo(true);
    }
    const next = clone(prev);
    const r = mut(next);
    const out: Doc = (r && typeof r === 'object' && 'pages' in r) ? (r as Doc) : next;
    out.modified = new Date().toISOString();
    docRef.current = out;
    setDoc(out);
    persistLocal(out);
  }, [persistLocal]);

  const updatePage = useCallback((pageId: string, mut: (p: Page) => Page | void) => {
    commit((d) => {
      const p = (d.pages || []).find((x) => x.id === pageId);
      if (!p) return;
      const before = p.updated;
      const propsBefore = p.props ? { ...p.props } : undefined;
      const r = mut(p);
      if (r && typeof r === 'object') Object.assign(p, r);
      // Database automations: edit triggers fire once per actually-changed prop (automation-set values do not retrigger).
      if (p.parent) {
        const dbPage = pageById(d, p.parent);
        if (dbPage?.db?.automations?.length) {
          for (const key of changedPropKeys(propsBefore, p.props)) {
            runAutomations(d, dbPage, p, { type: 'edit', prop: key });
          }
        }
      }
      if (p.updated === before) p.updated = new Date().toISOString();
    });
  }, [commit]);

  const undo = useCallback(() => {
    const last = undoStack.current.pop();
    setCanUndo(undoStack.current.length > 0);
    if (!last) return;
    try {
      const d = JSON.parse(last) as Doc;
      docRef.current = d;
      setDoc(d);
      persistLocal(d);
    } catch { /* ignore */ }
  }, [persistLocal]);

  const flushSync = useCallback(async (): Promise<boolean> => {
    const p = prefsRef.current;
    const base = (p.serverBase || '').replace(/\/$/, '');
    if (!base) { setSync('off'); return false; }
    const d = docRef.current;
    setSync('saving');
    try {
      const all = collectSyncPages(d);
      const liveIds = new Set(all.map((x) => x.page.id));
      for (const id of Object.keys(syncedHash.current)) {
        if (!liveIds.has(id)) {
          await apiPutPage(base, d.docId, id, { basePageRev: pageRevs.current[id] ?? 0, page: null, gone: true, state: 'live' }, p.token || undefined);
          pageRevs.current[id] = 0;
          delete syncedHash.current[id];
        }
      }
      let sawConflict = false;
      for (const item of all) {
        const h = pageSyncHash(item);
        if (syncedHash.current[item.page.id] === h) continue;
        const res = await apiPutPage(base, d.docId, item.page.id, { basePageRev: pageRevs.current[item.page.id] ?? 0, page: item.page, state: item.state, trashId: item.trashId, assetHashes: assetHashesOf(item.page, manifest.current) }, p.token || undefined);
        if (res?.pageRev != null) pageRevs.current[item.page.id] = res.pageRev;
        if (res?.rev != null) docRev.current = res.rev;
        if (res?.conflict) sawConflict = true;
        syncedHash.current[item.page.id] = h;
      }
      const meta = metaOf(d, manifest.current);
      const mh = JSON.stringify(meta);
      if (syncedMetaHash.current !== mh) {
        const putMeta = (baseRev: number | undefined) => apiPutMeta(base, d.docId, { baseRev, meta }, p.token || undefined);
        try {
          const res = await putMeta(docRev.current ?? undefined);
          if (res?.rev != null) docRev.current = res.rev;
          if (res?.conflict) sawConflict = true;
        } catch (e: any) {
          if (!e || e.status !== 409 || e.rev == null) throw e;
          const res = await putMeta(e.rev);
          if (res?.rev != null) docRev.current = res.rev;
          sawConflict = true;
        }
        syncedMetaHash.current = mh;
      }
      setSync('saved');
      setSyncMsg(sawConflict ? 'Conflict — server kept a copy in History' : '');
      return true;
    } catch (e: any) {
      setSync('error');
      setSyncMsg(e?.message || 'Sync failed');
      return false;
    }
  }, []);

  const reloadDoc = useCallback(async (docId: string): Promise<boolean> => {
    const p = prefsRef.current;
    const base = (p.serverBase || '').replace(/\/$/, '');
    if (!base || !docId) return false;
    setSync('connecting');
    try {
      const h = await apiHealth(base);
      if (!h?.ok) throw new Error('Server health check failed');
      const joined = await apiGetDoc(base, docId, p.token || undefined);
      const sdoc = (joined?.doc || joined) as Doc;
      if (!sdoc || !Array.isArray(sdoc.pages)) throw new Error('Bad document payload');
      if (typeof sdoc.trashDays === 'number' && sdoc.trashDays > 0 && Array.isArray(sdoc.trash)) {
        const cutoff = Date.now() - sdoc.trashDays * 86400000;
        sdoc.trash = sdoc.trash.filter((e: any) => { const t = new Date(e.at || '').getTime(); return isNaN(t) || t >= cutoff; });
      }
      docRev.current = typeof joined?.rev === 'number' ? joined.rev : null;
      pageRevs.current = { ...(joined?.pageRevs || {}) };
      manifest.current = { ...(joined?.assetsManifest || {}) };
      syncedHash.current = {};
      for (const x of collectSyncPages(sdoc)) syncedHash.current[x.page.id] = pageSyncHash(x);
      syncedMetaHash.current = JSON.stringify(metaOf(sdoc, manifest.current));
      // Preserve offline-uploaded dataURL assets (server doc carries assets:{} + manifest hashes)
      const localAssets = (docRef.current.assets || {}) as Record<string, string>;
      if (Object.keys(localAssets).length) sdoc.assets = { ...localAssets, ...(sdoc.assets || {}) };
      docRef.current = sdoc;
      setDoc(sdoc);
      persistLocal(sdoc);
      setPrefs({ docId });
      setSync('saved');
      setSyncMsg('');
      return true;
    } catch (e: any) {
      setSync('error');
      setSyncMsg(e?.message || 'Server unreachable');
      return false;
    }
  }, [persistLocal, setPrefs]);

  // Boot: probe server, list docs, load chosen doc; seed stays if server is down.
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    (async () => {
      const p = prefsRef.current;
      const base = (p.serverBase || '').replace(/\/$/, '');
      if (!base) return;
      try {
        const h = await apiHealth(base);
        if (!h?.ok) { setSync('off'); return; }
        const list = await apiListDocs(base, p.token || undefined).catch(() => []);
        setServerDocs(list);
        const wanted = p.docId && list.some((x) => x.docId === p.docId) ? p.docId : list[0]?.docId;
        if (wanted) {
          // Pending local edits for the SAME notebook flush first (server snapshots differing pages as conflict versions), then server copy loads.
          if (docRef.current.docId === wanted && lsGet(docKey(wanted))) {
            await flushSync().catch(() => false);
          }
          await reloadDoc(wanted);
        } else setSync('off');
      } catch { setSync('off'); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced autosave: local doc is source while typing; server gets diffs.
  useEffect(() => {
    if (sync !== 'on' && sync !== 'saved' && sync !== 'saving' && sync !== 'error') return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { void flushSync(); }, 1200);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [doc, sync, flushSync]);

  const setDocAsset = useCallback((key: string, dataUrl: string) => {
    commit((d) => { d.assets = { ...(d.assets || {}), [key]: dataUrl }; }, false);
  }, [commit]);

  const uploadAsset = useCallback(async (key: string, dataUrl: string): Promise<boolean> => {
    const p2 = prefsRef.current;
    const base = (p2.serverBase || '').replace(/\/$/, '');
    if (!base) return false;
    try {
      const comma = dataUrl.indexOf(',');
      if (comma < 0 || !dataUrl.startsWith('data:')) return false;
      const mime = dataUrl.slice(5, comma).split(';')[0] || 'application/octet-stream';
      const bin = atob(dataUrl.slice(comma + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
      const chk = await apiCheckAssets(base, [hash], p2.token || undefined);
      const missing: string[] = Array.isArray(chk?.missing) ? chk.missing : [hash];
      if (missing.includes(hash)) await apiPutAsset(base, hash, mime, bytes.buffer, p2.token || undefined);
      manifest.current[key] = hash;
      syncedMetaHash.current = '';
      return true;
    } catch { return false; }
  }, []);

  const assetUrl = useCallback((key: string): string | undefined => {
    if (!key) return undefined;
    if (/^https?:|^data:/.test(key)) return key;
    if (key.startsWith('asset:')) {
      const local = docRef.current.assets?.[key.slice(6)];
      if (local) return local;
    }
    if (key.startsWith('asset:')) {
      const k = key.slice(6);
      const hash = manifest.current[k];
      const base = (prefsRef.current.serverBase || '').replace(/\/$/, '');
      return hash && base ? `${base}/api/assets/${hash}` : undefined;
    }
    return key;
  }, []);

  const value: Store = useMemo(() => ({
    doc, prefs, setPrefs, dark, sync, syncMsg, serverDocs,
    commit, updatePage, flushSync, reloadDoc, undo, canUndo, assetUrl, uploadAsset, setDocAsset,
  }), [doc, prefs, setPrefs, dark, sync, syncMsg, serverDocs, commit, updatePage, flushSync, reloadDoc, undo, canUndo, assetUrl, uploadAsset, setDocAsset]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
