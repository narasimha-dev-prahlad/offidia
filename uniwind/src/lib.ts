import type { Block, Doc, Page, Reminder } from './types';

let counter = 0;
export function uid(prefix = 'b'): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s: string): string {
  const cp = (n: number) => { try { return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; } catch { return ''; } };
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => cp(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => cp(parseInt(d, 10)))
    .replace(/&([a-z]+);/g, (m, n) => ENT[n] ?? m);
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function htmlToText(html: any): string {
  if (typeof html !== 'string') return '';
  return decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ''))
    .replace(/ /g, ' ')
    .trim();
}

export type Segment = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  strike?: boolean;
  underline?: boolean;
  pageId?: string;
  blockId?: string;
  date?: string;
  tex?: string;
  color?: string;
};

export function parseSegments(html: any): Segment[] {
  if (typeof html !== 'string' || !html) return [];
  const out: Segment[] = [];
  let bold = false, italic = false, code = false, strike = false, underline = false;
  let pageId: string | undefined, blockId: string | undefined, date: string | undefined, tex: string | undefined, color: string | undefined;
  const tagRe = /<[^>]+>|[^<]+/g;
  let m: RegExpExecArray | null;
  const depth: string[] = [];
  while ((m = tagRe.exec(html)) !== null) {
    const tok = m[0];
    if (tok.startsWith('<')) {
      const close = /^<\//.test(tok);
      const nameMatch = tok.match(/^<\/?\s*([a-zA-Z0-9]+)/);
      const name = nameMatch ? nameMatch[1].toLowerCase() : '';
      const get = (attr: string) => {
        const mm = tok.match(new RegExp(attr + '="([^"]*)"'));
        return mm ? mm[1] : undefined;
      };
      if (!close) {
        depth.push(name);
        if (name === 'b' || name === 'strong') bold = true;
        else if (name === 'i' || name === 'em') italic = true;
        else if (name === 'code') code = true;
        else if (name === 's' || name === 'del') strike = true;
        else if (name === 'u') underline = true;
        else if (name === 'a') { pageId = get('data-page'); blockId = get('data-block'); }
        else if (name === 'time') date = get('data-date');
        else if (name === 'span') { tex = get('data-tex'); color = get('data-color'); if (!color) { const dm = get('style')?.match(/color:\s*([^;]+)/); if (dm) color = dm[1]; } }
        if (/\/>$/.test(tok)) depth.pop();
      } else {
        if (name === 'b' || name === 'strong') bold = false;
        else if (name === 'i' || name === 'em') italic = false;
        else if (name === 'code') code = false;
        else if (name === 's' || name === 'del') strike = false;
        else if (name === 'u') underline = false;
        else if (name === 'a') { pageId = undefined; blockId = undefined; }
        else if (name === 'time') date = undefined;
        else if (name === 'span') { tex = undefined; color = undefined; }
        const idx = depth.lastIndexOf(name);
        if (idx >= 0) depth.splice(idx, 1);
      }
    } else {
      const text = decodeEntities(tok);
      if (text) out.push({ text, bold, italic, code, strike, underline, pageId, blockId, date, tex, color });
    }
  }
  return out;
}

export function blockPlainText(b: Block): string {
  if (b.type === 'code') return b.text || '';
  if (b.type === 'equation') return b.tex || '';
  if (b.type === 'table' && Array.isArray(b.rows)) return b.rows.map((r) => r.map(htmlToText).join(' | ')).join('\n');
  if (b.type === 'bookmark') return [b.title, b.desc, b.url].filter(Boolean).join(' ');
  if (b.type === 'button') return b.label || '';
  if (b.type === 'image' || b.type === 'video' || b.type === 'audio' || b.type === 'file' || b.type === 'pdf') return [b.caption, b.name].filter(Boolean).join(' ');
  if (b.type === 'page') return '';
  return htmlToText(b.html || '');
}

export function validDateAttr(s: any): string | null {
  if (typeof s !== 'string') return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/);
  if (!m) return null;
  const d = new Date(s.length === 10 ? s + 'T00:00:00' : s + ':00');
  return isNaN(d.getTime()) ? null : s;
}

export function validRemind(rm: any): string {
  if (typeof rm !== 'string') return '0';
  return rm === '0' || /^\d+[mhdw]$/.test(rm) ? rm : '0';
}

export function cleanRemind(r: any): { date: string; rm: string } | null {
  if (!r || typeof r !== 'object') return null;
  const date = validDateAttr(r.date);
  if (!date) return null;
  return { date, rm: validRemind(r.rm) };
}

export function remindAt(iso: string, rm: string): Date {
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso + ':00');
  const m = rm.match(/^(\d+)([mhdw])$/);
  if (!m) return d;
  const n = parseInt(m[1], 10);
  const ms = m[2] === 'm' ? n * 60000 : m[2] === 'h' ? n * 3600000 : m[2] === 'd' ? n * 86400000 : n * 7 * 86400000;
  return new Date(d.getTime() - ms);
}

