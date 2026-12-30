// Alexa Custom Skill request verification: SignatureCertChainUrl + Signature-256 + timestamp + applicationId.
// Per https://developer.amazon.com/en-US/docs/alexa/custom-skills/host-a-custom-skill-as-a-web-service.html
// Dependency-free: node:crypto X509Certificate verification over the exact raw request body.
import { X509Certificate, verify as cryptoVerify } from 'node:crypto';

export type AlexaVerifyDeps = {
  fetchCertChain?: (url: string) => Promise<string>;
  now?: () => number;
};

export type AlexaVerifyResult =
  | { ok: true; body: any }
  | { ok: false; status: number; reason: string };

const CERT_URL_PREFIX = 'https://s3.amazonaws.com/echo.api/';
const TIMESTAMP_TOLERANCE_MS = 150_000;
const CERT_CACHE_MAX = 32;
const certCache = new Map<string, { chain: string; expiresAt: number }>();

function validCertUrl(raw: string): boolean {
  if (typeof raw !== 'string' || !raw) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    if (u.hostname !== 's3.amazonaws.com') return false;
    if (u.port && u.port !== '443') return false;
    if (!u.pathname.startsWith('/echo.api/')) return false;
    // Reject credentials, fragments and query params (Amazon spec: https://s3.amazonaws.com/echo.api/...)
    if (u.username || u.password || u.hash || u.search) return false;
    return u.href.startsWith(CERT_URL_PREFIX) || u.href.startsWith('https://s3.amazonaws.com:443/echo.api/');
  } catch {
    return false;
  }
}

async function defaultFetchCertChain(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error('cert fetch HTTP ' + res.status);
  return await res.text();
}

function pemBlocks(chain: string): string[] {
  const out: string[] = [];
  const re = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(chain))) out.push(m[0]);
  return out;
}

function sanHasEchoApi(cert: X509Certificate): boolean {
  const san = cert.subjectAltName || '';
  // Node formats SAN as comma-separated entries like "DNS:echo.api.amazon.com, DNS:..."
  return san.split(',').map((s) => s.trim().toLowerCase()).includes('dns:echo.api.amazon.com');
}

async function certChainFor(url: string, deps: AlexaVerifyDeps, nowMs: number): Promise<{ chain: string; startsAt: number } | null> {
  const cached = certCache.get(url);
  if (cached && nowMs < cached.expiresAt) return { chain: cached.chain, startsAt: nowMs };
  let chain: string;
  try {
    chain = deps.fetchCertChain ? await deps.fetchCertChain(url) : await defaultFetchCertChain(url);
  } catch {
    return null;
  }
  if (typeof chain !== 'string' || !chain.includes('BEGIN CERTIFICATE')) return null;
  if (certCache.size >= CERT_CACHE_MAX) {
    const oldest = certCache.keys().next().value;
    if (oldest) certCache.delete(oldest);
  }
  let expiresAt = nowMs + 60_000;
  try {
    const blocks = pemBlocks(chain);
    if (blocks.length) {
      const leaf = new X509Certificate(blocks[0]);
      const certEnd = Date.parse(leaf.validTo);
      if (Number.isFinite(certEnd)) expiresAt = Math.min(certEnd, nowMs + 6 * 3600_000);
    }
  } catch { /* bounds fall back to 60 s */ }
  certCache.set(url, { chain, expiresAt: Math.max(expiresAt, nowMs + 5_000) });
  return { chain, startsAt: nowMs };
}

export async function verifyAlexaRequest(
  headers: Headers | Record<string, string | undefined>,
  rawBody: string,
  expectedSkillId: string,
  deps: AlexaVerifyDeps = {}
): Promise<AlexaVerifyResult> {
  const h = (name: string): string => {
    if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(name) || '';
    const map = headers as Record<string, string | undefined>;
    const key = Object.keys(map).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? String(map[key] || '') : '';
  };
  const certUrl = h('SignatureCertChainUrl');
  const sig256 = h('Signature-256');
  if (!validCertUrl(certUrl)) return { ok: false, status: 400, reason: 'invalid cert chain url' };
  if (!sig256) return { ok: false, status: 401, reason: 'missing Signature-256' };
  if (typeof rawBody !== 'string' || !rawBody) return { ok: false, status: 400, reason: 'empty body' };
  if (!expectedSkillId) return { ok: false, status: 503, reason: 'skill id not configured' };

  const nowMs = deps.now ? deps.now() : Date.now();
  const fetched = await certChainFor(certUrl, deps, nowMs);
  if (!fetched) return { ok: false, status: 400, reason: 'cert chain unavailable' };
  const blocks = pemBlocks(fetched.chain);
  if (!blocks.length) return { ok: false, status: 400, reason: 'cert chain has no certificate' };

  let leaf: X509Certificate;
  try {
    leaf = new X509Certificate(blocks[0]);
    if (!(nowMs >= Date.parse(leaf.validFrom) && nowMs <= Date.parse(leaf.validTo))) {
      return { ok: false, status: 400, reason: 'certificate not valid at this time' };
    }
    if (!sanHasEchoApi(leaf)) return { ok: false, status: 400, reason: 'certificate SAN mismatch' };
    // Verify chain linkage when intermediates are supplied; the S3 echo.api prefix + SAN pins Amazon's leaf.
    if (blocks.length > 1) {
      let current = leaf;
      for (let i = 1; i < blocks.length; i++) {
        const issuer = new X509Certificate(blocks[i]);
        if (!current.checkIssued(issuer) || !current.verify(issuer.publicKey)) {
          return { ok: false, status: 400, reason: 'certificate chain invalid' };
        }
        current = issuer;
      }
    }
  } catch {
    return { ok: false, status: 400, reason: 'certificate parse error' };
  }

  let sigOk = false;
  try {
    sigOk = cryptoVerify('sha256', Buffer.from(rawBody, 'utf8'), leaf.publicKey, Buffer.from(sig256, 'base64'));
  } catch {
    sigOk = false;
  }
  if (!sigOk) return { ok: false, status: 401, reason: 'bad request signature' };

  let body: any;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400, reason: 'invalid JSON' };
  }
  if (!body || typeof body !== 'object') return { ok: false, status: 400, reason: 'invalid envelope' };

  const ts = body?.request?.timestamp;
  const tsMs = typeof ts === 'string' ? Date.parse(ts) : NaN;
  if (!Number.isFinite(tsMs) || Math.abs(nowMs - tsMs) > TIMESTAMP_TOLERANCE_MS) {
    return { ok: false, status: 400, reason: 'stale request timestamp' };
  }

  const appIds: string[] = [];
  const sysApp = body?.context?.System?.application?.applicationId;
  const sesApp = body?.session?.application?.applicationId;
  if (typeof sysApp === 'string' && sysApp) appIds.push(sysApp);
  if (typeof sesApp === 'string' && sesApp) appIds.push(sesApp);
  // The official Skill Messaging delivery example has no System.application block; signature + timestamp still gate it.
  const reqType = String(body?.request?.type || '');
  if (!appIds.length && reqType !== 'Messaging.MessageReceived') return { ok: false, status: 400, reason: 'missing applicationId' };
  if (appIds.some((id) => id !== expectedSkillId)) return { ok: false, status: 401, reason: 'applicationId mismatch' };

  return { ok: true, body };
}

/** Test hook: drop cached certificate chains. */
export function clearAlexaCertCache(): void {
  certCache.clear();
}
