// Cloudflare R2 (S3-compatible) blob storage for note assets. Keys are sha256 hex hashes.
// Credentials below are the standing defaults; env overrides them later (explicit '' disables R2).
// FUTURE: move to env-only (R2_ENDPOINT / R2_BUCKET / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY), then rotate.
import { createHash, createHmac } from 'node:crypto';

const ENDPOINT = (process.env.R2_ENDPOINT ?? 'https://c660235aa3936337ca437f9a83f557a4.r2.cloudflarestorage.com').replace(/\/+$/, '');
const BUCKET = process.env.R2_BUCKET ?? 'offidia';
const ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID ?? '3d0640834970204ac09610ef943652df';
const SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY ?? 'e11de8a79f69eaed26f00877946292859a7792d3426b0ec786d2738f64963b68';

export const r2Enabled = !!(ENDPOINT && BUCKET && ACCESS_KEY_ID && SECRET_ACCESS_KEY);
export const r2Bucket = BUCKET;

const EMPTY_HASH = createHash('sha256').update('').digest('hex');
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();
const sha256Hex = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

function authHeaders(method: string, key: string, payloadHash: string, canonicalQuery = ''): Record<string, string> {
  const d = new Date();
  const amzDate = d.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const datestamp = amzDate.slice(0, 8);
  const uri = key ? `/${BUCKET}/${key}` : `/${BUCKET}`;
  const canonicalHeaders = `host:${new URL(ENDPOINT).host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [method, uri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${datestamp}/auto/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac('AWS4' + SECRET_ACCESS_KEY, datestamp), 'auto'), 's3'), 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  return {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    authorization: `AWS4-HMAC-SHA256 Credential=${ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

async function r2Request(method: string, key: string, init: { body?: Buffer; contentType?: string; range?: string; timeoutMs?: number; signal?: AbortSignal; query?: Record<string, string> } = {}): Promise<Response> {
  const payloadHash = init.body ? sha256Hex(init.body) : EMPTY_HASH;
  const qs = init.query ? Object.keys(init.query).sort().map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(init.query![k])}`).join('&') : '';
  const headers: Record<string, string> = { ...authHeaders(method, key, payloadHash, qs) };
  if (init.contentType) headers['content-type'] = init.contentType;
  if (init.range) headers.range = init.range;
  return fetch(`${ENDPOINT}/${BUCKET}${key ? '/' + key : ''}${qs ? '?' + qs : ''}`, {
    method,
    headers,
    body: init.body,
    signal: init.signal ?? (init.timeoutMs ? AbortSignal.timeout(init.timeoutMs) : undefined),
  });
}

// Throws on anything but 200/404, so callers can tell "absent" from "unreachable or rejected credentials".
export async function r2Has(key: string): Promise<boolean> {
  const res = await r2Request('HEAD', key, { timeoutMs: 10000 });
  if (res.status === 200) return true;
  if (res.status === 404) return false;
  throw new Error(`r2 head failed: HTTP ${res.status}`);
}

// Resolves true only when a new object was stored (false = already present): callers maintain the usage counter from this.
export async function r2Put(key: string, buf: Buffer, mime: string, opts?: { skipHeadCheck?: boolean }): Promise<boolean> {
  if (!opts?.skipHeadCheck && await r2Has(key).catch(() => false)) return false; // Callers that already HEADed (content-addressed keys) skip the duplicate check; the usage counter then relies on their result
  const res = await r2Request('PUT', key, { body: buf, contentType: mime || 'application/octet-stream', timeoutMs: 300000 });
  if (!res.ok) throw new Error(`r2 put failed: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
  return true;
}

// Abort applies until the response headers arrive; the body keeps streaming, so large media is not cut off.
export async function r2Get(key: string, range?: string): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try { return await r2Request('GET', key, { range, signal: ctl.signal }); }
  finally { clearTimeout(timer); }
}

// Real bucket usage: sum of every object's Size via ListObjectsV2 pagination (no quota constants).
export async function r2ListUsage(): Promise<{ bytes: number; objects: number }> {
  let bytes = 0, objects = 0, token = '';
  for (let page = 0; page < 100; page++) {
    const query: Record<string, string> = { 'list-type': '2', 'max-keys': '1000' };
    if (token) query['continuation-token'] = token;
    const res = await r2Request('GET', '', { query, timeoutMs: 30000 });
    if (!res.ok) throw new Error(`r2 list failed: HTTP ${res.status}`);
    const xml = await res.text();
    for (const m of xml.matchAll(/<Size>(\d+)<\/Size>/g)) bytes += Number(m[1]);
    objects += (xml.match(/<Contents>/g) || []).length;
    if (!/<IsTruncated>true<\/IsTruncated>/.test(xml)) break;
    const next = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
    token = next ? next[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&') : '';
    if (!token) break;
  }
  return { bytes, objects };
}

export async function r2Delete(key: string): Promise<void> {
  const res = await r2Request('DELETE', key, { timeoutMs: 30000 });
  if (!res.ok && res.status !== 404) throw new Error(`r2 delete failed: HTTP ${res.status}`);
}