export function dateLabel(iso: string): string {
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso + ':00');
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, iso.length === 10
    ? { year: 'numeric', month: 'short', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

const TIME_RE = /<time[^>]*data-date="([^"]+)"[^>]*(?:data-remind="([^"]*)")?[^>]*>(.*?)<\/time>/gi;

export function collectReminders(doc: Doc): Reminder[] {
  const out: Reminder[] = [];
  const dup = new Set<string>();
  for (const p of doc.pages || []) {
    if ((p as any).tpl) continue;
    const pr = cleanRemind((p as any).remind);
    if (pr) {
      const key = `page:${p.id}|${pr.date}|${pr.rm}`;
      if (!dup.has(key)) { dup.add(key); out.push({ key, pageId: p.id, blockId: null, iso: pr.date, rm: pr.rm, at: remindAt(pr.date, pr.rm).getTime(), text: p.title || 'Untitled' }); }
    }
    for (const b of p.blocks || []) {
      if (b.type === 'todo' && b.checked) continue;
      const tr = b.type === 'todo' ? cleanRemind(b.remind) : null;
      if (tr) {
        const bt = blockPlainText(b).replace(/\s+/g, ' ').trim();
        const short = bt.length > 80 ? bt.slice(0, 80) + '…' : bt;
        const key = `${b.id}|${tr.date}|${tr.rm}|todo`;
        if (!dup.has(key)) { dup.add(key); out.push({ key, pageId: p.id, blockId: b.id, iso: tr.date, rm: tr.rm, at: remindAt(tr.date, tr.rm).getTime(), text: short }); }
      }
      const htmls: string[] = [];
      if (typeof b.html === 'string') htmls.push(b.html);
      if (typeof b.caption === 'string') htmls.push(b.caption);
      if (Array.isArray(b.rows)) for (const row of b.rows) for (const c of row) if (typeof c === 'string') htmls.push(c);
      for (const html of htmls) {
        if (!html.includes('data-remind')) continue;
        TIME_RE.lastIndex = 0;
        let mm: RegExpExecArray | null;
        while ((mm = TIME_RE.exec(html)) !== null) {
          const iso = validDateAttr(mm[1]);
          if (!iso) continue;
          const rm = validRemind(mm[2] || '0');
          const text = htmlToText(mm[3] || '').replace(/\s+/g, ' ').trim();
          const key = `${b.id}|${iso}|${rm}`;
          if (dup.has(key)) continue;
          dup.add(key);
          out.push({ key, pageId: p.id, blockId: b.id, iso, rm, at: remindAt(iso, rm).getTime(), text: text.length > 80 ? text.slice(0, 80) + '…' : text });
        }
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export function pageById(doc: Doc, id: string): Page | undefined {
  return (doc.pages || []).find((p) => p.id === id);
}

export function childrenOf(doc: Doc, parentId: string | null): Page[] {
  return (doc.pages || []).filter((p) => (p.parent ?? null) === parentId);
}

export function ancestorsOf(doc: Doc, page: Page): Page[] {
  const chain: Page[] = [];
  let cur: Page | undefined = page;
  const seen = new Set<string>();
  while (cur && cur.parent && !seen.has(cur.parent)) {
    seen.add(cur.parent);
    const parent = pageById(doc, cur.parent);
    if (!parent) break;
    chain.unshift(parent);
    cur = parent;
  }
  return chain;
}

export function propLabel(doc: Doc, page: Page, prop: any): string {
  if (!prop) return '';
  const id = prop.id;
  const val = id === 'title' ? page.title : page.props?.[id];
  return formatPropForRow(doc, page, prop);
}

export function formatPropValue(doc: Doc, val: any, prop: any): string {
  if (prop && (prop.type === 'formula' || prop.type === 'rollup')) {
    const raw = propRawValue(doc, (val as any)?.__row || EMPTY_ROW, prop);
    if (raw == null || raw === '') return '';
    return typeof raw === 'number' ? String(Math.round(raw * 1000) / 1000) : String(raw);
  }
  if (val == null || val === '') return '';
  const type = prop?.type || 'text';
  if (type === 'select' || type === 'status') {
    const opt = (prop.options || []).find((o: any) => o.id === val);
    return opt ? opt.name : String(val);
  }
  if (type === 'multi_select' && Array.isArray(val)) {
    return val.map((v) => { const o = (prop.options || []).find((x: any) => x.id === v); return o ? o.name : String(v); }).join(', ');
  }
  if (type === 'relation' && Array.isArray(val)) {
    return val.map((v) => pageById(doc, String(v))?.title || String(v)).join(', ');
  }
  if (type === 'date') return dateLabel(String(val).split('/')[0]);
  if (type === 'checkbox') return val ? 'Yes' : '';
  if (type === 'file' && Array.isArray(val)) return val.map((f: any) => f?.name || String(f)).join(', ');
  if (type === 'date_range') return String(val);
  if (Array.isArray(val)) return val.join(', ');
  return String(val);
}

export const BLOCK_KINDS: { type: string; label: string; hint: string }[] = [
  { type: 'p', label: 'Text', hint: 'Plain paragraph' },
  { type: 'h1', label: 'Heading 1', hint: 'Large heading' },
  { type: 'h2', label: 'Heading 2', hint: 'Medium heading' },
  { type: 'h3', label: 'Heading 3', hint: 'Small heading' },
  { type: 'bullet', label: 'Bulleted list', hint: 'Bullet item' },
  { type: 'number', label: 'Numbered list', hint: 'Numbered item' },
  { type: 'todo', label: 'To-do list', hint: 'Checkbox + reminder' },
  { type: 'toggle', label: 'Toggle list', hint: 'Collapsible' },
  { type: 'quote', label: 'Quote', hint: 'Quoted text' },
  { type: 'callout', label: 'Callout', hint: 'Highlighted note' },
  { type: 'code', label: 'Code', hint: 'Code block' },
  { type: 'table', label: 'Table', hint: 'Simple table' },
  { type: 'divider', label: 'Divider', hint: 'Horizontal rule' },
  { type: 'bookmark', label: 'Bookmark', hint: 'Link card' },
  { type: 'image', label: 'Image', hint: 'Image block' },
  { type: 'equation', label: 'Equation', hint: 'TeX math' },
  { type: 'toc', label: 'Table of contents', hint: 'Page headings' },
  { type: 'page', label: 'Link to page', hint: 'Subpage link' },
  { type: 'database', label: 'Database', hint: 'Linked database view' },
  { type: 'button', label: 'Button', hint: 'Runs actions' },
];

export function newBlock(type: string, partial: Partial<Block> = {}): Block {
  const b: Block = { id: uid('b'), type, ...partial } as Block;
  if (type === 'code') { b.text = b.text ?? ''; b.lang = b.lang ?? 'javascript'; }
  else if (type === 'equation') b.tex = b.tex ?? '';
  else if (type === 'table') { b.rows = b.rows ?? [['', ''], ['', '']]; b.hrow = true; }
  else if (type === 'bookmark') { b.url = b.url ?? 'https://example.com/'; b.title = b.title ?? ''; b.desc = b.desc ?? ''; }
  else if (type === 'callout') { b.icon = b.icon ?? '💡'; b.html = b.html ?? ''; }
  else if (type === 'toggle') { if (b.open === undefined) b.open = true; b.html = b.html ?? ''; }
  else if (type === 'todo') { if (b.checked === undefined) b.checked = false; b.html = b.html ?? ''; }
  else if (type === 'button') { b.label = b.label ?? 'Button'; b.actions = b.actions ?? []; }
  else if (type === 'divider' || type === 'toc' || type === 'breadcrumb' || type === 'columns' || type === 'synced') { /* no html */ }
  else if (b.html === undefined) b.html = '';
  return b;
}

export const COVERS: { name: string; from: string; to: string }[] = [
  { name: 'Ocean', from: '#2383e2', to: '#7c5cff' },
  { name: 'Sunset', from: '#f76b15', to: '#e03e3e' },
  { name: 'Forest', from: '#0f766e', to: '#84cc16' },
  { name: 'Rose', from: '#db2777', to: '#f59e0b' },
  { name: 'Night', from: '#111827', to: '#3730a3' },
  { name: 'Sand', from: '#d6a419', to: '#fbf3db' },
];

export const EMOJI_PICKER = ['📒', '📝', '📌', '⭐', '🚀', '💡', '✅', '📋', '🧩', '📅', '🔔', '🏠', '💼', '🎯', '📚', '🧭', '👋', '🔥', '🌿', '🎨', '💬', '🗂️', '⚙️', '❤️'];

const EMPTY_ROW: any = { id: '', title: '', props: {} };

/** Raw value for a property, resolving formula and rollup (subset of desktop db-formula/db-rollup). fx=true: formula-style values (option names, relation titles). */
export function propRawValue(doc: Doc, row: Page, prop: any, seen: Set<string> = new Set(), fx = false): any {
  if (!prop || !row) return null;
  if (prop.type === 'formula') {
    const key = 'f:' + prop.id;
    if (seen.has(key)) return null;
    const next = new Set(seen); next.add(key);
    const props: any[] = (pageById(doc, row.parent || '')?.db?.props) || [];
    return evalFormula(String(prop.expr || ''), (name) => {
      const target = props.find((x) => x.id === name || String(x.name || '').toLowerCase() === String(name).toLowerCase());
      return target ? propRawValue(doc, row, target, next, true) : null;
    });
  }
  if (prop.type === 'rollup') {
    const ownDb = pageById(doc, row.parent || '');
    const relProp = (ownDb?.db?.props || []).find((x: any) => x.id === prop.rel);
    const relVal = relProp ? row.props?.[relProp.id] : null;
    const ids: string[] = Array.isArray(relVal) ? relVal : [];
    const relDb = relProp?.db ? pageById(doc, relProp.db) : undefined;
    const targetProp = (relDb?.db?.props || []).find((x: any) => x.id === prop.target) || (prop.target === 'title' ? { id: 'title', name: 'Title', type: 'title' } : null);
    const calcRaw = String(prop.calc || 'show');
    const calc = calcRaw === 'average' ? 'avg' : calcRaw === 'show_original' ? 'show' : calcRaw;
    const relRows = ids.map((id) => pageById(doc, id)).filter(Boolean) as Page[];
    const n = relRows.length;
    if (!targetProp) return calc === 'count' ? 0 : null;
    const rawOf = (r: Page) => propRawValue(doc, r, targetProp, seen, false);
    const fxOf = (r: Page) => propRawValue(doc, r, targetProp, seen, true);
    const isEmptyVal = (r: Page) => { const v = rawOf(r); return v == null || v === '' || (Array.isArray(v) && !v.length); };
    const filled = relRows.filter((r) => !isEmptyVal(r)).length;
    const checkedCount = relRows.filter((r) => (targetProp.type === 'checkbox' ? !!rawOf(r) : !isEmptyVal(r))).length;
    const pct = (a: number) => (n ? Math.round((a / n) * 1000) / 10 : null);
    const nums = relRows.map((r) => Number(rawOf(r))).filter((x) => isFinite(x));
    const dates = relRows.map((r) => String(rawOf(r) || '').split('/')[0]).filter((x) => /^\d{4}-\d{2}-\d{2}/.test(x));
    const tidy = (x: number) => Math.round(x * 1e10) / 1e10;
    switch (calc) {
      case 'show': return relRows.map((r) => (fx ? fxOf(r) : formatPropValue(doc, rawOf(r), targetProp))).filter((v) => v != null && v !== '');
      case 'show_unique': { const strs = relRows.map((r) => (fx ? String(fxOf(r) ?? '') : formatPropValue(doc, rawOf(r), targetProp))).filter(Boolean); return fx ? [...new Set(strs)] : [...new Set(strs)].join(', '); }
      case 'count': return n;
      case 'count_values': return relRows.flatMap((r) => { const v = fxOf(r); return Array.isArray(v) ? v : v == null || v === '' ? [] : [v]; }).length;
      case 'unique': return new Set(relRows.map((r) => String(fxOf(r) ?? '')).filter(Boolean)).size;
      case 'empty': return n - filled;
      case 'not_empty': return filled;
      case 'percent_empty': return pct(n - filled);
      case 'percent_not_empty': return pct(filled);
      case 'checked': return checkedCount;
      case 'unchecked': return n - checkedCount;
      case 'percent_checked': return pct(checkedCount);
      case 'percent_unchecked': return pct(n - checkedCount);
      case 'percent_done': return pct(relRows.filter((r) => { const v = rawOf(r); const opt = (targetProp.options || []).find((o: any) => o.id === v); return targetProp.type === 'checkbox' ? !!v : (opt?.group || 'todo') === 'done'; }).length);
      case 'earliest': { const d = dates.slice().sort(); return d.length ? d[0] : null; }
      case 'latest': { const d = dates.slice().sort(); return d.length ? d[d.length - 1] : null; }
      case 'date_range': { const d = dates.slice().sort(); if (!d.length) return null; const a = new Date(d[0] + 'T00:00:00').getTime(), b = new Date(d[d.length - 1] + 'T00:00:00').getTime(); return Math.round((b - a) / 86400000); }
      case 'sum': return n ? tidy(nums.reduce((a, b) => a + b, 0)) : null;
      case 'avg': return nums.length ? tidy(nums.reduce((a, b) => a + b, 0) / nums.length) : null;
      case 'median': { if (!nums.length) return null; const xs = nums.slice().sort((a, b) => a - b); return tidy(xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2); }
      case 'min': return nums.length ? Math.min(...nums) : null;
      case 'max': return nums.length ? Math.max(...nums) : null;
      case 'range': return nums.length ? tidy(Math.max(...nums) - Math.min(...nums)) : null;
      default: return relRows.map((r) => formatPropValue(doc, rawOf(r), targetProp)).filter(Boolean).join(', ');
    }
  }
  if (prop.id === 'title') return fx ? (row.title || '') : row.title;
  const raw = row.props?.[prop.id] ?? null;
  if (!fx) return raw;
  if (prop.type === 'select' || prop.type === 'status') { const o = (prop.options || []).find((x: any) => x.id === raw); return o ? o.name : ''; }
  if (prop.type === 'multi_select' && Array.isArray(raw)) return raw.map((v) => (prop.options || []).find((x: any) => x.id === v)?.name).filter(Boolean);
  if (prop.type === 'relation' && Array.isArray(raw)) return raw.map((v) => pageById(doc, String(v))?.title || '').filter(Boolean);
  if (prop.type === 'files' && Array.isArray(raw)) return raw.map((f: any) => f?.name || String(f));
  return raw;
}

type FxTok = { t: string; v: any };
function fxTokens(src: string): FxTok[] {
  const out: FxTok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))!;
      out.push({ t: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1, s2 = '';
      while (j < src.length && src[j] !== c) { if (src[j] === '\\' && j + 1 < src.length) { s2 += src[j + 1] === 'n' ? '\n' : src[j + 1]; j += 2; } else { s2 += src[j]; j++; } }
      out.push({ t: 'str', v: s2 }); i = j + 1; continue;
    }
    if (/[\p{L}_$]/u.test(c)) {
      const m = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(src.slice(i))!;
      out.push({ t: 'id', v: m[0] }); i += m[0].length; continue;
    }
    const two = src.slice(i, i + 2);
    if (['==', '!=', '>=', '<=', '&&', '||'].includes(two)) { out.push({ t: 'op', v: two }); i += 2; continue; }
    if ('+-*/%^<>!(),.?:'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    throw new Error('Invalid character ' + c);
  }
  return out;
}

export function evalFormula(src: string, resolve: (name: string) => any): any {
  try {
    const toks = fxTokens(src);
    let k = 0;
    const peek = () => toks[k];
    const isOp = (v: string) => !!toks[k] && toks[k].t === 'op' && toks[k].v === v;
    const eat = (v: string) => { if (!isOp(v)) throw new Error('Expected ' + v); k++; };
    function callFn(name: string, args: any[]): any {
      const low = name.toLowerCase();
      const num = (x: any) => (x == null || x === '' ? 0 : Number(x));
      switch (low) {
        case 'if': return args[0] ? args[1] : (args.length > 2 ? args[2] : null);
        case 'concat': return args.map((a) => (a == null ? '' : String(a))).join('');
        case 'upper': return String(args[0] ?? '').toUpperCase();
        case 'lower': return String(args[0] ?? '').toLowerCase();
        case 'length': case 'len': return Array.isArray(args[0]) ? args[0].length : String(args[0] ?? '').length;
        case 'round': { const f = Math.pow(10, Math.max(-10, Math.min(10, Math.trunc(num(args[1] ?? 0))))); return Math.round((num(args[0]) + Number.EPSILON) * f) / f; }
        case 'floor': return Math.floor(num(args[0]));
        case 'ceil': return Math.ceil(num(args[0]));
        case 'abs': return Math.abs(num(args[0]));
        case 'min': return Math.min(...args.map(num));
        case 'max': return Math.max(...args.map(num));
        case 'sum': return args.reduce((a, b) => a + num(b), 0);
        case 'prop': return resolve(String(args[0] ?? ''));
        case 'format': return args[0] == null ? '' : String(typeof args[0] === 'number' ? Math.round(args[0] * 1000) / 1000 : args[0]);
        case 'today': { const d = new Date(); return d.toISOString().slice(0, 10); }
        case 'empty': { const v = args[0]; return v == null || v === '' || v === 0 || v === false || (Array.isArray(v) && !v.length) || (typeof v === 'number' && isNaN(v)); }
        case 'not': return !args[0];
        case 'and': return args.every((a) => !!a);
        case 'or': return args.some((a) => !!a);
        case 'ifs': { for (let i = 0; i + 1 < args.length; i += 2) if (args[i]) return args[i + 1]; return args.length % 2 === 1 ? args[args.length - 1] : null; }
        case 'trim': return String(args[0] ?? '').trim();
        case 'contains': return Array.isArray(args[0]) ? args[0].some((x) => String(x) === String(args[1] ?? '')) : String(args[0] ?? '').includes(String(args[1] ?? ''));
        case 'startswith': return String(args[0] ?? '').startsWith(String(args[1] ?? ''));
        case 'endswith': return String(args[0] ?? '').endsWith(String(args[1] ?? ''));
        case 'replace': return String(args[0] ?? '').replace(String(args[1] ?? ''), String(args[2] ?? ''));
        case 'join': return Array.isArray(args[0]) ? args[0].map((x) => String(x ?? '')).join(args[1] == null ? ', ' : String(args[1])) : args.slice(1).map((x) => String(x ?? '')).join(String(args[0] ?? ''));
        case 'slice': case 'substring': { const src = args[0]; const sub = Array.isArray(src) ? src : String(src ?? ''); const r = sub.slice(num(args[1]), args[2] == null ? undefined : num(args[2])); return Array.isArray(src) ? r : String(r); }
        case 'first': return Array.isArray(args[0]) ? (args[0][0] ?? null) : args[0];
        case 'last': return Array.isArray(args[0]) ? (args[0][args[0].length - 1] ?? null) : args[0];
        case 'at': { const l = Array.isArray(args[0]) ? args[0] : [args[0]]; const v = l[Math.trunc(num(args[1]))]; return v === undefined ? null : v; }
        case 'unique': { const l = Array.isArray(args[0]) ? args[0] : [args[0]]; return [...new Set(l)]; }
        case 'tonumber': return num(args[0]);
        case 'sqrt': return Math.sqrt(num(args[0]));
        case 'sign': return Math.sign(num(args[0]));
        case 'mod': return num(args[0]) % num(args[1]);
        case 'mean': case 'average': { const xs = args.map(num).filter((x) => isFinite(x)); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; }
        case 'median': { const xs = args.map(num).filter((x) => isFinite(x)).sort((a, b) => a - b); return !xs.length ? null : xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2; }
        case 'pi': return Math.PI;
        case 'e': return Math.E;
        case 'now': return new Date().toISOString().slice(0, 16);
        default: throw new Error('Unknown function ' + name);
      }
    }
    function primary(): any {
      const t = toks[k++];
      if (!t) throw new Error('Unexpected end');
      if (t.t === 'num' || t.t === 'str') return t.v;
      if (t.t === 'op' && t.v === '(') { const v = cond(); eat(')'); return v; }
      if (t.t === 'id') {
        const low = String(t.v).toLowerCase();
        if (low === 'true') return true;
        if (low === 'false') return false;
        if (low === 'null') return null;
        if (isOp('(')) { k++; const a: any[] = []; if (!isOp(')')) { for (;;) { a.push(cond()); if (isOp(',')) k++; else break; } } eat(')'); return callFn(t.v, a); }
        return resolve(t.v);
      }
      throw new Error('Unexpected token');
    }
    function postfix(): any {
      let v = primary();
      while (isOp('.')) {
        k++;
        const t = toks[k++];
        if (!t || t.t !== 'id') throw new Error('Expected function after .');
        let a: any[] = [];
        if (isOp('(')) { k++; if (!isOp(')')) { for (;;) { a.push(cond()); if (isOp(',')) k++; else break; } } eat(')'); }
        v = callFn(t.v, [v, ...a]);
      }
      return v;
    }
    function unary(): any {
      if (isOp('-')) { k++; const v = unary(); return v == null ? null : -Number(v); }
      if (isOp('!')) { k++; return !unary(); }
      if (isOp('+')) { k++; return unary(); }
      return pow();
    }
    function pow(): any {
      let v = postfix();
      if (isOp('^')) { k++; const e = unary(); v = Math.pow(Number(v), Number(e)); }
      return v;
    }
    function mul(): any {
      let v = unary();
      while (isOp('*') || isOp('/') || isOp('%')) { const op = toks[k++].v; const r = unary(); if (op === '*') v = Number(v) * Number(r); else if (op === '/') v = Number(r) === 0 ? null : Number(v) / Number(r); else v = Number(v) % Number(r); }
      return v;
    }
    function add(): any {
      let v = mul();
      while (isOp('+') || isOp('-')) { const op = toks[k++].v; const r = mul(); if (op === '+' && (typeof v === 'string' || typeof r === 'string')) v = String(v ?? '') + String(r ?? ''); else v = Number(v) + (op === '+' ? Number(r) : -Number(r)); }
      return v;
    }
    function cmp(): any {
      let v = add();
      while (['==', '!=', '>=', '<=', '>', '<'].includes(peek()?.v || '')) { const op = toks[k++].v; const r = add(); v = compare(v, r, op); }
      return v;
    }
    function and(): any { let v = cmp(); while (isOp('&&')) { k++; const r = cmp(); v = !!v && !!r; } return v; }
    function or(): any { let v = and(); while (isOp('||')) { k++; const r = and(); v = !!v || !!r; } return v; }
    function cond(): any { const v = or(); if (isOp('?')) { k++; const a = cond(); eat(':'); const b = cond(); return v ? a : b; } return v; }
    function compare(a: any, b: any, op: string): boolean {
      if (op === '==') return a === b || String(a ?? '') === String(b ?? '');
      if (op === '!=') return !(a === b || String(a ?? '') === String(b ?? ''));
      const an = Number(a), bn = Number(b);
      const bothNum = a !== '' && b !== '' && isFinite(an) && isFinite(bn) && !isNaN(an) && !isNaN(bn);
      const x: any = bothNum ? an : String(a ?? '');
      const y: any = bothNum ? bn : String(b ?? '');
      return op === '>' ? x > y : op === '<' ? x < y : op === '>=' ? x >= y : x <= y;
    }
    const out = cond();
    if (k < toks.length) throw new Error('Trailing tokens');
    return typeof out === 'number' && !isFinite(out) ? null : out;
  } catch { return null; }
}

function datePart(v: any): string { return typeof v === 'string' ? v.slice(0, 10) : ''; }

export function matchFilter(doc: Doc, row: Page, prop: any, f: any): boolean {
  if (!f || !prop) return true;
  const v = propRawValue(doc, row, prop);
  const effKind = (val: any): string => {
    if (typeof val === 'number') return 'number';
    if (typeof val === 'boolean') return 'checkbox';
    if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val)) return 'date';
    if (Array.isArray(val)) return 'multi';
    return 'text';
  };
  const kind = prop.type === 'formula' || prop.type === 'rollup' ? effKind(v)
    : prop.type === 'number' || prop.type === 'unique_id' ? 'number'
    : prop.type === 'select' || prop.type === 'status' ? 'option'
    : prop.type === 'multi_select' || prop.type === 'person' ? 'multi'
    : prop.type === 'date' || prop.type === 'date_range' ? 'date'
    : prop.type === 'checkbox' ? 'checkbox' : 'text';
  const isEmpty = v == null || v === '' || (Array.isArray(v) && !v.length) || (kind === 'checkbox' && !v);
  if (f.op === 'empty') return isEmpty;
  if (f.op === 'not_empty') return !isEmpty;
  if (kind === 'checkbox') return f.op === 'unchecked' ? !v : !!v;
  if (kind === 'number') {
    if (f.value === '' || f.value == null) return true;
    const a = Number(v), b = Number(f.value);
    if (isEmpty || !isFinite(a)) return false;
    return (({ eq: a === b, ne: a !== b, gt: a > b, lt: a < b, ge: a >= b, le: a <= b } as any)[f.op] ?? true) as boolean;
  }
  if (kind === 'option') {
    if (!f.value) return true;
    let same: boolean;
    if (String(f.value).startsWith('g:')) {
      const opt = (prop.options || []).find((o: any) => o.id === v);
      same = !!opt && (['todo', 'doing', 'done'].includes(opt.group) ? opt.group : 'todo') === String(f.value).slice(2);
    } else same = v === f.value;
    return f.op === 'is_not' ? !same : same;
  }
  if (kind === 'multi') { if (!f.value) return true; const has = Array.isArray(v) && v.includes(f.value); return f.op === 'has_not' ? !has : has; }
  if (kind === 'date') {
    const relMap: Record<string, number> = { today: 0, yesterday: -1, tomorrow: 1, one_week_ago: -7, one_week_from_now: 7 };
    let fv = String(f.value || '');
    if (relMap[fv] != null) { const d = new Date(); d.setDate(d.getDate() + relMap[fv]); fv = d.toISOString().slice(0, 10); }
    else if (fv === 'one_month_ago' || fv === 'one_month_from_now' || fv === 'one_year_ago' || fv === 'one_year_from_now') { const d = new Date(); const months = fv.includes('month') ? (fv.startsWith('one_month_ago') ? -1 : 1) : (fv.startsWith('one_year_ago') ? -12 : 12); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + months); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); fv = d.toISOString().slice(0, 10); }
    const b = datePart(fv);
    const range = String(v ?? '').split('/');
    const a = datePart(range[0]), z = datePart(range[range.length - 1]);
    if (!b) return true;
    if (!a) return false;
    return (({ is: a <= b && b <= z, before: a < b, after: z > b, on_before: a <= b, on_after: z >= b } as any)[f.op] ?? true) as boolean;
  }
  const bb = String(f.value ?? '').toLowerCase();
  if (!bb) return true;
  const a = formatPropValue(doc, v, prop).toLowerCase();
  return (({ contains: a.includes(bb), not_contains: !a.includes(bb), is: a === bb, is_not: a !== bb, starts: a.startsWith(bb) } as any)[f.op] ?? true) as boolean;
}

