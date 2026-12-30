// Server-side Offidia voice tools for Alexa. Scoped strictly to the linked notebook (ctx.docId).
// Writes go through alexa-store CAS helpers -> bumpDocRev -> emitDocRev (live SSE sync to open clients).
import {
  appendBlocks, createPage, findInboxPage, getLivePage, listDueReminders, listLivePages,
  newOffidiaPage, paragraphBlock, stripTags, todoReminderBlock, zonedDateToMs, type OffidiaBlock,
} from './alexa-store.ts';

export type VoiceToolCtx = { owner: string; alexaUserId: string; docId: string; timeZone: string };
export type ToolResult = { ok: boolean; [k: string]: unknown };

const RM_OFFSETS = ['0', '5m', '10m', '15m', '30m', '1h', '2h', '1d', '2d', '1w'];
const REPEATS = ['daily', 'weekly', 'monthly'];
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;

function str(v: unknown, max = 4000): string { return String(v ?? '').trim().slice(0, max); }

function pageSnippet(data: any): string {
  const bits: string[] = [];
  for (const b of Array.isArray(data?.blocks) ? data.blocks : []) {
    const t = stripTags(b?.html || b?.text || '');
    if (t) bits.push(t);
    if (bits.join(' ').length > 160) break;
  }
  return bits.join(' ').slice(0, 160);
}

