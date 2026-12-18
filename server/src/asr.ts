// Server-side ASR: short-lived WS tickets + provider frame proxies + batch transcription.
// Keys stay server-side (resolveMetaKey/resolveGeminiKeys decrypt per-owner keys here);
// exception: /api/asr/gemini-key temp-issues one key for the opt-in browser-mode toggle.
import { createHash, randomBytes } from 'node:crypto';

export const ASR_TICKET_TTL_MS = 120000;
export const GEMINI_LIVE_MODELS = ['gemini-transcribe-live-1', 'gemini-3.5-transcribe-live'];
const GEMINI_ADVANCE_CODES = [1008, 1011, 1006, 1012, 1013];
const META_ASR_URL = 'wss://api.meta.ai/v1/asr/realtime';
const GEMINI_WS_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta/models';
// Google AI Studio doc shape for transcription: :streamGenerateContent?key= +
// generationConfig.audioTranscriptionConfig.wordTimestamp (no VERBATIM mode on this endpoint).
const TRANSCRIBE_PROMPT = 'Transcribe this audio verbatim in the language spoken. Output only the transcript text: no timestamps, no commentary, no translation. Preserve paragraphs.';

export interface AsrTicketEntry { owner: string; provider: 'meta' | 'gemini'; model: string; lang: string; exp: number }
const tickets = new Map<string, AsrTicketEntry>();
const ticketHash = (t: string) => createHash('sha256').update(t).digest('hex');

export function mintAsrTicket(entry: Omit<AsrTicketEntry, 'exp'>): { ticket: string; expiresInSec: number } {
  const ticket = randomBytes(32).toString('base64url');
  tickets.set(ticketHash(ticket), { ...entry, exp: Date.now() + ASR_TICKET_TTL_MS });
  return { ticket, expiresInSec: ASR_TICKET_TTL_MS / 1000 };
}
function liveEntry(hash: string): AsrTicketEntry | null {
  const e = tickets.get(hash);
  if (!e) return null;
  if (e.exp <= Date.now()) { tickets.delete(hash); return null; }
  return e;
}
export function peekAsrTicket(ticket: string): AsrTicketEntry | null {
  if (!ticket || ticket.length > 128) return null;
  if (tickets.size > 512) for (const [k, v] of tickets) if (v.exp <= Date.now()) tickets.delete(k);
  return liveEntry(ticketHash(ticket));
}
export function consumeAsrTicket(ticket: string): AsrTicketEntry | null {
  if (!ticket || ticket.length > 128) return null;
  const h = ticketHash(ticket); const e = liveEntry(h);
  if (e) tickets.delete(h); // single-use: consumed at WS upgrade
  return e;
}

export function metaLanguageBias(lang: string): string[] {
  const l = (lang || '').trim();
  if (l === 'en-IN') return ['English'];
  if (l === 'gu-IN') return ['Gujarati', 'Bengali'];
  return ['Bengali', 'English'];
}
export function metaHandshake(key: string, lang: string) {
  return {
    authorization: { accessToken: 'Bearer ' + key },
    audioEncoding: 'PCM_24KHZ',
    model: 'muse-voice-transcribe-1.0',
    mode: 'PUSH_TO_TALK',
    partialMode: 'CUMULATIVE',
    emitAudioProgress: false,
    languageBias: metaLanguageBias(lang),
    keywords: ['Offidia', 'Blinkit'],
  };
}
export function geminiSetupFrame(model: string) {
  return JSON.stringify({ setup: { model: 'models/' + model, generationConfig: { responseModalities: ['TEXT'] }, inputAudioTranscription: { languageCodes: [], mode: 'VERBATIM' } } });
}
// 1005/1006/1015 are reserved: sending them makes the browser report a bare 1006 with no
// reason, which hid every upstream failure. Map them (and anything invalid) to 1011 + a reason.
const RESERVED_CLOSE = new Set([1005, 1006, 1015]);
const validClose = (code: unknown): number => {
  const n = Number(code);
  if (!Number.isInteger(n) || RESERVED_CLOSE.has(n)) return 1011;
  return (n >= 1000 && n <= 1014) || (n >= 3000 && n <= 4999) ? n : 1011;
};
const closeReason = (what: string, code: unknown): string => {
  const n = Number(code);
  const why = !Number.isInteger(n) ? 'network' : RESERVED_CLOSE.has(n) ? 'network' : 'provider';
  return (what + ' ' + why + ' ' + (Number.isInteger(n) ? n : '?')).slice(0, 100);
};
const otherLive = (m: string) => (m === 'gemini-3.5-transcribe-live' ? 'gemini-transcribe-live-1' : 'gemini-3.5-transcribe-live');
export function geminiLiveSlots(model: string, keys: string[]): Array<{ model: string; key: string }> {
  const models = [model, otherLive(model)];
  const slots: Array<{ model: string; key: string }> = [];
  for (const key of (keys || []).filter(Boolean)) for (const m of models) slots.push({ model: m, key });
  return slots;
}