function sortKey(doc: Doc, row: Page, prop: any): any {
  const v = propRawValue(doc, row, prop);
  if (prop.type === 'formula' || prop.type === 'rollup') {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return String(v);
  }
  if (prop.type === 'number' || prop.type === 'unique_id') { const n = Number(v); return v === '' || v == null || !isFinite(n) ? null : n; }
  if (prop.type === 'select') { const i = (prop.options || []).findIndex((o: any) => o.id === v); return i < 0 ? null : i; }
  if (prop.type === 'status') { const i = (prop.options || []).findIndex((o: any) => o.id === v); return i < 0 ? null : i; }
  if (prop.type === 'checkbox') return v ? 1 : 0;
  if (prop.type === 'date' || prop.type === 'date_range') return v ? String(v) : null;
  if (prop.id === 'title') return row.title || null;
  const t = formatPropValue(doc, v, prop);
  return t || null;
}

export function applyView(doc: Doc, rows: Page[], view: any, props: any[]): Page[] {
  if (!view) return rows;
  const NO_VALUE = new Set(['empty', 'not_empty', 'checked', 'unchecked']);
  const activeCond = (f: any) => NO_VALUE.has(f.op) || (f.value !== '' && f.value != null);
  const matchNode = (row: Page, node: any): boolean | null => {
    if (Array.isArray(node?.items)) return matchList(row, node.items, node.group === 'or' ? 'or' : 'and');
    const prop = props.find((p) => p.id === node?.prop);
    if (!prop || !activeCond(node)) return null;
    return matchFilter(doc, row, prop, node);
  };
  const matchList = (row: Page, items: any[], op: string): boolean | null => {
    let seen = false;
    for (const node of items || []) {
      const r = matchNode(row, node);
      if (r === null) continue;
      seen = true;
      if (op === 'or' ? r : !r) return op === 'or';
    }
    return seen ? op !== 'or' : null;
  };
  let out = rows.filter((r) => matchList(r, Array.isArray(view.filters) ? view.filters : [], view.filterOp === 'or' ? 'or' : 'and') !== false);
  const sorts: any[] = Array.isArray(view.sorts) ? view.sorts : [];
  if (sorts.length) {
    out = out.map((r, i) => ({ r, i })).sort((A, B) => {
      for (const s2 of sorts) {
        const prop = props.find((p) => p.id === s2.prop);
        if (!prop) continue;
        const a = sortKey(doc, A.r, prop), b = sortKey(doc, B.r, prop);
        if (a == null && b == null) continue;
        if (a == null) return 1;
        if (b == null) return -1;
        const c = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true });
        if (c) return s2.desc ? -c : c;
      }
      return A.i - B.i;
    }).map((x) => x.r);
  }
  return out;
}

