import type { Doc, Page, Prefs } from './types';
import { blockPlainText, htmlToText, pageById, uid } from './lib';

export type ChatMsg = { id: string; role: 'user' | 'assistant' | 'system'; text: string; at: string };

const chatKey = (docId: string) => 'offidia-uniwind:chats:' + docId;

export function loadChats(docId: string): ChatMsg[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(chatKey(docId)) : null;
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

export function saveChats(docId: string, chats: ChatMsg[]) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(chatKey(docId), JSON.stringify(chats.slice(-120))); } catch { /* ignore */ }
}

export function docSummary(doc: Doc, currentPageId?: string): string {
  const lines: string[] = [`Workspace: ${doc.title || 'Untitled'} (docId ${doc.docId})`, 'Pages:'];
  for (const p of (doc.pages || []).slice(0, 120)) {
    lines.push(`- [${p.id}] ${p.icon && !String(p.icon).startsWith('icon:') ? String(p.icon) + ' ' : ''}${p.title || 'Untitled'}${p.parent ? ' (parent ' + p.parent + ')' : ''}${p.db ? ' [database]' : ''}`);
  }
  const cur = currentPageId ? pageById(doc, currentPageId) : undefined;
  if (cur) {
    lines.push('', `Current page: [${cur.id}] ${cur.title || 'Untitled'}`);
    for (const b of cur.blocks || []) {
      const t = blockPlainText(b).replace(/\s+/g, ' ').trim();
      if (t) lines.push(`  (${b.id} · ${b.type}) ${t.slice(0, 160)}`);
    }
  }
  return lines.join('\n');
}

export const AI_SYSTEM = `You are Offidia AI, an assistant inside a note app. Answer in English, briefly.
You can act on the notebook by including ONE fenced action block in your reply, exactly like:
\`\`\`action
{"tool":"create_page","args":{"title":"Meeting notes","parent":null}}
\`\`\`
Tools (name — args):
- list_pages — {} (already in context; use when unsure)
- search_pages — {"query":"..."}
- read_page — {"pageId":"..."}
- create_page — {"title":"...","parent":"pageId or null","icon":"emoji"} (write)
- insert_blocks — {"pageId":"...","blocks":[{"type":"todo","text":"..."}]} (write; types: p,h1,h2,h3,bullet,number,todo,quote,callout,code,divider)
- update_block — {"blockId":"...","text":"..."} (write)
- set_reminder — {"pageId":"...","date":"YYYY-MM-DDTHH:MM","rm":"0|1h|1d"} (write)
- update_page — {"pageId":"...","title":"...","icon":"...","fav":true} (write)
- update_blocks — {"pageId":"...","updates":[{"blockId":"...","text":"...","checked":true}]} (write)
- delete_blocks — {"pageId":"...","blockIds":["..."]} (write)
- move_blocks — {"pageId":"...","moves":[{"blockId":"...","toIndex":0}]} (write)
- replace_page_content — {"pageId":"...","blocks":[{"type":"p","text":"..."}]} (write; replaces ALL blocks)
- move_page — {"pageId":"...","parent":"pageId or null"} (write)
- turn_into_page — {"pageId":"...","blockIds":["..."]} (write; each block becomes a sub-note)
- delete_page — {"pageId":"..."} (write; moves to trash; app refuses AI deletes — user confirms in UI)
Only emit an action when the user asked you to change something. After the action block, confirm in one short sentence. Never invent page or block ids — use ids from the context.`;

export async function aiChat(prefs: Prefs, messages: ChatMsg[]): Promise<string> {
  const base = (prefs.aiBase || '').replace(/\/$/, '');
  if (!base) throw new Error('No AI base URL set');
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 60000) : null;
  try {
    const res = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(prefs.aiKey ? { Authorization: 'Bearer ' + prefs.aiKey } : {}),
        'User-Agent': 'OffidiaUniwind/1.0',
      } as any,
      body: JSON.stringify({
        model: prefs.aiModel || 'deepseek/deepseek-v4.1-flash',
        messages: messages.map((m) => ({ role: m.role === 'system' ? 'system' : m.role, content: m.text })),
        temperature: 0.3,
      }),
      signal: ctl ? ctl.signal : undefined,
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error?.message || ('HTTP ' + res.status));
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error('Empty AI response');
    return content;
  } finally { if (timer) clearTimeout(timer); }
}

