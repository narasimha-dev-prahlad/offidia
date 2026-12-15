import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image as RNImage, Linking, PanResponder, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import {
  Bookmark, Check, ChevronDown, ChevronRight, Code, Database, ExternalLink, File, FileText, GripVertical,
  ArrowDown, ArrowUp, Hash, Image as ImageIcon, Lightbulb, List, ListOrdered, Minus, MousePointerClick, Music, Quote, Sigma,
  Table as TableIcon, Type, Video,
} from 'lucide-react-native';
import type { Block, Page } from '../types';
import { BLOCK_KINDS, ancestorsOf, blockPlainText, dateLabel, escapeHtml, htmlToText, newBlock, pageById, parseSegments, sanitizeHtml, uid } from '../lib';
import { useStore } from '../store';
import { Chip, Field, RemindEditor, RowItem, SectionTitle, Sheet } from './ui';
import { DatabaseView } from './DatabaseView';
import { PageIcon } from './PageIcon';

const TEXT_BG: Record<string, string> = { red: '#d44c47', blue: '#337ea9', green: '#448361', yellow: '#cb912f', orange: '#d9730d', purple: '#9065b0', pink: '#c14c8a', brown: '#9f6b53', gray: '#787774' };
const BLOCK_BG: Record<string, string> = {
  gray_bg: '#f1f1ef', red_bg: '#fdebec', blue_bg: '#e7f3f8', green_bg: '#edf3ec', yellow_bg: '#fbf3db',
  orange_bg: '#fbecdd', purple_bg: '#f6f3f9', pink_bg: '#faf1f5', brown_bg: '#f4eeee',
};
const COLORS = ['default', 'gray_bg', 'red_bg', 'blue_bg', 'green_bg', 'yellow_bg', 'orange_bg', 'purple_bg', 'pink_bg'];

export function iconForType(type: string): React.ReactNode {
  const p = { size: 18, color: '#787774' } as any;
  switch (type) {
    case 'h1': case 'h2': case 'h3': return <Hash {...p} />;
    case 'bullet': return <List {...p} />;
    case 'number': return <ListOrdered {...p} />;
    case 'todo': return <Check {...p} />;
    case 'toggle': return <ChevronRight {...p} />;
    case 'quote': return <Quote {...p} />;
    case 'callout': return <Lightbulb {...p} />;
    case 'code': return <Code {...p} />;
    case 'table': return <TableIcon {...p} />;
    case 'divider': return <Minus {...p} />;
    case 'bookmark': return <Bookmark {...p} />;
    case 'image': return <ImageIcon {...p} />;
    case 'video': return <Video {...p} />;
    case 'audio': return <Music {...p} />;
    case 'equation': return <Sigma {...p} />;
    case 'toc': return <List {...p} />;
    case 'page': return <FileText {...p} />;
    case 'database': return <Database {...p} />;
    case 'button': return <MousePointerClick {...p} />;
    default: return <Type {...p} />;
  }
}

function applyMarkdown(text: string): string {
  let h = escapeHtml(text);
  h = h.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>');
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  h = h.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  h = h.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/\n/g, '<br/>');
  return h;
}