export function remapPageRefs(pages: Page[], idMap: Map<string, string>): Page[] {
  const remapVal = (v: any): any => {
    if (typeof v === 'string' && idMap.has(v)) return idMap.get(v);
    if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'string' && idMap.has(x))) return v.map((x) => idMap.get(x));
    return v;
  };
  return pages.map((p) => {
    const copy: Page = JSON.parse(JSON.stringify(p));
    if (copy.props) for (const k of Object.keys(copy.props)) copy.props[k] = remapVal(copy.props[k]);
    for (const b of copy.blocks || []) {
      if (b.page && idMap.has(b.page)) b.page = idMap.get(b.page);
      if (typeof b.db === 'string' && idMap.has(b.db)) b.db = idMap.get(b.db);
      if (typeof b.html === 'string') for (const [oldId, newId] of idMap) b.html = b.html.split(`data-page="${oldId}"`).join(`data-page="${newId}"`).split(`#p/${oldId}`).join(`#p/${newId}`);
    }
    return copy;
  });
}

export function formatPropForRow(doc: Doc, row: Page, prop: any): string {
  if (!prop) return '';
  if (prop.type === 'formula' || prop.type === 'rollup') {
    const raw = propRawValue(doc, row, prop);
    if (raw == null || raw === '') return '';
    if (Array.isArray(raw)) return raw.map((v) => String(v ?? '')).filter(Boolean).join(', ');
    return typeof raw === 'number' ? String(Math.round(raw * 1000) / 1000) : String(raw);
  }
  return formatPropValue(doc, prop.id === 'title' ? row.title : row.props?.[prop.id], prop);
}

