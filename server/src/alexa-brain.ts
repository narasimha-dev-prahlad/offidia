// Server-side voice planner for Alexa intents: calls the same CommandCode endpoint/key as the in-app AI
// (`CC_BASE/chat/completions`, default deepseek/deepseek-v4.1-flash) with a bounded tool loop (<=3 rounds,
// 4.5 s budget) and server-side Offidia tools from alexa-tools.ts. No new dependencies.
import { runVoiceTool, VOICE_TOOL_SPECS, type VoiceToolCtx } from './alexa-tools.ts';

const CC_BASE = (process.env.ALEXA_CC_BASE || 'https://api.wireseal.dev/v1').replace(/\/+$/, '');
const DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
const FALLBACK_MODEL = 'deepseek/deepseek-v4.1-flash-1017'; // chain: primary first, fallback on failure
const DEFAULT_BUDGET_MS = 4500;

export type BrainDeps = {
  resolveCcKey: (owner: string, given?: string) => Promise<string>;
  fetchImpl?: typeof fetch;
  model?: string;
};

export type BrainActionResult = { tool: string; args: any; result: any };
export type BrainResult = { reply: string; actions: BrainActionResult[] };

function clockInfo(timeZone: string): { today: string; nowText: string } {
  const d = new Date();
  try {
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset' }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    const hm = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
    const off = (get('timeZoneName') || 'UTC').replace('GMT', 'UTC');
    return { today: fmt.format(d), nowText: `${hm} (${off}, ${timeZone})` };
  } catch {
    const offMin = -d.getTimezoneOffset();
    const sign = offMin >= 0 ? '+' : '-';
    const hh = String(Math.floor(Math.abs(offMin) / 60)).padStart(2, '0');
    const mm = String(Math.abs(offMin) % 60).padStart(2, '0');
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    return { today: d.toDateString(), nowText: `${hm} (UTC${sign}${hh}:${mm}, ${timeZone})` };
  }
}

function systemPrompt(timeZone: string): string {
  const { today, nowText } = clockInfo(timeZone);
  return [
    `You are Offidia Voice, the user's personal assistant inside their Offidia notebook (notes and reminders).`,
    `Today is ${today} and the local time is ${nowText}. Always resolve relative dates/times (tomorrow 8am, in 10 minutes, next Monday) against this clock and timezone ${timeZone}.`,
    `Reply with one or two short plain sentences for speech. No markdown, no bullet lists, no emoji, no URLs.`,
    `Tools:`,
    `- add_note: save a new note (title optional, text required).`,
    `- append_to_note: append text to an existing note; call list_notes or search_notes first to get page_id.`,
    `- add_reminder: create a to-do reminder; date_local is YYYY-MM-DDTHH:MM (24-hour local time) or YYYY-MM-DD when no time was given; text is the short reminder label (e.g. "Take medicine"). If the user says "remind me to take medicine at 8pm", call add_reminder with text "Take medicine" and date_local on the right day at 20:00.`,
    `- list_reminders: list due and upcoming reminders.`,
    `Never invent page ids. After tools succeed, confirm briefly what you did. If a request is unclear, ask one short question.`,
  ].join('\n');
}

export function cleanSpeech(text: unknown): string {
  return String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_#`>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
}

export function summarizeActions(actions: BrainActionResult[]): string {
  const parts: string[] = [];
  for (const a of actions) {
    if (!a?.result?.ok) continue;
    if (a.tool === 'add_note') parts.push('Saved your note.');
    else if (a.tool === 'append_to_note') parts.push('Added that to your note.');
    else if (a.tool === 'add_reminder') parts.push(`Reminder set for ${String(a.result.date_local || '').replace('T', ' at ')}.`);
  }
  return parts.join(' ');
}

export async function runAlexaBrain(input: { query: string; ctx: VoiceToolCtx; deps: BrainDeps; timeoutMs?: number }): Promise<BrainResult> {
  const { query, ctx, deps } = input;
  const budget = input.timeoutMs ?? DEFAULT_BUDGET_MS;
  const started = Date.now();
  const actions: BrainActionResult[] = [];
  const cleanQuery = String(query || '').trim().slice(0, 2000);
  if (!cleanQuery) return { reply: 'What would you like me to do?', actions };

  let key = '';
  try { key = await deps.resolveCcKey(ctx.owner); } catch { key = ''; }
  if (!key) {
    return { reply: "The AI key isn't configured on the server yet.", actions };
  }

  const fetchImpl = deps.fetchImpl || fetch;
  let model = deps.model || process.env.ALEXA_AI_MODEL || DEFAULT_MODEL;
  const messages: any[] = [
    { role: 'system', content: systemPrompt(ctx.timeZone) },
    { role: 'user', content: cleanQuery },
  ];
  const callModel = (m: string, ms: number) => fetchImpl(CC_BASE + '/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
      'CommandCode-Session-Id': 'alexa-' + ctx.alexaUserId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48),
      'User-Agent': 'offidia-server/1.0',
    },
    body: JSON.stringify({ model: m, messages, tools: VOICE_TOOL_SPECS, tool_choice: 'auto', stream: false }),
    signal: AbortSignal.timeout(Math.max(350, Math.min(ms, budget))),
  });

  for (let round = 0; round < 3; round++) {
    const remaining = budget - (Date.now() - started);
    if (remaining < 350) break;
    let data: any = null;
    try {
      let res: Response;
      try { res = await callModel(model, remaining); } catch { if (model !== DEFAULT_MODEL) break; try { res = await callModel(FALLBACK_MODEL, remaining); model = FALLBACK_MODEL; } catch { break; } }
      if (!res.ok && model === DEFAULT_MODEL) { try { res = await callModel(FALLBACK_MODEL, remaining); if (res.ok) model = FALLBACK_MODEL; } catch { break; } }
      if (!res.ok) break;
      data = await res.json();
    } catch {
      break;
    }
    const msg = data?.choices?.[0]?.message;
    if (!msg) break;
    const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (!toolCalls.length) {
      const reply = cleanSpeech(msg.content);
      if (reply) return { reply, actions };
      break;
    }
    messages.push({ role: 'assistant', content: msg.content || '', tool_calls: toolCalls });
    for (const tc of toolCalls.slice(0, 6)) {
      const name = String(tc?.function?.name || '');
      let args: any = {};
      try { args = JSON.parse(String(tc?.function?.arguments || '{}')); } catch { args = {}; }
      const result = await runVoiceTool(name, args, ctx);
      actions.push({ tool: name, args, result });
      messages.push({ role: 'tool', tool_call_id: String(tc?.id || ''), content: JSON.stringify(result).slice(0, 8000) });
    }
  }

  const fallback = summarizeActions(actions);
  if (fallback) return { reply: fallback, actions };
  return { reply: "I couldn't reach the AI just now. Please try again.", actions };
}