type Upstream = {
  readyState: number;
  send: (d: any) => void;
  close: (code?: number, reason?: string) => void;
  onopen: ((e?: any) => void) | null;
  onmessage: ((e: any) => void) | null;
  onclose: ((e: any) => void) | null;
  onerror: ((e?: any) => void) | null;
};
type Client = { send: (d: any) => void; close: (code?: number, reason?: string) => void };
type Factory = (url: string) => Upstream;
const defaultFactory: Factory = (url) => new WebSocket(url) as unknown as Upstream;
const MAX_QUEUE = 360;

// One proxied dictation session. Client frames forward to upstream; upstream frames
// forward verbatim to client. Gemini slots advance server-side pre-transcript.
export function asrProxySession(client: Client, opts: {
  provider: 'meta' | 'gemini';
  metaKey?: string; lang?: string;
  geminiModel?: string; geminiKeys?: string[];
  upstreamFactory?: Factory;
  onClose?: (code: number) => void;
}) {
  const factory = opts.upstreamFactory || defaultFactory;
  let up: Upstream | null = null;
  let upReady = false, dead = false, clientEnded = false, gotTranscript = false;
  let queue: any[] = [];
  let slots = opts.provider === 'gemini' ? geminiLiveSlots(opts.geminiModel || '', opts.geminiKeys || []) : [];
  let slotIdx = 0;
  const end = (code: number) => {
    if (dead) return; dead = true;
    queue = [];
    try { up?.close(); } catch { /* gone */ }
    up = null;
    const safe = validClose(code);
    try { client.close(safe, closeReason(opts.provider, code)); } catch { /* gone */ }
    if (opts.onClose) opts.onClose(code);
  };
  const flush = () => { const q = queue; queue = []; for (const f of q) { try { up?.send(f); } catch { /* gone */ } } };
  const dialMeta = () => {
    const uuid = (globalThis as any).crypto?.randomUUID ? (globalThis as any).crypto.randomUUID() : String(Date.now()) + Math.random();
    try { up = factory(META_ASR_URL + '?sessionId=' + uuid); } catch { end(1011); return; }
    up.onopen = () => { upReady = true; try { up?.send(JSON.stringify(metaHandshake(opts.metaKey || '', opts.lang || ''))); } catch { end(1011); return; } flush(); };
    up.onmessage = (e) => { try { client.send(e.data); } catch { end(1011); } };
    up.onclose = (e) => end((e && e.code) || 1000);
    up.onerror = () => { /* close event owns the terminal path */ };
  };
  const dialSlot = () => {
    const slot = slots[slotIdx];
    if (!slot) { end(1011); return; }
    upReady = false; gotTranscript = false;
    try { up = factory(GEMINI_WS_URL + '?key=' + encodeURIComponent(slot.key)); } catch { end(1011); return; }
    up.onopen = () => { try { up?.send(geminiSetupFrame(slot.model)); } catch { advance(1011); } };
    up.onmessage = (e) => {
      try {
        const m = JSON.parse(typeof e.data === 'string' ? e.data : String(e.data));
        if (m && m.setupComplete) { upReady = true; flush(); }
        const sc = m && m.serverContent;
        if (sc && ((sc.interimInputTranscription && sc.interimInputTranscription.text) || (sc.inputTranscription && sc.inputTranscription.text))) gotTranscript = true;
      } catch { /* binary/non-JSON upstream frame: forward untouched below */ }
      try { client.send(e.data); } catch { end(1011); }
    };
    up.onclose = (e) => advance((e && e.code) || 1006);
    up.onerror = () => { /* close event owns advance/end */ };
  };
  const advance = (code: number) => {
    if (dead) return;
    if (clientEnded) { end(code); return; }
    if (!gotTranscript && opts.provider === 'gemini' && GEMINI_ADVANCE_CODES.includes(code) && slotIdx + 1 < slots.length) {
      slotIdx++; up = null; dialSlot(); return;
    }
    end(code);
  };
  if (opts.provider === 'meta') dialMeta(); else dialSlot();
  return {
    clientMessage(data: any) {
      if (dead) return;
      if (typeof data === 'string' && data.includes('audioStreamEnd')) clientEnded = true;
      if (up && upReady) { try { up.send(data); } catch { /* upstream closing; close event follows */ } return; }
      queue.push(data);
      while (queue.length > MAX_QUEUE) queue.shift(); // bounded: drop oldest during upstream setup/advance
    },
    clientClose() { end(1000); },
  };
}