export function backlinksOf(doc: Doc, pageId: string): { page: Page; blockId: string | null; text: string }[] {
  const out: { page: Page; blockId: string | null; text: string }[] = [];
  for (const p of doc.pages || []) {
    if (p.id === pageId) continue;
    for (const b of p.blocks || []) {
      if (b.type === 'page' && b.page === pageId) { out.push({ page: p, blockId: b.id, text: p.title || 'Untitled' }); continue; }
      const htmls = [typeof b.html === 'string' ? b.html : '', typeof b.caption === 'string' ? b.caption : ''];
      if (htmls.some((h) => h.includes(`data-page="${pageId}"`))) out.push({ page: p, blockId: b.id, text: blockPlainText(b).slice(0, 80) || p.title || 'Untitled' });
    }
  }
  return out;
}

export type Automation = {
  id: string; name?: string; off?: boolean;
  trigger: { type: string; prop?: string; to?: any };
  actions: { prop: string; value?: any; now?: boolean; clear?: boolean }[];
};

export function runAutomations(doc: Doc, dbPage: Page | undefined, row: Page, trigger: { type: 'add' } | { type: 'edit'; prop: string }): string[] {
  const applied: string[] = [];
  const list: Automation[] = Array.isArray(dbPage?.db?.automations) ? dbPage.db.automations : [];
  if (!list.length || !dbPage) return applied;
  for (const a of list) {
    if (!a || a.off) continue;
    const t = a.trigger || ({ type: 'add' } as any);
    if (trigger.type === 'add') { if (t.type !== 'add') continue; }
    else {
      if (t.type !== 'edit' || t.prop !== trigger.prop) continue;
      if (t.to !== undefined && row.props?.[trigger.prop] !== t.to) continue;
    }
    row.props = { ...(row.props || {}) };
    for (const act of a.actions || []) {
      if (!act?.prop) continue;
      if (act.clear) delete row.props[act.prop];
      else if (act.now) row.props[act.prop] = new Date().toISOString().slice(0, 10);
      else row.props[act.prop] = JSON.parse(JSON.stringify(act.value ?? null));
    }
    applied.push(a.name || a.id);
  }
  return applied;
}