const PREFIX_TYPES: [RegExp, string][] = [
  [/^#\s+/, 'h1'], [/^##\s+/, 'h2'], [/^###\s+/, 'h3'],
  [/^-\s+/, 'bullet'], [/^\d+\.\s+/, 'number'], [/^\[\]\s+/, 'todo'],
  [/^>\s+/, 'quote'], [/^>>\s+/, 'toggle'], [/^---$/, 'divider'], [/^```$/, 'code'],
];

type Props = {
  block: Block;
  page: Page;
  editable: boolean;
  small: boolean;
  numberIndex?: number;
  focused: boolean;
  onFocus: (id: string) => void;
  onOpenPage: (id: string) => void;
  mutate: (id: string, fn: (b: Block) => void) => void;
  insertAfter: (id: string, type: string) => void;
  deleteBlock: (id: string) => void;
  moveBlock: (id: string, dir: -1 | 1) => void;
  duplicateBlock: (id: string) => void;
  runButton: (b: Block) => void;
  commentCount?: number;
  onAddComment?: (blockId: string, text: string) => void;
  onOpenComments?: (blockId?: string) => void;
};

export function BlockView(props: Props) {
  const { block, page, editable, small, numberIndex, focused, onFocus, onOpenPage, mutate, insertAfter, deleteBlock, moveBlock, duplicateBlock, runButton, commentCount, onAddComment, onOpenComments } = props;
  const store = useStore();
  const dark = store.dark;
  const doc = store.doc;
  const [menu, setMenu] = useState(false);
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [remindOpen, setRemindOpen] = useState(false);
  const [pagePick, setPagePick] = useState(false);
  const [localText, setLocalText] = useState<string>(() => blockPlainText(block));
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const dragY = useRef(new Animated.Value(0)).current;
  const dragStartY = useRef<number | null>(null);
  const checkPop = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    checkPop.setValue(0.5);
    Animated.spring(checkPop, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 8 }).start();
  }, [block.checked, checkPop]);
  const lastCommitted = useRef(localText);

  useEffect(() => {
    if (!focused) {
      const t = blockPlainText(block);
      setLocalText(t);
      lastCommitted.current = t;
    }
  }, [block, focused]);

  const plain = blockPlainText(block);
  const isTextBlock = !['code', 'equation', 'table', 'bookmark', 'image', 'video', 'audio', 'file', 'pdf', 'embed', 'page', 'database', 'button', 'toc', 'breadcrumb', 'divider', 'columns', 'column', 'synced'].includes(block.type);
  const indent = Math.min(4, block.indent || 0);
  const placeholder = block.type.startsWith('h') ? 'Heading' : block.type === 'todo' ? 'To-do' : "Type '/' for blocks";

  function linkify(text: string): string {
    const tokens: { tok: string; html: string }[] = [];
    const withTokens = text.replace(/\[\[([^\]]+)\]\]/g, (_m, title) => {
      const pg = (doc.pages || []).find((x) => (x.title || '').toLowerCase() === String(title).trim().toLowerCase());
      if (!pg) return title;
      const tok = '\u0001' + tokens.length + '\u0002';
      tokens.push({ tok, html: `<a href="#p/${pg.id}" data-page="${pg.id}">${escapeHtml(String(title).trim())}</a>` });
      return tok;
    });
    let h = applyMarkdown(withTokens);
    for (const t of tokens) h = h.split(t.tok).join(t.html);
    return h;
  }

  function wrapSelection(left: string, right: string, promptUrl?: boolean, promptPage?: boolean) {
    let L = left, R = right, selText = 'text';
    try {
      const ta = document.activeElement as any;
      if (ta && typeof ta.setRangeText === 'function' && ta.tagName === 'TEXTAREA') {
        const st = ta.selectionStart ?? localText.length;
        const en = ta.selectionEnd ?? st;
        selText = localText.slice(st, en) || selText;
        if (promptUrl) {
          const url = typeof window !== 'undefined' ? window.prompt('Link URL', 'https://') : null;
          if (!url) return;
          L = '['; R = `](${url})`;
        } else if (promptPage) {
          const title = typeof window !== 'undefined' ? window.prompt('Page title to link', '') : null;
          if (!title) return;
          L = '[['; R = ']]'; selText = title;
        }
        ta.focus();
        ta.setRangeText(L + selText + R, st, en, 'end');
        setLocalText(ta.value);
        requestAnimationFrame(() => { try { ta.setSelectionRange(st + L.length, st + L.length + selText.length); } catch { /* ignore */ } });
        return;
      }
    } catch { /* fall through */ }
    setLocalText(localText + L + selText + R);
  }

  function commitText(next: string, insertBelow: boolean) {
    let text = next;
    let type = block.type;
    if (!insertBelow) {
      for (const [re, t] of PREFIX_TYPES) {
        if (re.test(text)) { text = text.replace(re, ''); type = t; break; }
      }
    }
    const changed = text !== lastCommitted.current || type !== block.type;
    lastCommitted.current = text;
    if (changed) {
      mutate(block.id, (b) => {
        b.type = type;
        if (type === 'code') { b.text = text; b.lang = b.lang || 'javascript'; }
        else if (type === 'divider') { delete b.html; }
        else b.html = linkify(text);
        if (type === 'todo' && b.checked === undefined) b.checked = false;
        if (type === 'toggle' && b.open === undefined) b.open = true;
      });
    } else if (insertBelow && text.trim() === '' && type !== 'divider') {
      // Empty Enter on a list block demotes to paragraph (desktop behaviour), otherwise new block below.
      if (['bullet', 'number', 'todo'].includes(block.type)) {
        mutate(block.id, (b) => { b.type = 'p'; b.checked = undefined; });
        return;
      }
    }
    if (insertBelow) {
      const nt = type === 'divider' ? 'p' : (['h1', 'h2', 'h3'].includes(type) ? 'p' : type);
      insertAfter(block.id, (nt || 'p') as string);
    }
  }

  function onTextChange(v: string) {
    setLocalText(v);
    if (v.startsWith('/')) setSlashQuery(v.slice(1).toLowerCase());
    else setSlashQuery(null);
  }

  function pickSlash(type: string) {
    setSlashQuery(null);
    mutate(block.id, (b) => {
      const keep = blockPlainText(b).replace(/^\s*\/\S*/, '').trim();
      b.type = type;
      if (type === 'code') { b.text = keep; b.lang = 'javascript'; delete b.html; }
      else if (type === 'equation') { b.tex = keep; delete b.html; }
      else if (type === 'table') { b.rows = [['', ''], ['', '']]; b.hrow = true; delete b.html; }
      else if (type === 'bookmark') { b.url = 'https://example.com/'; b.title = keep || ''; delete b.html; }
      else if (type === 'database') { b.db = page.id; delete b.html; }
      else if (type === 'page') { b.page = page.id; delete b.html; }
      else if (type === 'button') { b.label = keep || 'Button'; b.actions = []; delete b.html; }
      else if (['divider', 'toc', 'breadcrumb'].includes(type)) { delete b.html; }
      else b.html = linkify(keep);
      if (type === 'todo') b.checked = false;
      if (type === 'toggle') b.open = true;
      if (type === 'callout') b.icon = b.icon || '💡';
    });
    setLocalText('');
    lastCommitted.current = '';
    onFocus(block.id);
  }

  const slashKinds = useMemo(() => {
    if (slashQuery == null) return [];
    return BLOCK_KINDS.filter((k) => (k.label + ' ' + k.type).toLowerCase().includes(slashQuery));
  }, [slashQuery]);

  const dragPan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderMove: (_e, g) => { dragY.setValue(g.dy); },
    onPanResponderRelease: (_e, g) => {
      const steps = Math.round(g.dy / 44);
      if (steps !== 0) {
        const dir = steps > 0 ? 1 : -1;
        for (let i = 0; i < Math.abs(steps); i++) moveBlock(block.id, dir as -1 | 1);
      } else if (Math.abs(g.dy) < 8) {
        setMenu(true);
      }
      Animated.timing(dragY, { toValue: 0, duration: 120, useNativeDriver: false }).start();
    },
    onPanResponderTerminate: () => { Animated.timing(dragY, { toValue: 0, duration: 120, useNativeDriver: false }).start(); },
  });

  const gutter = editable ? (
    <View className="flex-row items-center" style={{ width: 64 }}>
      <View accessibilityLabel="Drag block, tap for menu" {...dragPan.panHandlers} {...(Platform.OS === 'web' ? ({
        onPointerDown: (e: any) => { dragStartY.current = e.clientY ?? null; try { e.currentTarget?.setPointerCapture?.(e.pointerId); } catch { /* ignore */ } },
        onPointerMove: (e: any) => { if (dragStartY.current != null && e.clientY != null) dragY.setValue(e.clientY - dragStartY.current); },
        onPointerUp: (e: any) => {
          const dy = dragStartY.current != null && e.clientY != null ? e.clientY - dragStartY.current : 0;
          dragStartY.current = null;
          const steps = Math.round(dy / 44);
          if (steps !== 0) {
            const dir = steps > 0 ? 1 : -1;
            for (let i = 0; i < Math.abs(steps); i++) moveBlock(block.id, dir as -1 | 1);
          } else if (Math.abs(dy) < 8) {
            setMenu(true);
          }
          Animated.timing(dragY, { toValue: 0, duration: 120, useNativeDriver: false }).start();
        },
      } as any) : {})} className="items-center justify-center" style={{ width: 26, height: 36 }}>
        <GripVertical size={15} color={dark ? '#8a8a86' : '#a5a49f'} />
      </View>
      <Pressable accessibilityLabel="Move block up" onPress={() => moveBlock(block.id, -1)} className="items-center justify-center" style={{ width: 18, height: 36, opacity: 0.55 }}>
        <ArrowUp size={12} color={dark ? '#8a8a86' : '#a5a49f'} />
      </Pressable>
      <Pressable accessibilityLabel="Move block down" onPress={() => moveBlock(block.id, 1)} className="items-center justify-center" style={{ width: 18, height: 36, opacity: 0.55 }}>
        <ArrowDown size={12} color={dark ? '#8a8a86' : '#a5a49f'} />
      </Pressable>
    </View>
  ) : null;

  const prefixNode = (() => {
    if (block.type === 'bullet') return <Text style={{ width: 22, textAlign: 'center', fontSize: 16, color: dark ? '#e3e2e0' : '#37352f' }}>•</Text>;
    if (block.type === 'number' && numberIndex != null) return <Text style={{ width: 26, fontSize: 16, color: dark ? '#e3e2e0' : '#37352f' }}>{numberIndex + 1}.</Text>;
    if (block.type === 'todo') {
      return (
        <Pressable accessibilityLabel="Toggle to-do" disabled={!editable} onPress={() => mutate(block.id, (b) => { b.checked = !b.checked; if (b.checked) delete b.remind; })}
          style={{ width: 22, height: 24, alignItems: 'center', justifyContent: 'center' }}>
          <Animated.View style={{ width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: block.checked ? '#2383e2' : '#a5a49f', backgroundColor: block.checked ? '#2383e2' : 'transparent', alignItems: 'center', justifyContent: 'center', transform: [{ scale: checkPop }] }}>
            {block.checked ? <Check size={13} color="#fff" /> : null}
          </Animated.View>
        </Pressable>
      );
    }
    if (block.type === 'toggle') {
      return (
        <Pressable accessibilityLabel="Toggle" onPress={() => mutate(block.id, (b) => { b.open = !b.open; })} style={{ width: 22, height: 24, alignItems: 'center', justifyContent: 'center' }}>
          {block.open ? <ChevronDown size={16} color={dark ? '#e3e2e0' : '#37352f'} /> : <ChevronRight size={16} color={dark ? '#e3e2e0' : '#37352f'} />}
        </Pressable>
      );
    }
    return null;
  })();

  const fontStyle = block.type === 'h1' ? { fontSize: 30, fontWeight: '700' as const, marginTop: 18 }
    : block.type === 'h2' ? { fontSize: 24, fontWeight: '700' as const, marginTop: 14 }
    : block.type === 'h3' ? { fontSize: 19, fontWeight: '600' as const, marginTop: 10 }
    : { fontSize: small ? 14 : 16 };

  function renderRich(): React.ReactNode {
    const segs = parseSegments(block.html || '');
    if (!segs.length) return <Text style={{ color: '#a5a49f' }}>{focused ? '' : placeholder}</Text>;
    return (
      <Text style={[{ color: dark ? '#e3e2e0' : '#37352f', lineHeight: 26 }, fontStyle, block.checked ? { textDecorationLine: 'line-through', color: '#a5a49f' } : null]}>
        {segs.map((s, i) => {
          const tx: any = {};
          if (s.bold) tx.fontWeight = '700';
          if (s.italic) tx.fontStyle = 'italic';
          if (s.strike) tx.textDecorationLine = (tx.textDecorationLine ? tx.textDecorationLine + ' line-through' : 'line-through');
          if (s.underline) tx.textDecorationLine = (tx.textDecorationLine ? tx.textDecorationLine + ' underline' : 'underline');
          if (s.code) { tx.fontFamily = 'monospace'; tx.backgroundColor = dark ? '#2f2f2f' : '#f1f1ef'; tx.borderRadius = 4; }
          if (s.tex) tx.fontFamily = 'monospace';
          if (s.color && TEXT_BG[s.color]) tx.color = TEXT_BG[s.color];
          if (s.color && BLOCK_BG[s.color]) tx.backgroundColor = BLOCK_BG[s.color];
          if (s.date) { tx.backgroundColor = dark ? '#1f3a54' : '#e7f3f8'; tx.color = '#2383e2'; tx.borderRadius = 4; }
          const inner = s.date ? `${s.text} · ${dateLabel(s.date)}`.replace(s.text, s.text) : (s.tex ? `ƒ ${s.text}` : s.text);
          if (editable && s.pageId) return <Text key={i} style={tx} onPress={() => onOpenPage(s.pageId!)}>{inner}</Text>;
          if (!editable && s.pageId) return <Text key={i} style={tx} onPress={() => onOpenPage(s.pageId!)}>{inner}</Text>;
          return <Text key={i} style={tx}>{inner}</Text>;
        })}
      </Text>
    );
  }

  function richExec(cmd: string, value?: string) {
    try {
      const d = document as any;
      d.execCommand(cmd, false, value);
    } catch { /* unsupported */ }
  }

  function renderRichEditor(): React.ReactNode {
    const btn = (label: string, run: () => void) => (
      <Pressable key={label} accessibilityLabel={`Format ${label}`}
        onPress={() => {}}
        {...({ onPointerDown: (e: any) => { e.preventDefault?.(); run(); } } as any)}
        className="rounded px-2 py-1" style={{ backgroundColor: dark ? '#2f2f2f' : '#f1f1ef' }}>
        <Text className="text-xs font-semibold" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{label}</Text>
      </Pressable>
    );
    return (
      <View className="flex-1">
        <View className="flex-row flex-wrap items-center gap-1 pb-1">
          {btn('B', () => richExec('bold'))}
          {btn('I', () => richExec('italic'))}
          {btn('U', () => richExec('underline'))}
          {btn('S', () => richExec('strikeThrough'))}
          {btn('Code', () => {
            const sel = window.getSelection();
            const text = sel && !sel.isCollapsed ? sel.toString() : 'code';
            richExec('insertHTML', `<code>${escapeHtml(text)}</code>`);
          })}
          {btn('Link', () => {
            const url = typeof window !== 'undefined' ? window.prompt('Link URL', 'https://') : null;
            if (url) richExec('createLink', url);
          })}
          {btn('Page', () => {
            const title = typeof window !== 'undefined' ? window.prompt('Page title to link', '') : null;
            if (!title) return;
            const pg = (doc.pages || []).find((x) => (x.title || '').toLowerCase() === title.trim().toLowerCase());
            if (pg) richExec('insertHTML', `<a href="#p/${pg.id}" data-page="${pg.id}">${escapeHtml(title.trim())}</a>`);
            else richExec('insertText', '[[' + title.trim() + ']]');
          })}
          <Text className="text-xs text-neutral-400">rich text · Enter = new block</Text>
        </View>
        {React.createElement('div', {
          key: block.id,
          contentEditable: true,
          suppressContentEditableWarning: true,
          dangerouslySetInnerHTML: { __html: sanitizeHtml(block.html || '') },
          ref: (el: any): void => { if (el && typeof document !== 'undefined' && document.activeElement !== el) { try { el.focus(); } catch { /* ignore */ } } },
          onFocus: () => onFocus(block.id),
          onBlur: (e: any) => {
            const v = sanitizeHtml(e.currentTarget.innerHTML || '');
            const plain = (e.currentTarget.textContent || '').trim();
            if (v !== (block.html || '') || plain !== blockPlainText(block)) mutate(block.id, (b) => { b.html = v; });
          },
          onInput: (e: any) => {
            const t = e.currentTarget.textContent || '';
            if (t.startsWith('/')) setSlashQuery(t.slice(1).toLowerCase());
            else setSlashQuery(null);
          },
          onKeyDown: (e: any) => {
            if ((e.ctrlKey || e.metaKey) && typeof e.key === 'string') {
              const k = e.key.toLowerCase();
              if (k === 'b') { e.preventDefault(); richExec('bold'); return; }
              if (k === 'i') { e.preventDefault(); richExec('italic'); return; }
              if (k === 'u') { e.preventDefault(); richExec('underline'); return; }
              if (k === 'e') { e.preventDefault(); richExec('insertHTML', '<code>code</code>'); return; }
              if (k === 'k') { e.preventDefault(); const url = window.prompt('Link URL', 'https://'); if (url) richExec('createLink', url); return; }
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              const v = sanitizeHtml(e.currentTarget.innerHTML || '');
              mutate(block.id, (b) => { b.html = v; });
              insertAfter(block.id, (block.type === 'h1' || block.type === 'h2' || block.type === 'h3') ? 'p' : block.type);
            }
          },
          style: {
            outline: 'none', minHeight: 24, color: dark ? '#e3e2e0' : '#37352f',
            fontSize: (fontStyle as any).fontSize, fontWeight: (fontStyle as any).fontWeight || 'normal',
            lineHeight: '26px', padding: '2px 0',
            textDecoration: block.checked ? 'line-through' : 'none',
            fontStyle: block.type === 'quote' ? 'italic' : undefined,
          } as any,
        })}
      </View>
    );
  }

  function renderTextEditor(): React.ReactNode {
    if (Platform.OS === 'web') return renderRichEditor();
    return (
      <View className="flex-1">
      <View className="flex-row flex-wrap items-center gap-1 pb-1">
        {([
          { label: 'B', run: () => wrapSelection('**', '**') },
          { label: 'I', run: () => wrapSelection('*', '*') },
          { label: 'S', run: () => wrapSelection('~~', '~~') },
          { label: 'Code', run: () => wrapSelection('`', '`') },
          { label: 'Link', run: () => wrapSelection('', '', true) },
          { label: 'Page', run: () => wrapSelection('', '', false, true) },
        ] as const).map((btn) => (
          <Pressable key={btn.label} accessibilityLabel={`Format ${btn.label}`} onPress={btn.run} className="rounded px-2 py-1" style={{ backgroundColor: dark ? '#2f2f2f' : '#f1f1ef' }}>
            <Text className="text-xs font-semibold" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{btn.label}</Text>
          </Pressable>
        ))}
        <Text className="text-xs text-neutral-400">**bold** · [[Page]] · [text](url)</Text>
      </View>
      <TextInput
        value={localText}
        onChangeText={onTextChange}
        onFocus={() => onFocus(block.id)}
        onBlur={() => { if (!slashQuery) commitText(localText, false); }}
        onSubmitEditing={() => commitText(localText, true)}
        onKeyPress={(e: any) => {
          const ne = e?.nativeEvent;
          if (!ne) return;
          if ((ne.ctrlKey || ne.metaKey) && typeof ne.key === 'string') {
            const k = ne.key.toLowerCase();
            if (k === 'b') { e.preventDefault?.(); wrapSelection('**', '**'); return; }
            if (k === 'i') { e.preventDefault?.(); wrapSelection('*', '*'); return; }
            if (k === 'u') { e.preventDefault?.(); wrapSelection('~~', '~~'); return; }
            if (k === 'e') { e.preventDefault?.(); wrapSelection('`', '`'); return; }
            if (k === 'k') { e.preventDefault?.(); wrapSelection('', '', true); return; }
          }
          if (ne.key === 'Enter' && !ne.shiftKey) { e.preventDefault?.(); commitText(localText, true); }
        }}
        editable={editable}
        multiline
        autoFocus={focused}
        placeholder={placeholder}
        placeholderTextColor="#a5a49f"
        submitBehavior="submit"
        style={[
          { flex: 1, color: dark ? '#e3e2e0' : '#37352f', paddingVertical: 2, textAlignVertical: 'top' },
          fontStyle,
          block.checked ? { textDecorationLine: 'line-through', color: '#a5a49f' } : null,
          block.type === 'quote' ? { fontStyle: 'italic' } : null,
        ]}
      />
      </View>
    );
  }

  let body: React.ReactNode = null;

  if (block.type === 'divider') {
    body = <View className="flex-1 py-3"><View style={{ height: 1, backgroundColor: dark ? '#333' : '#e9e9e7' }} /></View>;
  } else if (block.type === 'code') {
    body = (
      <View className="flex-1 rounded-md px-3 py-2" style={{ backgroundColor: dark ? '#252525' : '#f7f6f3' }}>
        <View className="flex-row items-center justify-between">
          <Text className="text-xs text-neutral-400">{block.lang || 'code'}</Text>
          {editable ? <TextInput value={block.lang || ''} onChangeText={(v) => mutate(block.id, (b) => { b.lang = v; })} placeholder="lang" placeholderTextColor="#a5a49f" className="text-xs text-neutral-400" style={{ width: 90, textAlign: 'right' }} /> : null}
        </View>
        {editable ? (
          <TextInput value={localText} onChangeText={setLocalText} onBlur={() => mutate(block.id, (b) => { b.text = localText; })} multiline placeholder="Code" placeholderTextColor="#a5a49f"
            style={{ color: dark ? '#e3e2e0' : '#37352f', fontFamily: 'monospace', fontSize: 14, minHeight: 44 }} />
        ) : (
          <View>
            {block.lang === 'mermaid' ? <MermaidPreview text={block.text || ''} dark={dark} /> : null}
            <Text style={{ color: dark ? '#e3e2e0' : '#37352f', fontFamily: 'monospace', fontSize: 14 }}>{block.text || ''}</Text>
          </View>
        )}
        {block.caption ? <Text className="mt-1 text-xs text-neutral-500">{htmlToText(block.caption)}</Text> : null}
      </View>
    );
  } else if (block.type === 'equation') {
    body = (
      <View className="flex-1 rounded-md border px-3 py-3" style={{ borderColor: dark ? '#333' : '#e9e9e7', backgroundColor: dark ? '#202020' : '#fbfbfa' }}>
        {editable ? (
          <TextInput value={localText} onChangeText={setLocalText} onBlur={() => mutate(block.id, (b) => { b.tex = localText; })} placeholder="TeX, e.g. E = mc^2" placeholderTextColor="#a5a49f"
            style={{ color: dark ? '#e3e2e0' : '#37352f', fontFamily: 'monospace', fontSize: 16, textAlign: 'center' }} />
        ) : <Text style={{ color: dark ? '#e3e2e0' : '#37352f', fontFamily: 'monospace', fontSize: 17, textAlign: 'center' }}>{block.tex || ''}</Text>}
      </View>
    );
  } else if (block.type === 'table') {
    body = (
      <View className="flex-1">
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View>
            {(block.rows || []).map((row, ri) => (
              <View key={ri} className="flex-row">
                {row.map((cell, ci) => {
                  const head = (block.hrow && ri === 0) || (block.hcol && ci === 0);
                  const bg = block.bg?.[ri]?.[ci] && BLOCK_BG[block.bg[ri][ci]] ? BLOCK_BG[block.bg[ri][ci]] : (head ? (dark ? '#2c2c2c' : '#f7f7f5') : 'transparent');
                  return (
                    <View key={ci} style={{ width: 150, borderWidth: 0.5, borderColor: dark ? '#333' : '#e9e9e7', backgroundColor: bg, paddingHorizontal: 8, paddingVertical: 6 }}>
                      {editable ? (
                        <TextInput defaultValue={htmlToText(cell)} placeholder="Cell" placeholderTextColor="#a5a49f"
                          onBlur={(e) => mutate(block.id, (b) => { const rows = (b.rows || []).map((r) => [...r]); rows[ri][ci] = escapeHtml(e.nativeEvent.text); b.rows = rows; })}
                          style={{ color: dark ? '#e3e2e0' : '#37352f', fontSize: 14, fontWeight: head ? '600' : '400' }} />
                      ) : <Text style={{ color: dark ? '#e3e2e0' : '#37352f', fontSize: 14, fontWeight: head ? '600' : '400' }}>{htmlToText(cell)}</Text>}
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      </View>
    );
  } else if (block.type === 'bookmark') {
    body = (
      <Pressable className="flex-1 flex-row items-center gap-3 rounded-lg border px-3 py-3" style={{ borderColor: dark ? '#333' : '#e9e9e7', backgroundColor: dark ? '#202020' : '#fbfbfa' }}
        onPress={() => { if (block.url && !editable && /^https?:\/\//i.test(block.url)) Linking.openURL(block.url).catch(() => {}); }}>
        <Bookmark size={20} color="#2383e2" />
        <View className="flex-1">
          <Text style={{ color: dark ? '#e3e2e0' : '#37352f', fontWeight: '600' }} numberOfLines={1}>{block.title || block.url || 'Bookmark'}</Text>
          {block.desc ? <Text className="text-xs text-neutral-500" numberOfLines={2}>{block.desc}</Text> : null}
          <Text className="text-xs text-neutral-400" numberOfLines={1}>{block.url}</Text>
        </View>
        {!editable && block.url ? <ExternalLink size={16} color="#a5a49f" /> : null}
      </Pressable>
    );
  } else if (['image', 'video', 'audio', 'file', 'pdf', 'embed'].includes(block.type)) {
    const uri = block.src ? store.assetUrl(block.src) : undefined;
    const isRemote = uri && /^https?:/.test(uri);
    body = (
      <View className="flex-1">
        <Pressable className="items-center rounded-lg border px-3 py-4" style={{ borderColor: dark ? '#333' : '#e9e9e7', backgroundColor: dark ? '#202020' : '#f7f7f5' }}
          onPress={() => { const u = block.url || block.src; if (u && !editable && /^https?:/.test(u)) Linking.openURL(u).catch(() => {}); }}>
          {block.type === 'image' && isRemote ? (
            <RNImage source={{ uri: uri! }} style={{ width: '100%', height: 180, borderRadius: 8 }} resizeMode="cover" />
          ) : block.type === 'video' && uri && Platform.OS === 'web' ? (
            React.createElement('video', { src: uri, controls: true, key: uri, style: { width: '100%', maxHeight: 260, borderRadius: 8, backgroundColor: '#000' } } as any)
          ) : block.type === 'audio' && uri && Platform.OS === 'web' ? (
            React.createElement('audio', { src: uri, controls: true, key: uri, style: { width: '100%' } } as any)
          ) : (block.type === 'pdf' || block.type === 'embed') && (block.url || uri) && Platform.OS === 'web' ? (
            React.createElement('iframe', { src: block.url || uri, title: block.name || 'embed', key: block.url || uri, style: { width: '100%', height: 240, borderRadius: 8, border: '1px solid #e9e9e7', backgroundColor: '#fff' } } as any)
          ) : iconForType(block.type)}
          <Text className="mt-2 text-sm" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{block.name || block.caption || block.url || block.src || block.type}</Text>
          {block.caption && block.name ? <Text className="text-xs text-neutral-500">{htmlToText(block.caption)}</Text> : null}
        </Pressable>
        {editable ? (
          <View>
            {block.type === 'image' ? (
              <Pressable className="mt-1 self-start rounded-md px-3 py-1.5" style={{ backgroundColor: '#2383e2' }} onPress={() => {
                if (typeof document === 'undefined') return;
                const inp = document.createElement('input');
                inp.type = 'file'; inp.accept = 'image/*';
                inp.onchange = async () => {
                  const f = inp.files?.[0];
                  if (!f) return;
                  const key = 'img-' + uid('');
                  const dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); }).catch(() => '');
                  if (!dataUrl) return;
                  const ok = await store.uploadAsset(key, dataUrl).catch(() => false);
                  if (!ok) store.setDocAsset(key, dataUrl);
                  mutate(block.id, (b) => { b.src = 'asset:' + key; b.name = f.name; });
                };
                inp.click();
              }}>
                <Text className="text-sm font-medium text-white">Upload image…</Text>
              </Pressable>
            ) : null}
            <TextInput defaultValue={block.src || block.url || ''} placeholder="Image URL or asset:key" placeholderTextColor="#a5a49f"
              onBlur={(e) => mutate(block.id, (b) => { if (b.type === 'embed') b.url = e.nativeEvent.text; else b.src = e.nativeEvent.text; })}
              className="mt-1 rounded-md border px-2 py-1.5 text-sm" style={{ borderColor: dark ? '#333' : '#e9e9e7', color: dark ? '#e3e2e0' : '#37352f' }} />
            <TextInput defaultValue={htmlToText(block.caption || '')} placeholder="Caption" placeholderTextColor="#a5a49f"
              onBlur={(e) => mutate(block.id, (b) => { b.caption = escapeHtml(e.nativeEvent.text); })}
              className="mt-1 rounded-md border px-2 py-1.5 text-sm" style={{ borderColor: dark ? '#333' : '#e9e9e7', color: dark ? '#e3e2e0' : '#37352f' }} />
          </View>
        ) : null}
      </View>
    );
  } else if (block.type === 'page') {
    const target = block.page ? pageById(doc, block.page) : undefined;
    body = (
      <Pressable className="flex-1 flex-row items-center gap-2 rounded-md px-2 py-2" style={{ backgroundColor: dark ? '#2c2c2c' : '#f1f1ef' }}
        onPress={() => { if (target) onOpenPage(target.id); else if (editable) setPagePick(true); }}>
        <PageIcon icon={target?.icon} size={19} emojiSize={17} />
        <Text className="flex-1 font-medium" style={{ color: dark ? '#e3e2e0' : '#37352f' }} numberOfLines={1}>{target?.title || 'Choose a page…'}</Text>
        <ChevronRight size={16} color="#a5a49f" />
      </Pressable>
    );
  } else if (block.type === 'database') {
    body = <View className="flex-1"><DatabaseView dbPageId={block.db || page.id} inlineViews={block.views} onOpenPage={onOpenPage} editable={editable} onPatchViews={(views) => mutate(block.id, (b) => { b.views = views; })} /></View>;
  } else if (block.type === 'button') {
    body = (
      <Pressable className="flex-row items-center gap-2 self-start rounded-md px-4 py-2" style={{ backgroundColor: '#2383e2' }} onPress={() => runButton(block)}>
        {block.icon ? <Text>{String(block.icon)}</Text> : null}
        <Text className="font-medium text-white">{block.label || 'Button'}</Text>
      </Pressable>
    );
  } else if (block.type === 'toc') {
    const heads = (page.blocks || []).filter((b) => ['h1', 'h2', 'h3'].includes(b.type) && htmlToText(b.html || ''));
    body = (
      <View className="flex-1 gap-1">
        {heads.map((h) => (
          <Text key={h.id} className="text-sm" style={{ color: dark ? '#e3e2e0' : '#37352f', marginLeft: h.type === 'h2' ? 14 : h.type === 'h3' ? 28 : 0 }}>{htmlToText(h.html || '')}</Text>
        ))}
        {!heads.length ? <Text className="text-sm text-neutral-400">No headings on this page</Text> : null}
      </View>
    );
  } else if (block.type === 'breadcrumb') {
    const chain = ancestorsOf(doc, page);
    body = (
      <View className="flex-1 flex-row flex-wrap items-center gap-1">
        {chain.map((p, i) => (
          <React.Fragment key={p.id}>
            <Pressable onPress={() => onOpenPage(p.id)}><Text className="text-sm text-neutral-500">{p.title || 'Untitled'}</Text></Pressable>
            {i < chain.length - 1 ? <Text className="text-neutral-400">›</Text> : null}
          </React.Fragment>
        ))}
        <Text className="text-sm font-medium" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{page.title || 'Untitled'}</Text>
      </View>
    );
  } else if (block.type === 'columns' || block.type === 'column' || block.type === 'synced') {
    body = <Text className="flex-1 text-xs text-neutral-400">{block.type === 'synced' ? 'Synced block' : 'Columns'} — children below (indented)</Text>;
  } else {
    body = (
      <View className="flex-1 flex-row items-start">
        {prefixNode}
        <View className="flex-1">
          {focused && editable ? renderTextEditor() : (
            <Pressable onPress={() => { if (editable) onFocus(block.id); }}>
              {renderRich()}
            </Pressable>
          )}
          {block.type === 'todo' && block.remind && !block.checked ? (
            <Pressable onPress={() => setRemindOpen(true)} className="mt-0.5 flex-row items-center gap-1 self-start rounded-full px-2 py-0.5" style={{ backgroundColor: dark ? '#1f3a54' : '#e7f3f8' }}>
              <Text className="text-xs" style={{ color: '#2383e2' }}>🔔 {dateLabel(block.remind.date)}</Text>
            </Pressable>
          ) : null}
          {commentCount ? (
            <Pressable onPress={() => onOpenComments?.(block.id)} className="mt-0.5 flex-row items-center gap-1 self-start rounded-full px-2 py-0.5" style={{ backgroundColor: dark ? '#2f2f2f' : '#f1f1ef' }}>
              <Text className="text-xs" style={{ color: '#2383e2' }}>💬 {commentCount}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
    if (block.type === 'callout') {
      const bg = block.color && BLOCK_BG[block.color] ? BLOCK_BG[block.color] : (dark ? '#262626' : '#f1f1ef');
      body = (
        <View className="flex-1 flex-row items-start gap-2 rounded-md px-3 py-2" style={{ backgroundColor: dark && !block.color ? '#262626' : bg }}>
          <PageIcon icon={block.icon && !String(block.icon).startsWith('icon:') && !String(block.icon).startsWith('asset:') ? String(block.icon) : '💡'} size={19} emojiSize={17} />
          <View className="flex-1">{(body as any).props.children[1]}</View>
        </View>
      );
    }
    if (block.type === 'quote') {
      body = <View className="flex-1" style={{ borderLeftWidth: 3, borderLeftColor: dark ? '#e3e2e0' : '#37352f', paddingLeft: 12 }}>{body}</View>;
    }
  }

  return (
    <Animated.View className="flex-row items-start" style={{ marginLeft: indent * 22, paddingRight: 4, transform: [{ translateY: dragY }], backgroundColor: focused && editable ? (dark ? 'rgba(82,156,202,0.10)' : 'rgba(35,131,226,0.06)') : 'transparent', borderRadius: 6 }}>
      {gutter}
      {body}
      <Sheet visible={menu} onClose={() => setMenu(false)} title="Block">
        <SectionTitle>Turn into</SectionTitle>
        <View className="flex-row flex-wrap gap-2 px-4 py-1">
          {BLOCK_KINDS.map((k) => (
            <Chip key={k.type} label={k.label} active={block.type === k.type} onPress={() => { setMenu(false); mutate(block.id, (b) => { const keep = blockPlainText(b); b.type = k.type; if (k.type === 'code') { b.text = keep; delete b.html; } else if (k.type === 'divider' || k.type === 'toc') delete b.html; else b.html = linkify(keep); if (k.type === 'todo') b.checked = false; if (k.type === 'toggle') b.open = true; }); }} />
          ))}
        </View>
        <SectionTitle>Color</SectionTitle>
        <View className="flex-row flex-wrap gap-2 px-4 py-1">
          {COLORS.map((c) => (
            <Pressable key={c} onPress={() => mutate(block.id, (b) => { if (c === 'default') delete b.color; else b.color = c; })}
              className="h-8 w-8 rounded-full border" style={{ backgroundColor: c === 'default' ? 'transparent' : BLOCK_BG[c], borderColor: dark ? '#444' : '#ddd' }} accessibilityLabel={c} />
          ))}
        </View>
        <SectionTitle>Arrange</SectionTitle>
        <RowItem title="Move up" onPress={() => moveBlock(block.id, -1)} />
        <RowItem title="Move down" onPress={() => moveBlock(block.id, 1)} />
        <RowItem title="Indent right" onPress={() => mutate(block.id, (b) => { b.indent = Math.min(4, (b.indent || 0) + 1); })} />
        <RowItem title="Indent left" onPress={() => mutate(block.id, (b) => { b.indent = Math.max(0, (b.indent || 0) - 1); })} />
        <RowItem title="Duplicate" onPress={() => { setMenu(false); duplicateBlock(block.id); }} />
        {block.type === 'todo' ? <RowItem title={block.remind ? 'Edit reminder' : 'Add reminder'} sub={block.remind ? dateLabel(block.remind.date) : undefined} onPress={() => { setMenu(false); setRemindOpen(true); }} /> : null}
        {isTextBlock ? <RowItem title="Insert date chip · today" sub="Inline <time> chip with reminder" onPress={() => { setMenu(false); const d = new Date().toISOString().slice(0, 10); mutate(block.id, (b) => { b.html = (b.html || '') + ` <time data-date="${d}" data-remind="0">${d}</time>`; }); }} /> : null}
        {isTextBlock ? <RowItem title="Insert date chip · tomorrow" onPress={() => { setMenu(false); const d = new Date(Date.now() + 86400000).toISOString().slice(0, 10); mutate(block.id, (b) => { b.html = (b.html || '') + ` <time data-date="${d}" data-remind="0">${d}</time>`; }); }} /> : null}
        {block.type === 'page' ? <RowItem title="Choose linked page" onPress={() => { setMenu(false); setPagePick(true); }} /> : null}
        {onAddComment ? <RowItem title="Comment" sub="Block-anchored thread" onPress={() => { setMenu(false); setCommentOpen(true); }} /> : null}
        <RowItem title="Delete block" danger onPress={() => { setMenu(false); deleteBlock(block.id); }} />
      </Sheet>
      <Sheet visible={slashQuery != null && slashKinds.length > 0} onClose={() => setSlashQuery(null)} title="Insert block">
        {slashKinds.map((k) => (
          <RowItem key={k.type} title={k.label} sub={k.hint} right={iconForType(k.type)} onPress={() => pickSlash(k.type)} />
        ))}
      </Sheet>
      <Sheet visible={commentOpen} onClose={() => setCommentOpen(false)} title="Comment on block">
        <View className="flex-row items-center gap-2 px-4 py-3">
          <TextInput value={commentDraft} onChangeText={setCommentDraft} placeholder="Add a comment…" placeholderTextColor="#a5a49f" multiline
            className="flex-1 rounded-lg border px-3 py-2 text-base" style={{ borderColor: dark ? '#333' : '#e9e9e7', color: dark ? '#e3e2e0' : '#37352f' }} />
          <Pressable onPress={() => {
            const t = commentDraft.trim();
            if (!t || !onAddComment) return;
            onAddComment(block.id, t);
            setCommentDraft('');
            setCommentOpen(false);
          }} className="rounded-lg px-4 py-2.5" style={{ backgroundColor: '#2383e2' }}><Text className="font-semibold text-white">Post</Text></Pressable>
        </View>
        <Text className="px-4 pb-3 text-xs text-neutral-400">Anchored to “{blockPlainText(block).slice(0, 60) || block.type}”. Manage in the page ⋯ → comments (💬 on the block).</Text>
      </Sheet>
      <Sheet visible={remindOpen} onClose={() => setRemindOpen(false)} title="Reminder">
        <RemindEditor value={block.remind || null} onChange={(v) => mutate(block.id, (b) => { if (v) b.remind = v; else delete b.remind; })} />
        <View className="px-4 py-2"><Text className="text-xs text-neutral-500">Checked to-dos never remind. Due reminders appear in the inbox (bell).</Text></View>
      </Sheet>
      <Sheet visible={pagePick} onClose={() => setPagePick(false)} title="Link to page">
        {(doc.pages || []).map((p) => (
          <RowItem key={p.id} title={`${p.icon && !String(p.icon).startsWith('icon:') && !String(p.icon).startsWith('asset:') ? String(p.icon) + '  ' : ''}${p.title || 'Untitled'}`} onPress={() => { setPagePick(false); mutate(block.id, (b) => { b.page = p.id; }); }} />
        ))}
      </Sheet>
    </Animated.View>
  );
}

function MermaidPreview({ text, dark }: { text: string; dark: boolean }) {
  const labels = new Map<string, string>();
  const labelRe = /([A-Za-z0-9_]+)\s*(?:\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\})/g;
  let m: RegExpExecArray | null;
  while ((m = labelRe.exec(text)) !== null) {
    const lab = (m[2] || m[3] || m[4] || '').trim();
    if (lab && !labels.has(m[1])) labels.set(m[1], lab);
  }
  const edges: [string, string][] = [];
  const edgeRe = /([A-Za-z0-9_]+)\s*(?:-->|---|==>)\s*([A-Za-z0-9_]+)/g;
  while ((m = edgeRe.exec(text)) !== null) edges.push([m[1], m[2]]);
  const name = (id: string) => labels.get(id) || id;
  const nodes = [...new Set(edges.flatMap((e) => e))];
  if (!edges.length && !nodes.length) return null;
  return (
    <View className="mb-2 rounded-md border px-3 py-2" style={{ borderColor: dark ? '#333' : '#e9e9e7', backgroundColor: dark ? '#1f1f1f' : '#ffffff' }}>
      <Text className="mb-1 text-xs font-semibold uppercase text-neutral-400">Diagram preview</Text>
      <View className="flex-row flex-wrap items-center gap-1">
        {nodes.map((id, i) => (
          <React.Fragment key={id}>
            <View className="rounded-md px-2 py-1" style={{ backgroundColor: dark ? '#2f3a54' : '#e7f3f8' }}>
              <Text className="text-xs font-medium" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{name(id)}</Text>
            </View>
            {i < nodes.length - 1 ? <Text className="text-neutral-400">→</Text> : null}
          </React.Fragment>
        ))}
      </View>
      {edges.map((e, i) => (
        <Text key={i} className="mt-0.5 text-xs text-neutral-500">{name(e[0])} → {name(e[1])}</Text>
      ))}
    </View>
  );
}