const batchSibling = (pref: string): string => {
  if (pref === 'gemini-3.5-transcribe-live' || pref === 'gemini-3.5-transcribe') return 'gemini-3.5-transcribe';
  return 'gemini-transcribe-1';
};
export function geminiBatchChain(pref: string, durationSec?: number): string[] {
  const first = batchSibling(pref || 'meta');
  const other = first === 'gemini-3.5-transcribe' ? 'gemini-transcribe-1' : 'gemini-3.5-transcribe';
  return [first, other].filter((m) => !(m === 'gemini-3.5-transcribe' && isFinite(durationSec as number) && (durationSec as number) > 3600));
}
export class AsrHttpError extends Error { constructor(public status: number, message: string) { super(message); } }

export async function transcribeWithGemini(opts: {
  keys: string[]; pref?: string; durationSec?: number; data: string; mimeType: string;
  fetchFn?: typeof fetch;
}): Promise<string> {
  const keys = (opts.keys || []).filter(Boolean).slice(0, 2);
  if (!keys.length) throw new AsrHttpError(400, 'Gemini API key not set. Add it in Settings.');
  const doFetch = opts.fetchFn || fetch;
  const models = geminiBatchChain(opts.pref || 'meta', opts.durationSec);
  let lastErr = 'failed';
  for (let ki = 0; ki < keys.length; ki++) {
    for (const model of models) {
      const label = model + ' key ' + (ki + 1);
      let resp: Response;
      try {
        resp = await doFetch(GEMINI_API + '/' + model + ':streamGenerateContent?alt=sse&key=' + encodeURIComponent(keys[ki]), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [
              { inlineData: { mimeType: opts.mimeType || 'audio/webm', data: opts.data } },
              { text: TRANSCRIBE_PROMPT },
            ] }],
            generationConfig: { audioTranscriptionConfig: { wordTimestamp: true, diarization: true } },
          }),
        });
      } catch { lastErr = label + ': network'; continue; }
      if (resp.ok) {
        const raw = await resp.text().catch(() => '');
        const parts = (candidate: any): string => (((candidate && candidate.content) || {}).parts || []).map((p: any) => p.text || '').join('');
        let text = ''
        if (/^data:/m.test(raw)) { // SSE: one JSON chunk per data: line (alt=sse), plain JSON array otherwise
          for (const line of raw.split(/\r?\n/)) {
            const d = line.startsWith('data:') ? line.slice(5).trim() : ''
            if (!d || d === '[DONE]') continue
            try { const j: any = JSON.parse(d); const c = j && j.candidates && j.candidates[0]; if (c) text += parts(c) } catch { /* non-JSON keepalive */ }
          }
        } else {
          try { const j: any = JSON.parse(raw); const list = Array.isArray(j) ? j : [j]; for (const item of list) { const c = item && item.candidates && item.candidates[0]; if (c) text += parts(c) } } catch { text = '' }
        }
        text = text.trim()
        if (text) return text;
        lastErr = label + ': empty';
        continue;
      }
      lastErr = label + ': http-' + resp.status;
      if (resp.status !== 429 && resp.status !== 403) throw new AsrHttpError(resp.status, lastErr); // never advance on 400/other 4xx
    }
  }
  throw new AsrHttpError(502, lastErr);
}