export function changedPropKeys(before: Record<string, any> | undefined, after: Record<string, any> | undefined): string[] {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  const out: string[] = [];
  for (const k of keys) if (JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null)) out.push(k);
  return out;
}

export function mdInline(text: string): string {
  let h = escapeHtml(text);
  h = h.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>');
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  h = h.replace(/(^|[^*])\*([^\n*]+)\*/g, '$1<i>$2</i>');
  h = h.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  return h;
}

export function mdToBlocks(md: string): Block[] {
  const out: Block[] = [];
  const lines = String(md || '').split(/\r?\n/);
  let codeBuf: string[] | null = null;
  let codeLang = '';
  let para: string[] = [];
  const flushPara = () => {
    if (!para.length) return;
    out.push(newBlock('p', { html: mdInline(para.join(' ')) }));
    para = [];
  };
  for (const line of lines) {
    if (codeBuf) {
      if (/^```\s*$/.test(line)) { out.push(newBlock('code', { text: codeBuf.join('\n'), lang: codeLang || 'text' })); codeBuf = null; }
      else codeBuf.push(line);
      continue;
    }
    const fence = line.match(/^```(\S*)\s*$/);
    if (fence) { flushPara(); codeBuf = []; codeLang = fence[1] || ''; continue; }
    if (!line.trim()) { flushPara(); continue; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { flushPara(); out.push(newBlock('h' + Math.min(3, h[1].length), { html: mdInline(h[2].trim()) })); continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flushPara(); out.push(newBlock('divider')); continue; }
    const todo = line.match(/^\s*- \[([ xX])\]\s+(.*)$/);
    if (todo) { flushPara(); out.push(newBlock('todo', { html: mdInline(todo[2]), checked: todo[1].toLowerCase() === 'x' })); continue; }
    const bullet = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (bullet) { flushPara(); out.push(newBlock('bullet', { html: mdInline(bullet[2]), indent: Math.min(4, Math.floor(bullet[1].length / 2)) })); continue; }
    const num = line.match(/^(\s*)\d+\.\s+(.*)$/);
    if (num) { flushPara(); out.push(newBlock('number', { html: mdInline(num[2]), indent: Math.min(4, Math.floor(num[1].length / 2)) })); continue; }
    const quote = line.match(/^>\s?(.*)$/);
    if (quote) { flushPara(); out.push(newBlock('quote', { html: mdInline(quote[1]) })); continue; }
    para.push(line.trim());
  }
  if (codeBuf) out.push(newBlock('code', { text: codeBuf.join('\n'), lang: codeLang || 'text' }));
  flushPara();
  return out.length ? out : [newBlock('p')];
}

export function htmlToBlocks(html: string): Block[] {
  const out: Block[] = [];
  const re = /<(h[1-6]|p|li|blockquote|pre)[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(html || ''))) !== null) {
    const tag = m[1].toLowerCase();
    const inner = m[2].replace(/<br\s*\/?>/gi, ' ');
    const text = htmlToText(inner);
    if (!text.trim()) continue;
    if (tag === 'pre') out.push(newBlock('code', { text, lang: 'text' }));
    else if (tag === 'li') out.push(newBlock('bullet', { html: inner }));
    else if (tag === 'blockquote') out.push(newBlock('quote', { html: inner }));
    else if (tag.startsWith('h')) out.push(newBlock('h' + Math.min(3, parseInt(tag[1], 10) || 1), { html: inner }));
    else out.push(newBlock('p', { html: inner }));
  }
  if (out.length) return out;
  return mdToBlocks(htmlToText(html));
}