export const VOICE_TOOL_SPECS = [
  {
    type: 'function',
    function: {
      name: 'list_notes',
      description: 'List recent notes (titles and short snippets) in the user\'s notebook.',
      parameters: { type: 'object', properties: { limit: { type: 'number', description: 'Max notes, default 10, cap 15.' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_notes',
      description: 'Search notes by title or content in the user\'s notebook. Returns matching note ids and titles.',
      parameters: { type: 'object', required: ['query'], properties: { query: { type: 'string' }, limit: { type: 'number' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_note',
      description: 'Read the plain-text content of one note by page_id (get id from list_notes or search_notes).',
      parameters: { type: 'object', required: ['page_id'], properties: { page_id: { type: 'string' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_note',
      description: 'Create a new note with the given text. Use this to capture a new note.',
      parameters: { type: 'object', required: ['text'], properties: { title: { type: 'string' }, text: { type: 'string' }, parent_id: { type: 'string' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'append_to_note',
      description: 'Append a paragraph to an existing note (page_id from list_notes/search_notes).',
      parameters: { type: 'object', required: ['page_id', 'text'], properties: { page_id: { type: 'string' }, text: { type: 'string' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_reminder',
      description: 'Create a to-do reminder for the user. date_local must be YYYY-MM-DDTHH:MM (24-hour, user local time) or YYYY-MM-DD, resolved against the current local clock.',
      parameters: {
        type: 'object', required: ['text', 'date_local'],
        properties: {
          text: { type: 'string', description: 'What to remind about (short).' },
          date_local: { type: 'string', description: 'YYYY-MM-DDTHH:MM or YYYY-MM-DD in local time.' },
          rm: { type: 'string', description: 'Offset: 0, 5m, 10m, 15m, 30m, 1h, 2h, 1d, 2d, 1w (default 0).' },
          repeat: { type: 'string', description: 'Optional: daily, weekly or monthly.' },
          repeat_until: { type: 'string', description: 'Optional inclusive end date YYYY-MM-DD for repeating reminders.' },
          target_page_id: { type: 'string', description: 'Optional existing note id; defaults to the Alexa Inbox note.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_reminders',
      description: 'List the user\'s upcoming and due reminders.',
      parameters: { type: 'object', properties: { limit: { type: 'number' } } },
    },
  },
];

export async function runVoiceTool(name: string, args: any, ctx: VoiceToolCtx): Promise<ToolResult> {
  const a = args && typeof args === 'object' ? args : {};
  try {
    switch (name) {
      case 'list_notes': {
        const limit = Math.min(15, Math.max(1, Number(a.limit) || 10));
        const pages = await listLivePages(ctx.docId);
        const items = pages
          .filter((p: any) => !p.data?.archived && !p.data?.tplEdit && !p.data?.folder)
          .slice(-limit).reverse()
          .map((p: any) => ({ page_id: p.pageId, title: p.data?.title || 'Untitled', snippet: pageSnippet(p.data) }));
        return { ok: true, notes: items };
      }
      case 'search_notes': {
        const q = str(a.query, 200).toLowerCase();
        if (!q) return { ok: false, error: 'query is required' };
        const limit = Math.min(15, Math.max(1, Number(a.limit) || 10));
        const words = q.split(/\s+/).filter(Boolean);
        const pages = await listLivePages(ctx.docId);
        const hits = [];
        for (const p of pages) {
          const d: any = p.data || {};
          if (d.archived || d.tplEdit) continue;
          const hay = ((d.title || '') + ' ' + pageSnippet(d)).toLowerCase();
          if (words.every((w) => hay.includes(w))) hits.push({ page_id: p.pageId, title: d.title || 'Untitled', snippet: pageSnippet(d) });
          if (hits.length >= limit) break;
        }
        return { ok: true, notes: hits };
      }
      case 'read_note': {
        const pageId = str(a.page_id, 120);
        const cur = await getLivePage(ctx.docId, pageId);
        if (!cur) return { ok: false, error: 'note not found' };
        const d: any = cur.data || {};
        const text = (Array.isArray(d.blocks) ? d.blocks : []).map((b: any) => stripTags(b?.html || b?.text || '')).filter(Boolean).join('\n').slice(0, 4000);
        return { ok: true, page_id: pageId, title: d.title || 'Untitled', text };
      }
      case 'add_note': {
        const text = str(a.text, 4000);
        if (!text) return { ok: false, error: 'text is required' };
        const title = str(a.title, 300) || text.split(/\r?\n/)[0].slice(0, 60) || 'Voice note';
        let parent: string | null = null;
        const pid = str(a.parent_id, 120);
        if (pid && pid !== 'root') {
          const par = await getLivePage(ctx.docId, pid);
          if (!par) return { ok: false, error: 'parent note not found' };
          if (par.data?.db || par.data?.tplEdit) return { ok: false, error: 'parent note is not editable' };
          parent = pid;
        }
        const paras = text.split(/\r?\n+/).map((s) => s.trim()).filter(Boolean).slice(0, 30);
        const blocks: OffidiaBlock[] = (paras.length ? paras : [text]).map((s) => paragraphBlock(s));
        const page = newOffidiaPage(title, blocks, { parent });
        const res = await createPage(ctx.docId, page);
        return { ok: true, page_id: page.id, title: page.title, block_count: page.blocks.length, pageRev: res.pageRev };
      }
      case 'append_to_note': {
        const pageId = str(a.page_id, 120);
        const text = str(a.text, 4000);
        if (!pageId || !text) return { ok: false, error: 'page_id and text are required' };
        const cur = await getLivePage(ctx.docId, pageId);
        if (!cur) return { ok: false, error: 'note not found' };
        if (cur.data?.db || cur.data?.tplEdit) return { ok: false, error: 'note is not editable' };
        const paras = text.split(/\r?\n+/).map((s) => s.trim()).filter(Boolean).slice(0, 30);
        const blocks = (paras.length ? paras : [text]).map((s) => paragraphBlock(s));
        const res = await appendBlocks(ctx.docId, pageId, blocks);
        return { ok: true, page_id: pageId, added: blocks.length, changed: res.changed };
      }
      case 'add_reminder': {
        const text = str(a.text, 200);
        const dateLocal = str(a.date_local, 32);
        const rm = str(a.rm, 8) || '0';
        if (!text) return { ok: false, error: 'text is required' };
        if (!DATE_RE.test(dateLocal)) return { ok: false, error: 'date_local must be YYYY-MM-DD or YYYY-MM-DDTHH:MM' };
        if (!RM_OFFSETS.includes(rm)) return { ok: false, error: 'rm must be one of ' + RM_OFFSETS.join(', ') };
        const repeat = str(a.repeat, 12).toLowerCase();
        if (repeat && !REPEATS.includes(repeat)) return { ok: false, error: 'repeat must be daily, weekly or monthly' };
        const repeatUntil = str(a.repeat_until, 16);
        if (repeatUntil && (!DATE_RE.test(repeatUntil) || repeatUntil < dateLocal.slice(0, 10))) return { ok: false, error: 'repeat_until must be YYYY-MM-DD on or after the reminder date' };
        const dueMs = zonedDateToMs(dateLocal, ctx.timeZone);
        if (dueMs == null) return { ok: false, error: 'date_local is not a valid date' };
        let targetPage = str(a.target_page_id, 120);
        if (targetPage) {
          const tp = await getLivePage(ctx.docId, targetPage);
          if (!tp) return { ok: false, error: 'target note not found' };
          if (tp.data?.db || tp.data?.tplEdit) return { ok: false, error: 'target note is not editable' };
        } else {
          const inbox = await findInboxPage(ctx.docId, ctx.alexaUserId);
          targetPage = inbox.pageId;
        }
        const blk = todoReminderBlock(text, dateLocal, rm, { repeat: repeat || undefined, repeatUntil: repeatUntil || undefined });
        await appendBlocks(ctx.docId, targetPage, [blk]);
        return { ok: true, page_id: targetPage, block_id: blk.id, text, date_local: dateLocal, rm, at: dueMs, ...(repeat ? { repeat } : {}), ...(repeatUntil ? { repeat_until: repeatUntil } : {}) };
      }
      case 'list_reminders': {
        const limit = Math.min(10, Math.max(1, Number(a.limit) || 5));
        const all = await listDueReminders(ctx.docId, ctx.timeZone);
        const now = Date.now();
        const items = all.filter((r) => r.at >= now - 30 * 60_000).slice(0, limit).map((r) => ({ page_id: r.pageId, block_id: r.blockId, text: r.text || r.title, date: r.date, due: r.at <= now }));
        return { ok: true, reminders: items };
      }
      default:
        return { ok: false, error: 'unknown tool' };
    }
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e).slice(0, 200) };
  }
}
