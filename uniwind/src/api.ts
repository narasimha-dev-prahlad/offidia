// Offidia MongoDB server client — same endpoints as src/js/sync-mongo.js (desktop).
export type ServerDocList = { docId: string; title: string; icon?: string; modified?: string; rev?: number; pageCount?: number };

async function fetchJson(base: string, path: string, opt: { token?: string; method?: string; body?: any; timeoutMs?: number } = {}): Promise<any> {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), opt.timeoutMs ?? 10000) : null;
  try {
    const headers: Record<string, string> = {};
    if (opt.token) headers.Authorization = 'Bearer ' + opt.token;
    let body: any = opt.body;
    if (body instanceof ArrayBuffer || (typeof Uint8Array !== 'undefined' && body instanceof Uint8Array)) { /* raw bytes passthrough */ }
    else if (body !== undefined && typeof body !== 'string') { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    const res = await fetch(base.replace(/\/$/, '') + path, { method: opt.method || 'GET', headers, body, signal: ctl ? ctl.signal : undefined });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const msg = data?.error?.message || ('HTTP ' + res.status);
      const err = new Error(msg) as any;
      err.status = res.status;
      err.code = data?.error?.code || '';
      err.rev = data?.rev;
      throw err;
    }
    return data;
  } finally { if (timer) clearTimeout(timer); }
}

export const apiHealth = (base: string) => fetchJson(base, '/api/health', { timeoutMs: 5000 });
export const apiListDocs = async (base: string, token?: string): Promise<ServerDocList[]> => {
  const r = await fetchJson(base, '/api/docs', { token, timeoutMs: 8000 });
  return Array.isArray(r?.docs) ? r.docs : [];
};
export const apiGetDoc = (base: string, docId: string, token?: string) =>
  fetchJson(base, '/api/docs/' + encodeURIComponent(docId), { token, timeoutMs: 15000 });
export const apiPutPage = (base: string, docId: string, pageId: string, body: any, token?: string) =>
  fetchJson(base, `/api/docs/${encodeURIComponent(docId)}/pages/${encodeURIComponent(pageId)}`, { token, method: 'PUT', body, timeoutMs: 15000 });
export const apiPutMeta = (base: string, docId: string, body: any, token?: string) =>
  fetchJson(base, `/api/docs/${encodeURIComponent(docId)}/meta`, { token, method: 'PUT', body, timeoutMs: 10000 });
export const apiGetChats = (base: string, docId: string, token?: string) =>
  fetchJson(base, `/api/chats/${encodeURIComponent(docId)}`, { token, timeoutMs: 8000 });
export const apiPutChats = (base: string, docId: string, chats: any[], token?: string) =>
  fetchJson(base, `/api/chats/${encodeURIComponent(docId)}`, { token, method: 'PUT', body: { chats }, timeoutMs: 10000 });
export const apiListVersions = (base: string, docId: string, token?: string) =>
  fetchJson(base, `/api/docs/${encodeURIComponent(docId)}/versions?meta=1`, { token, timeoutMs: 10000 });

export const apiCheckAssets = (base: string, hashes: string[], token?: string) =>
  fetchJson(base, '/api/assets/check', { token, method: 'POST', body: { hashes }, timeoutMs: 10000 });
export const apiPutAsset = (base: string, hash: string, mime: string, bytes: ArrayBuffer, token?: string) =>
  fetchJson(base, '/api/assets/' + hash + '?mime=' + encodeURIComponent(mime), { token, method: 'PUT', body: bytes, timeoutMs: 60000 });
export const apiImportDoc = (base: string, docId: string, doc: any, token?: string) =>
  fetchJson(base, '/api/docs/' + encodeURIComponent(docId) + '/import', { token, method: 'POST', body: { doc }, timeoutMs: 30000 });
export const apiGetMetaRev = (base: string, docId: string, token?: string) =>
  fetchJson(base, '/api/docs/' + encodeURIComponent(docId) + '/meta-rev', { token, timeoutMs: 8000 });