export async function aiTest(prefs: Prefs): Promise<string> {
  const base = (prefs.aiBase || '').replace(/\/$/, '');
  const res = await fetch(base + '/models', {
    headers: { ...(prefs.aiKey ? { Authorization: 'Bearer ' + prefs.aiKey } : {}), 'User-Agent': 'OffidiaUniwind/1.0' } as any,
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message || ('HTTP ' + res.status));
  const ids = Array.isArray(data?.data) ? data.data.map((m: any) => m?.id).filter(Boolean) : [];
  return ids.length ? `${ids.length} models · e.g. ${ids.slice(0, 3).join(', ')}` : 'OK (no model list returned)';
}

export function extractActions(text: string): { clean: string; actions: { tool: string; args: any }[] } {
  const actions: { tool: string; args: any }[] = [];
  const clean = text.replace(/```action\s*([\s\S]*?)```/gi, (_m, body) => {
    try {
      const parsed = JSON.parse(String(body).trim());
      if (parsed && typeof parsed.tool === 'string') actions.push({ tool: parsed.tool, args: parsed.args || {} });
    } catch { /* malformed action ignored */ }
    return '';
  }).trim();
  return { clean: clean || text.trim(), actions };
}

function buildBlocks(list: any[]): any[] {
  return (Array.isArray(list) ? list : []).slice(0, 60).map((b: any) => {
    const type = typeof b?.type === 'string' ? b.type : 'p';
    const text = String(b?.text ?? b?.html ?? '');
    const nb: any = { id: uid('b'), type };
    if (type === 'code') nb.text = text;
    else if (type === 'equation') nb.tex = text;
    else if (type !== 'divider') nb.html = text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    if (type === 'todo') nb.checked = false;
    if (type === 'toggle') nb.open = true;
    if (b?.checked != null) nb.checked = !!b.checked;
    return nb;
  });
}

export function executeAction(action: { tool: string; args: any }, ctx: {
  doc: Doc;
  currentPageId?: string;
  commit: (mut: (d: Doc) => Doc | void) => void;
  updatePage: (id: string, mut: (p: Page) => Page | void) => void;
  createPage: (title: string, parent: string | null, icon?: string) => string;
  openPage: (id: string) => void;
}): string {
  const { doc } = ctx;
  const args = action.args || {};
  switch (action.tool) {
    case 'list_pages':
      return (doc.pages || []).map((p) => `[${p.id}] ${p.title || 'Untitled'}`).join('\n') || 'No pages';
    case 'search_pages': {
      const q = String(args.query || '').toLowerCase();
      const hits = (doc.pages || []).filter((p) => (p.title || '').toLowerCase().includes(q) || (p.blocks || []).some((b) => blockPlainText(b).toLowerCase().includes(q)));
      return hits.slice(0, 20).map((p) => `[${p.id}] ${p.title || 'Untitled'}`).join('\n') || 'No matches';
    }
    case 'read_page': {
      const p = pageById(doc, String(args.pageId || ''));
      if (!p) return 'Page not found';
      return `# ${p.title || 'Untitled'}\n` + (p.blocks || []).map((b) => blockPlainText(b)).filter(Boolean).join('\n');
    }
    case 'create_page': {
      const id = ctx.createPage(String(args.title || 'Untitled'), args.parent ? String(args.parent) : null, args.icon ? String(args.icon) : undefined);
      return `Created page [${id}] “${args.title || 'Untitled'}”`;
    }
    case 'insert_blocks': {
      const pid = String(args.pageId || ctx.currentPageId || '');
      const target = pageById(doc, pid);
      if (!target) return 'Target page not found';
      const blocks = buildBlocks(args.blocks);
      ctx.updatePage(pid, (p) => { p.blocks = [...(p.blocks || []), ...blocks]; });
      return `Added ${blocks.length} block(s) to “${target.title || 'Untitled'}”`;
    }
    case 'update_block': {
      const bid = String(args.blockId || '');
      for (const p of doc.pages || []) {
        if ((p.blocks || []).some((b) => b.id === bid)) {
          ctx.updatePage(p.id, (pg) => {
            const b = (pg.blocks || []).find((x) => x.id === bid);
            if (!b) return;
            const text = String(args.text || '');
            if (b.type === 'code') b.text = text;
            else b.html = text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
          });
          return `Updated block in “${p.title || 'Untitled'}”`;
        }
      }
      return 'Block not found';
    }
    case 'set_reminder': {
      const pid = String(args.pageId || ctx.currentPageId || '');
      const date = String(args.date || '');
      if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(date)) return 'Invalid date — use YYYY-MM-DDTHH:MM';
      const rm = typeof args.rm === 'string' && (/^\d+[mhdw]$/.test(args.rm) || args.rm === '0') ? args.rm : '0';
      ctx.updatePage(pid, (p) => { p.remind = { date, rm }; });
      return `Reminder set on “${pageById(doc, pid)?.title || 'page'}” for ${date}`;
    }
    case 'update_page': {
      const pid = String(args.pageId || ctx.currentPageId || '');
      ctx.updatePage(pid, (p) => {
        if (typeof args.title === 'string') p.title = args.title;
        if (typeof args.icon === 'string') p.icon = args.icon;
        if (typeof args.fav === 'boolean') p.fav = args.fav ? Date.now() : undefined;
      });
      return `Updated page [${pid}]`;
    }
    case 'update_blocks': {
      const pid = String(args.pageId || ctx.currentPageId || '');
      const updates = Array.isArray(args.updates) ? args.updates : [];
      let n = 0;
      ctx.updatePage(pid, (p) => {
        for (const u of updates) {
          const b = (p.blocks || []).find((x) => x.id === String(u?.blockId || ''));
          if (!b) continue;
          if (typeof u.type === 'string') b.type = u.type;
          if (typeof u.text === 'string') { if (b.type === 'code') b.text = u.text; else b.html = u.text.replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
          if (typeof u.checked === 'boolean') b.checked = u.checked;
          if (typeof u.color === 'string') b.color = u.color;
          n++;
        }
      });
      return `Updated ${n} block(s)`;
    }
    case 'delete_blocks': {
      const pid = String(args.pageId || ctx.currentPageId || '');
      const ids = new Set((Array.isArray(args.blockIds) ? args.blockIds : []).map(String));
      ctx.updatePage(pid, (p) => { p.blocks = (p.blocks || []).filter((b) => !ids.has(b.id)); });
      return `Deleted ${ids.size} block(s)`;
    }
    case 'move_blocks': {
      const pid = String(args.pageId || ctx.currentPageId || '');
      const moves = Array.isArray(args.moves) ? args.moves : [];
      ctx.updatePage(pid, (p) => {
        const arr = p.blocks || [];
        for (const mv of moves) {
          const i = arr.findIndex((b) => b.id === String(mv?.blockId || ''));
          if (i < 0) continue;
          const [blk] = arr.splice(i, 1);
          const to = Math.max(0, Math.min(arr.length, Math.trunc(Number(mv.toIndex ?? arr.length)) || 0));
          arr.splice(to, 0, blk);
        }
      });
      return `Moved ${moves.length} block(s)`;
    }
    case 'replace_page_content': {
      const pid = String(args.pageId || ctx.currentPageId || '');
      const blocks = buildBlocks(args.blocks);
      ctx.updatePage(pid, (p) => { p.blocks = blocks; });
      return `Replaced content of “${pageById(doc, pid)?.title || 'page'}” (${blocks.length} blocks)`;
    }
    case 'move_page': {
      const pid = String(args.pageId || '');
      const parent = args.parent ? String(args.parent) : null;
      if (parent === pid) return 'Cannot move a page into itself';
      ctx.updatePage(pid, (p) => { p.parent = parent; });
      return `Moved “${pageById(doc, pid)?.title || 'page'}”`;
    }
    case 'turn_into_page': {
      const pid = String(args.pageId || ctx.currentPageId || '');
      const src = pageById(doc, pid);
      if (!src) return 'Page not found';
      const wanted = new Set((Array.isArray(args.blockIds) ? args.blockIds : []).map(String));
      const picked = (src.blocks || []).filter((b) => wanted.has(b.id));
      if (!picked.length) return 'No matching blocks';
      const created: string[] = [];
      ctx.updatePage(pid, (p) => { p.blocks = (p.blocks || []).filter((b) => !wanted.has(b.id)); });
      for (const b of picked) {
        const title = blockPlainText(b).replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
        const id = ctx.createPage(title, pid, undefined);
        created.push(id);
        ctx.updatePage(id, (p) => { const blk = JSON.parse(JSON.stringify(b)); blk.id = uid('b'); p.blocks = [blk]; });
      }
      return `Turned ${created.length} block(s) into sub-notes: ${created.join(', ')}`;
    }
    case 'delete_page': {
      const pid = String(args.pageId || '');
      const p = pageById(doc, pid);
      if (!p) return 'Page not found';
      ctx.commit((d) => {
        const bundle: Page[] = [];
        const walk = (id: string) => {
          const pg = (d.pages || []).find((x) => x.id === id);
          if (!pg) return;
          bundle.push(JSON.parse(JSON.stringify(pg)));
          for (const c of (d.pages || []).filter((x) => x.parent === id)) walk(c.id);
        };
        walk(pid);
        const ids = new Set(bundle.map((x) => x.id));
        d.pages = (d.pages || []).filter((x) => !ids.has(x.id));
        d.trash = [{ id: uid('trash'), at: new Date().toISOString(), root: pid, from: p.parent, pages: bundle }, ...(d.trash || [])];
      });
      return `Moved “${p.title || 'Untitled'}” to Trash`;
    }
    default:
      return `Unknown tool: ${action.tool}`;
  }
}

export function localSummarize(page: Page | undefined): string {
  if (!page) return 'Open a page first.';
  const heads = (page.blocks || []).filter((b) => ['h1', 'h2', 'h3'].includes(b.type)).map((b) => htmlToText(b.html || '')).filter(Boolean);
  const uns = (page.blocks || []).filter((b) => b.type === 'todo' && !b.checked).map((b) => htmlToText(b.html || '')).filter(Boolean);
  const paras = (page.blocks || []).filter((b) => b.type === 'p').map((b) => htmlToText(b.html || '')).filter(Boolean);
  const parts: string[] = [];
  if (paras[0]) parts.push(paras[0].slice(0, 300));
  if (heads.length) parts.push('Headings: ' + heads.slice(0, 8).join(' · '));
  if (uns.length) parts.push(`Open to-dos (${uns.length}): ` + uns.slice(0, 6).join('; '));
  return parts.join('\n') || `“${page.title || 'Untitled'}” has ${page.blocks?.length || 0} blocks and no readable text yet.`;
}