/** Allowlist sanitizer for block HTML (rich editor + untrusted imports). Keeps formatting tags and safe attrs only. */
export function sanitizeHtml(html: string): string {
  const ALLOWED = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'del', 'code', 'a', 'time', 'span', 'br', 'mark', 'sub', 'sup']);
  const ATTR_OK: Record<string, string[]> = {
    a: ['href', 'data-page', 'data-block'],
    time: ['data-date', 'data-remind'],
    span: ['data-color', 'data-tex'],
  };
  let out = '';
  const tagRe = /<[^>]+>|[^<]+/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(String(html || ''))) !== null) {
    const tok = m[0];
    if (!tok.startsWith('<')) { out += tok; continue; }
    const close = /^<\//.test(tok);
    const nameM = tok.match(/^<\/?\s*([a-zA-Z0-9]+)/);
    const name = nameM ? nameM[1].toLowerCase() : '';
    if (!ALLOWED.has(name)) continue;
    if (name === 'br') { out += '<br/>'; continue; }
    if (close) { out += `</${name}>`; continue; }
    let attrs = '';
    for (const attr of ATTR_OK[name] || []) {
      const am = tok.match(new RegExp(attr + '="([^"]*)"')) || tok.match(new RegExp(attr + "='([^']*)'"));
      if (!am) continue;
      const val = am[1];
      if (attr === 'href' && !(/^(https?:\/\/|#p\/)/i.test(val))) continue;
      if (attr === 'data-page' || attr === 'data-block') { if (/[<>"'&\s]/.test(val)) continue; }
      if (attr === 'data-date' && !validDateAttr(val)) continue;
      if (attr === 'data-remind' && !/^\d+[mhdw]$|^0$/.test(val)) continue;
      attrs += ` ${attr}="${escapeHtml(val)}"`;
    }
    out += `<${name}${attrs}>`;
  }
  return out;
}
