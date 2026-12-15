import React, { useMemo, useState } from 'react';
import { Image as RNImage, Linking, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Bell, Lock, MessageSquare, MoreHorizontal, Plus, Star } from 'lucide-react-native';
import type { Block, Page } from '../types';
import { COVERS, EMOJI_PICKER, ancestorsOf, backlinksOf, blockPlainText, cleanRemind, dateLabel, formatPropValue, formatPropForRow, newBlock, remapPageRefs, pageById, uid } from '../lib';
import { useStore } from '../store';
import { BlockView } from './BlockView';
import { PageIcon } from './PageIcon';
import { Chip, PrimaryBtn, RemindEditor, RowItem, SectionTitle, Segmented, Sheet } from './ui';

type Props = {
  pageId: string;
  editable: boolean;
  smallTextGlobal?: boolean;
  onOpenPage: (id: string) => void;
  onShowHistory: (pageId: string) => void;
  onPageDeleted: () => void;
};

export function PageView({ pageId, editable, onOpenPage, onShowHistory, onPageDeleted }: Props) {
  const store = useStore();
  const { doc, dark } = store;
  const page = pageById(doc, pageId) as Page;
  const { width } = useWindowDimensions();
  const [focusId, setFocusId] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [iconSheet, setIconSheet] = useState(false);
  const [coverSheet, setCoverSheet] = useState(false);
  const [remindSheet, setRemindSheet] = useState(false);
  const [commentSheet, setCommentSheet] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [titleText, setTitleText] = useState<string | null>(null);
  const [backlinksOpen, setBacklinksOpen] = useState(false);

  const visible = useMemo(() => {
    if (!page) return { list: [] as Block[], numbers: new Map<string, number>() };
    const out: Block[] = [];
    let foldIndent: number | null = null;
    const numbers = new Map<string, number>();
    let counter = 0;
    let counterIndent = -1;
    for (const b of page.blocks || []) {
      const ind = b.indent || 0;
      if (foldIndent != null) {
        if (ind > foldIndent) continue;
        foldIndent = null;
      }
      out.push(b);
      if (b.type === 'toggle' && b.open === false) foldIndent = ind;
      if ((b.type === 'h1' || b.type === 'h2' || b.type === 'h3') && b.toggle && b.open === false) foldIndent = -1;
      if (b.type === 'number') {
        if (ind !== counterIndent) { counter = 0; counterIndent = ind; }
        numbers.set(b.id, counter);
        counter += 1;
      } else { counter = 0; counterIndent = -1; }
    }
    return { list: out, numbers };
  }, [page]);

  if (!pageById(doc, pageId)) {
    return (
      <View className="flex-1 items-center justify-center px-6">
        <Text className="text-base text-neutral-500">Page not found. It may be in Trash.</Text>
      </View>
    );
  }

  const parentDb = page.parent ? pageById(doc, page.parent) : undefined;
  const dbProps: any[] = parentDb?.db?.props || [];
  const isDbPage = !!page.db;
  const ancestors = ancestorsOf(doc, page);
  const remind = cleanRemind(page.remind);
  const title = titleText ?? page.title ?? '';
  const small = !!page.smallText;
  const serif = page.font === 'serif';
  const mono = page.font === 'mono';

  function mutate(id: string, fn: (b: Block) => void) {
    store.updatePage(page.id, (p) => {
      const b = (p.blocks || []).find((x) => x.id === id);
      if (b) fn(b);
    });
  }

  function insertAfter(id: string, type: string) {
    const nb = newBlock(type);
    store.updatePage(page.id, (p) => {
      const idx = (p.blocks || []).findIndex((x) => x.id === id);
      const src = idx >= 0 ? p.blocks![idx] : undefined;
      if (src && ['bullet', 'number', 'todo'].includes(src.type)) nb.indent = src.indent || 0;
      if (type === 'database') nb.db = page.id;
      if (type === 'page') nb.page = page.id;
      p.blocks = p.blocks || [];
      p.blocks.splice(idx >= 0 ? idx + 1 : p.blocks.length, 0, nb);
    });
    setFocusId(nb.id);
  }

  function deleteBlock(id: string) {
    store.updatePage(page.id, (p) => { p.blocks = (p.blocks || []).filter((x) => x.id !== id); });
    setFocusId(null);
  }

  function moveBlock(id: string, dir: -1 | 1) {
    store.updatePage(page.id, (p) => {
      const arr = p.blocks || [];
      const i = arr.findIndex((x) => x.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= arr.length) return;
      const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    });
  }

  function duplicateBlock(id: string) {
    const src = (page.blocks || []).find((x) => x.id === id);
    if (!src) return;
    const copy: Block = { ...JSON.parse(JSON.stringify(src)), id: uid('b') };
    store.updatePage(page.id, (p) => {
      const idx = (p.blocks || []).findIndex((x) => x.id === id);
      p.blocks = p.blocks || [];
      p.blocks.splice(idx + 1, 0, copy);
    });
  }

  function runButton(b: Block) {
    for (const a of b.actions || []) {
      if (!a || typeof a !== 'object') continue;
      if (a.type === 'insert' && Array.isArray(a.blocks)) {
        const copies = a.blocks.map((x: any) => ({ ...JSON.parse(JSON.stringify(x)), id: uid('b') }));
        store.updatePage(page.id, (p) => {
          const idx = (p.blocks || []).findIndex((x) => x.id === b.id);
          p.blocks = p.blocks || [];
          p.blocks.splice(idx + 1, 0, ...copies);
        });
      } else if (a.type === 'open' && a.page) onOpenPage(a.page);
      else if (a.type === 'url' && a.url && /^https?:\/\//i.test(a.url)) Linking.openURL(a.url).catch(() => {});
      else if (a.type === 'newpage') {
        const now = new Date().toISOString();
        const np: Page = { id: uid('p'), title: a.title || 'Untitled', icon: '📄', parent: a.parent || page.id, created: now, updated: now, blocks: [{ id: uid('b'), type: 'p', html: '' }] };
        store.commit((d) => { d.pages = [...(d.pages || []), np]; });
        if (a.open !== false) onOpenPage(np.id);
      } else if (a.type === 'addrow' && a.db) {
        const now = new Date().toISOString();
        const np: Page = { id: uid('p'), title: a.title || 'New row', icon: '□', parent: a.db, created: now, updated: now, props: {}, blocks: [{ id: uid('b'), type: 'p', html: '' }] };
        store.commit((d) => { d.pages = [...(d.pages || []), np]; });
        if (a.open) onOpenPage(np.id);
      }
    }
  }

  function patchPage(fn: (p: Page) => void) { store.updatePage(page.id, fn); }

  function duplicatePage() {
    const now = new Date().toISOString();
    const copy: Page = { ...JSON.parse(JSON.stringify(page)), id: uid('p'), title: (page.title || 'Untitled') + ' copy', created: now, updated: now };
    copy.blocks = (copy.blocks || []).map((x) => ({ ...x, id: uid('b') }));
    store.commit((d) => { d.pages = [...(d.pages || []), copy]; });
    onOpenPage(copy.id);
  }

  function saveAsTemplate() {
    const sources: Page[] = [];
    const seen = new Set<string>();
    const collect = (id: string) => {
      if (seen.has(id)) return;
      const p0 = pageById(doc, id);
      if (!p0) return;
      seen.add(id);
      sources.push(p0);
      for (const c of (doc.pages || []).filter((x) => x.parent === id)) collect(c.id);
    };
    collect(page.id);
    const idMap = new Map<string, string>();
    for (const sp of sources) idMap.set(sp.id, uid('p'));
    const bundle: Page[] = sources.map((sp) => ({
      ...JSON.parse(JSON.stringify(sp)),
      id: idMap.get(sp.id),
      parent: sp.parent && idMap.has(sp.parent) ? idMap.get(sp.parent) : null,
      blocks: (sp.blocks || []).map((b: Block) => ({ ...b, id: uid('b') })),
    }));
    const rootId = idMap.get(page.id) || page.id;
    const remapped = remapPageRefs(bundle, idMap);
    store.commit((d) => {
      d.templates = [{ id: uid('tpl'), name: page.title || 'Untitled', icon: page.icon, created: new Date().toISOString(), root: rootId, pages: remapped }, ...(d.templates || [])];
    });
    setMenu(false);
  }

  function deleteToTrash() {
    const bundlePages: Page[] = [];
    const collect = (id: string) => {
      const p = pageById(doc, id);
      if (!p) return;
      bundlePages.push({ ...JSON.parse(JSON.stringify(p)), parent: bundlePages.length === 0 ? p.parent : id });
      for (const c of (doc.pages || []).filter((x) => x.parent === id)) collect(c.id);
    };
    collect(page.id);
    const entry = { id: uid('trash'), at: new Date().toISOString(), root: page.id, from: page.parent, pos: (doc.pages || []).length };
    store.commit((d) => {
      const ids = new Set(bundlePages.map((p) => p.id));
      d.pages = (d.pages || []).filter((p) => !ids.has(p.id));
      d.trash = [{ ...entry, pages: bundlePages }, ...(d.trash || [])];
    });
    onPageDeleted();
  }

  function addSubpage(kind: 'page' | 'todo' | 'db') {
    const now = new Date().toISOString();
    const id = uid('p');
    let np: Page;
    if (kind === 'todo') {
      np = { id, title: 'To-do list', icon: '✅', parent: page.id, created: now, updated: now, blocks: [
        { id: uid('b'), type: 'todo', html: 'First to-do', checked: false },
        { id: uid('b'), type: 'todo', html: '', checked: false },
      ] };
    } else if (kind === 'db') {
      np = { id, title: 'Database', icon: '📋', parent: page.id, created: now, updated: now, db: {
        props: [
          { id: 'title', name: 'Name', type: 'title' },
          { id: 'status', name: 'Status', type: 'status', options: [
            { id: 'todo', name: 'Not started', color: 'gray', group: 'todo' },
            { id: 'doing', name: 'In progress', color: 'blue', group: 'doing' },
            { id: 'done', name: 'Done', color: 'green', group: 'done' },
          ] },
          { id: 'due', name: 'Due', type: 'date' },
        ],
        views: [
          { id: uid('v'), name: 'Table', type: 'table' },
          { id: uid('v'), name: 'Board', type: 'board', group: 'status' },
          { id: uid('v'), name: 'List', type: 'list' },
          { id: uid('v'), name: 'Gallery', type: 'gallery' },
          { id: uid('v'), name: 'Calendar', type: 'calendar' },
          { id: uid('v'), name: 'Form', type: 'form' },
          { id: uid('v'), name: 'Timeline', type: 'timeline', date: 'due' },
          { id: uid('v'), name: 'Chart', type: 'chart', group: 'status' },
          { id: uid('v'), name: 'Feed', type: 'feed' },
        ],
      }, blocks: [] };
    } else {
      np = { id, title: '', icon: '📄', parent: page.id, created: now, updated: now, blocks: [{ id: uid('b'), type: 'p', html: '' }] };
    }
    store.commit((d) => { d.pages = [...(d.pages || []), np]; });
    onOpenPage(id);
  }

  const coverPreset = page.cover && String(page.cover).startsWith('preset:') ? COVERS.find((c) => c.name === String(page.cover).slice(7)) : undefined;
  const coverUri = page.cover && !String(page.cover).startsWith('preset:') ? store.assetUrl(String(page.cover)) : undefined;
  const tplEditId = (page as any).tplEdit as string | undefined;
  function templateSubtree(): Page[] {
    const out: Page[] = [];
    const walk = (id: string) => {
      const pg = pageById(doc, id);
      if (!pg) return;
      out.push(JSON.parse(JSON.stringify(pg)));
      for (const c of (doc.pages || []).filter((x) => x.parent === id)) walk(c.id);
    };
    walk(page.id);
    return out;
  }
  function saveTemplateEdit() {
    if (!tplEditId) return;
    const subtree = templateSubtree();
    const ids = new Set(subtree.map((x) => x.id));
    const clean = subtree.map((x) => { const c = { ...x }; delete (c as any).tplEdit; if (x.id === page.id) c.parent = null; return c; });
    store.commit((d) => {
      d.templates = (d.templates || []).map((t: any) => (t.id === tplEditId ? { ...t, name: page.title || t.name, icon: page.icon, root: page.id, pages: clean } : t));
      d.pages = (d.pages || []).filter((x) => !ids.has(x.id));
    });
    onPageDeleted();
  }
  function discardTemplateEdit() {
    if (!tplEditId) return;
    const ids = new Set(templateSubtree().map((x) => x.id));
    store.commit((d) => { d.pages = (d.pages || []).filter((x) => !ids.has(x.id)); });
    onPageDeleted();
  }
  const comments = page.comments || [];
  const openComments = comments.filter((c: any) => !c.resolved).length;
  const maxW = page.fullWidth ? undefined : 760;

  function syncedChildren(b: Block): Block[] | null {
    if (b.type !== 'synced' || !b.sync || b.orig) return null;
    for (const pg of doc.pages || []) {
      const arr = pg.blocks || [];
      const i = arr.findIndex((x) => x.type === 'synced' && x.sync === b.sync && x.orig);
      if (i < 0) continue;
      const baseIndent = arr[i].indent || 0;
      const kids: Block[] = [];
      for (let j = i + 1; j < arr.length; j++) {
        const kb = arr[j];
        if ((kb.indent || 0) <= baseIndent) break;
        kids.push({ ...kb, indent: Math.max(0, (kb.indent || 0) - baseIndent - 1) });
      }
      return kids;
    }
    return [];
  }

  const commentCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const th of page.comments || []) {
      if (th.block) m.set(th.block, (m.get(th.block) || 0) + (th.items?.length || 0));
    }
    return m;
  }, [page.comments]);

  function blockNode(b: Block, keySuffix = '', forceReadonly = false) {
    return (
      <BlockView
        key={b.id + keySuffix}
        block={b}
        page={page}
        editable={editable && !page.locked && !forceReadonly}
        small={small}
        numberIndex={b.type === 'number' ? visible.numbers.get(b.id) : undefined}
        focused={!forceReadonly && focusId === b.id}
        onFocus={setFocusId}
        onOpenPage={onOpenPage}
        mutate={mutate}
        insertAfter={insertAfter}
        deleteBlock={deleteBlock}
        moveBlock={moveBlock}
        duplicateBlock={duplicateBlock}
        runButton={runButton}
        commentCount={commentCounts.get(b.id) || 0}
        onAddComment={(bid, text) => patchPage((pg) => { pg.comments = [...(pg.comments || []), { id: uid('th'), block: bid, items: [{ id: uid('cm'), text, created: new Date().toISOString() }] }]; })}
        onOpenComments={() => setCommentSheet(true)}
      />
    );
  }

  function renderBlockItems(): React.ReactNode[] {
    const items: React.ReactNode[] = [];
    const list = visible.list;
    let i = 0;
    while (i < list.length) {
      const b = list[i];
      if (b.type === 'columns') {
        const groups: { w?: number; blocks: Block[] }[] = [];
        let j = i + 1;
        let cur: Block[] | null = null;
        while (j < list.length) {
          const kb = list[j];
          if (kb.type === 'column' && (kb.indent || 0) >= 1) { cur = []; groups.push({ w: kb.w, blocks: cur }); j++; continue; }
          if (kb.type === 'columns') break;
          if (cur && (kb.indent || 0) >= 1) { cur.push({ ...kb, indent: Math.max(0, (kb.indent || 0) - 2) }); j++; continue; }
          break;
        }
        if (groups.length) {
          items.push(
            <View key={b.id} className="flex-row gap-3" style={{ marginTop: 4, marginBottom: 4 }}>
              {groups.map((g, gi) => (
                <View key={gi} style={{ flex: g.w || 1 }}>{g.blocks.map((cb) => blockNode(cb, '-col' + gi))}</View>
              ))}
            </View>
          );
          i = j;
          continue;
        }
      }
      if (b.type === 'synced' && !b.orig && b.sync) {
        const kids = syncedChildren(b);
        items.push(
          <View key={b.id}>
            {blockNode(b)}
            {(kids || []).map((kb) => blockNode(kb, '-sync', true))}
            {kids && !kids.length ? <Text className="px-1 pb-1 text-xs text-neutral-400">Synced original not found in this notebook.</Text> : null}
          </View>
        );
        i++;
        continue;
      }
      items.push(blockNode(b));
      i++;
    }
    return items;
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ alignItems: 'center', paddingBottom: 80 }} style={{ flex: 1, backgroundColor: dark ? '#191919' : '#ffffff' }}>
      <View style={{ width: '100%', maxWidth: maxW as any }}>
        {page.cover ? (
          <View style={{ height: 170, backgroundColor: coverPreset?.from || (dark ? '#262626' : '#e7f3f8'), overflow: 'hidden' }}>
            {coverUri ? <RNImage source={{ uri: coverUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
            {coverPreset ? <Text style={{ position: 'absolute', right: 18, bottom: 10, fontSize: 34, opacity: 0.5 }}>{page.icon && !String(page.icon).startsWith('icon:') && !String(page.icon).startsWith('asset:') ? String(page.icon) : '✨'}</Text> : null}
          </View>
        ) : null}

        <View style={{ paddingHorizontal: width >= 760 ? 36 : 20 }}>
          <View className="flex-row items-start justify-between" style={{ marginTop: page.cover ? -28 : 14 }}>
            <Pressable onPress={() => editable && setIconSheet(true)} className="items-center justify-center rounded-lg" style={{ width: 64, height: 64, backgroundColor: page.cover ? (dark ? '#191919' : '#ffffff') : 'transparent' }}>
              <PageIcon icon={page.icon} size={44} emojiSize={44} />
            </Pressable>
            <View className="flex-row items-center gap-1 pt-2" style={page.cover ? { backgroundColor: dark ? '#191919' : '#ffffff', borderRadius: 999, paddingHorizontal: 4, marginTop: 6 } : undefined}>
              <Pressable accessibilityLabel="Favorite" onPress={() => patchPage((p) => { p.fav = p.fav ? undefined : Date.now(); })} className="p-2">
                <Star size={19} color={page.fav ? '#eab308' : '#a5a49f'} fill={page.fav ? '#eab308' : 'none'} />
              </Pressable>
              <Pressable accessibilityLabel="Reminders" onPress={() => setRemindSheet(true)} className="p-2">
                <Bell size={19} color={remind ? '#2383e2' : '#a5a49f'} />
              </Pressable>
              <Pressable accessibilityLabel="Comments" onPress={() => setCommentSheet(true)} className="flex-row items-center gap-1 p-2">
                <MessageSquare size={19} color={dark ? '#8a8a86' : '#787774'} />
                {comments.length ? <Text className="text-xs text-neutral-500">{openComments}/{comments.length}</Text> : null}
              </Pressable>
              <Pressable accessibilityLabel="Page menu" onPress={() => setMenu(true)} className="p-2">
                <MoreHorizontal size={20} color={dark ? '#8a8a86' : '#787774'} />
              </Pressable>
            </View>
          </View>

          {titleText != null || editable ? (
            <TextInput
              value={title}
              onChangeText={setTitleText}
              onBlur={() => { if (titleText != null && titleText !== (page.title || '')) patchPage((p) => { p.title = titleText; }); setTitleText(null); }}
              onSubmitEditing={() => { if (titleText != null) patchPage((p) => { p.title = titleText; }); setTitleText(null); }}
              editable={editable && !page.locked}
              placeholder="Untitled"
              placeholderTextColor="#a5a49f"
              multiline
              submitBehavior="submit"
              style={{ fontSize: 38, fontWeight: '700', color: dark ? '#e3e2e0' : '#37352f', paddingVertical: 6, fontFamily: serif ? 'Georgia, serif' : mono ? 'monospace' : undefined, lineHeight: 44 }}
            />
          ) : (
            <Text style={{ fontSize: 38, fontWeight: '700', color: dark ? '#e3e2e0' : '#37352f', paddingVertical: 6, lineHeight: 44 }}>{page.title || 'Untitled'}</Text>
          )}

          <View className="flex-row flex-wrap items-center gap-2 pb-2">
            {ancestors.map((a) => (
              <Pressable key={a.id} onPress={() => onOpenPage(a.id)}><Text className="text-xs text-neutral-400">{a.title || 'Untitled'} › </Text></Pressable>
            ))}
            <Text className="text-xs text-neutral-400">Last edited {dateLabel((page.updated || '').slice(0, 16))}</Text>
            {page.locked ? <View className="flex-row items-center gap-1"><Lock size={12} color="#a5a49f" /><Text className="text-xs text-neutral-400">Locked</Text></View> : null}
            {remind ? (
              <Pressable onPress={() => setRemindSheet(true)} className="flex-row items-center gap-1 rounded-full px-2 py-0.5" style={{ backgroundColor: dark ? '#1f3a54' : '#e7f3f8' }}>
                <Bell size={12} color="#2383e2" /><Text className="text-xs" style={{ color: '#2383e2' }}>{dateLabel(remind.date)}</Text>
              </Pressable>
            ) : null}
            {editable && !page.locked && !page.icon ? (
              <Pressable onPress={() => setIconSheet(true)}><Text className="text-xs text-neutral-400">Add icon</Text></Pressable>
            ) : null}
          </View>

          {tplEditId ? (
            <View className="mb-3 flex-row flex-wrap items-center gap-2 rounded-lg px-3 py-2" style={{ backgroundColor: dark ? '#2c2c2c' : '#fbf3db' }}>
              <Text className="flex-1 text-sm" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>Editing template — changes are not live notes until saved.</Text>
              <Pressable onPress={saveTemplateEdit} className="rounded-md px-3 py-1.5" style={{ backgroundColor: '#2383e2' }}><Text className="text-sm font-semibold text-white">Save template</Text></Pressable>
              <Pressable onPress={discardTemplateEdit} className="rounded-md px-3 py-1.5" style={{ backgroundColor: dark ? '#404040' : '#efefed' }}><Text className="text-sm" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>Discard</Text></Pressable>
            </View>
          ) : null}

          {parentDb?.db && dbProps.length ? (
            <View className="mb-3 rounded-lg border px-3 py-2" style={{ borderColor: dark ? '#333' : '#e9e9e7', backgroundColor: dark ? '#202020' : '#fbfbfa' }}>
              <Text className="mb-1 text-xs font-semibold uppercase text-neutral-400">Properties · {parentDb.title}</Text>
              {dbProps.filter((pr) => pr.id !== 'title').map((pr) => {
                const val = page.props?.[pr.id];
                if (pr.type === 'select' || pr.type === 'status') {
                  const opt = (pr.options || []).find((o: any) => o.id === val);
                  return (
                    <View key={pr.id} className="flex-row items-center justify-between py-1">
                      <Text className="text-sm text-neutral-500">{pr.name}</Text>
                      <Pressable disabled={!editable} onPress={() => {
                        const opts = pr.options || [];
                        const i = opts.findIndex((o: any) => o.id === val);
                        const next = opts[(i + 1) % opts.length];
                        if (next) patchPage((p) => { p.props = { ...(p.props || {}), [pr.id]: next.id }; });
                      }}><Chip label={opt ? opt.name : '—'} active={!!opt} onPress={() => {}} /></Pressable>
                    </View>
                  );
                }
                return (
                  <View key={pr.id} className="flex-row items-center justify-between py-1">
                    <Text className="text-sm text-neutral-500">{pr.name}</Text>
                    <TextInput
                      defaultValue={formatPropForRow(doc, page, pr)}
                      editable={editable}
                      placeholder="—"
                      placeholderTextColor="#a5a49f"
                      onBlur={(e) => patchPage((p) => {
                        const v = e.nativeEvent.text.trim();
                        p.props = { ...(p.props || {}) };
                        if (!v) delete p.props[pr.id];
                        else if (pr.type === 'number') { const n = Number(v); if (!isNaN(n)) p.props[pr.id] = n; }
                        else p.props[pr.id] = v;
                      })}
                      className="text-right text-sm" style={{ color: dark ? '#e3e2e0' : '#37352f', minWidth: 130 }}
                    />
                  </View>
                );
              })}
            </View>
          ) : null}

          {isDbPage && !(page.blocks || []).length ? (
            <Text className="py-2 text-sm text-neutral-400">This database page holds rows below. Open it from the sidebar to manage rows, or add a database block in a parent note.</Text>
          ) : null}

          <View>
            {renderBlockItems()}
          </View>

          {!visible.list.length ? (
            <Pressable onPress={() => { const nb = newBlock('p'); store.updatePage(page.id, (p) => { p.blocks = [nb]; }); setFocusId(nb.id); }} className="py-3">
              <Text className="text-base text-neutral-400">Empty page — tap to start writing</Text>
            </Pressable>
          ) : null}

          {editable && !page.locked ? (
            <Pressable className="mt-3 flex-row items-center gap-2 py-2" onPress={() => {
              const last = (page.blocks || [])[page.blocks!.length - 1];
              if (last) insertAfter(last.id, 'p');
              else { const nb = newBlock('p'); store.updatePage(page.id, (p) => { p.blocks = [nb]; }); setFocusId(nb.id); }
            }}>
              <Plus size={17} color="#2383e2" />
              <Text className="text-base" style={{ color: '#2383e2' }}>Add block</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <Sheet visible={menu} onClose={() => setMenu(false)} title="Page">
        <RowItem title={page.fav ? 'Remove from Favorites' : 'Add to Favorites'} onPress={() => patchPage((p) => { p.fav = p.fav ? undefined : Date.now(); })} />
        <RowItem title="Reminder…" sub={remind ? dateLabel(remind.date) : 'Set a page reminder'} onPress={() => { setMenu(false); setRemindSheet(true); }} />
        <RowItem title={page.locked ? 'Unlock page' : 'Lock page'} onPress={() => patchPage((p) => { p.locked = !p.locked; })} />
        <RowItem title={page.cover ? 'Change cover…' : 'Add cover…'} onPress={() => { setMenu(false); setCoverSheet(true); }} />
        <RowItem title="Add comment" onPress={() => { setMenu(false); setCommentSheet(true); }} />
        <RowItem title="Page look" sub={`${page.font || 'Sans'} · ${page.smallText ? 'Small text' : 'Normal'} · ${page.fullWidth ? 'Full width' : 'Centered'}`} onPress={() => {}} right={<SegmentedLayout page={page} patch={patchPage} />} />
        <SectionTitle>Subpages</SectionTitle>
        <RowItem title="New sub-note" onPress={() => { setMenu(false); addSubpage('page'); }} />
        <RowItem title="New to-do page" onPress={() => { setMenu(false); addSubpage('todo'); }} />
        <RowItem title="New database" onPress={() => { setMenu(false); addSubpage('db'); }} />
        <SectionTitle>Manage</SectionTitle>
        <RowItem title={`Backlinks (${backlinksOf(doc, page.id).length})`} sub="Notes linking to this page" onPress={() => { setMenu(false); setBacklinksOpen(true); }} />
        <RowItem title="Version history" onPress={() => { setMenu(false); onShowHistory(page.id); }} />
        <RowItem title="Duplicate page" onPress={() => { setMenu(false); duplicatePage(); }} />
        <RowItem title="Save as template" sub="Usable from Sidebar › Templates" onPress={saveAsTemplate} />
        <RowItem title="Move to Trash" danger onPress={() => { setMenu(false); deleteToTrash(); }} />
      </Sheet>

      <Sheet visible={iconSheet} onClose={() => setIconSheet(false)} title="Page icon">
        <View className="flex-row flex-wrap gap-2 px-4 py-2">
          {EMOJI_PICKER.map((e) => (
            <Pressable key={e} onPress={() => { patchPage((p) => { p.icon = e; }); setIconSheet(false); }} className="items-center justify-center rounded-lg" style={{ width: 52, height: 52, backgroundColor: dark ? '#2c2c2c' : '#f1f1ef' }}>
              <Text style={{ fontSize: 26 }}>{e}</Text>
            </Pressable>
          ))}
        </View>
        <RowItem title="Remove icon" onPress={() => { patchPage((p) => { delete p.icon; }); setIconSheet(false); }} />
      </Sheet>

      <Sheet visible={coverSheet} onClose={() => setCoverSheet(false)} title="Cover">
        <View className="flex-row flex-wrap gap-3 px-4 py-2">
          {COVERS.map((c) => (
            <Pressable key={c.name} onPress={() => { patchPage((p) => { p.cover = 'preset:' + c.name; }); setCoverSheet(false); }} className="overflow-hidden rounded-lg" style={{ width: '47%', height: 72, backgroundColor: c.from }}>
              <Text className="p-3 text-sm font-semibold text-white">{c.name}</Text>
            </Pressable>
          ))}
        </View>
        <RowItem title="Remove cover" onPress={() => { patchPage((p) => { delete p.cover; }); setCoverSheet(false); }} />
      </Sheet>

      <Sheet visible={backlinksOpen} onClose={() => setBacklinksOpen(false)} title="Backlinks">
        {backlinksOf(doc, page.id).map((bl, i) => (
          <RowItem key={bl.page.id + ':' + (bl.blockId || i)} title={bl.page.title || 'Untitled'} sub={bl.text} onPress={() => { setBacklinksOpen(false); onOpenPage(bl.page.id); }} />
        ))}
        {!backlinksOf(doc, page.id).length ? <Text className="px-4 py-3 text-sm text-neutral-400">No other note links here yet.</Text> : null}
      </Sheet>

      <Sheet visible={remindSheet} onClose={() => setRemindSheet(false)} title="Page reminder">
        <RemindEditor value={remind} onChange={(v) => patchPage((p) => { if (v) p.remind = v; else delete p.remind; })} />
      </Sheet>

      <Sheet visible={commentSheet} onClose={() => setCommentSheet(false)} title="Comments">
        {(page.comments || []).map((th: any) => (
          <View key={th.id} className="border-b px-4 py-3" style={{ borderColor: dark ? '#333' : '#e9e9e7' }}>
            {th.block ? <Text className="mb-1 text-xs text-neutral-400">On: {(page.blocks || []).find((x) => x.id === th.block) ? blockPlainText((page.blocks || []).find((x) => x.id === th.block)!) .slice(0, 70) : th.block}</Text> : null}
            {(th.items || []).map((it: any) => (
              <View key={it.id} className="mb-1">
                <Text className="text-sm" style={{ color: th.resolved ? '#a5a49f' : dark ? '#e3e2e0' : '#37352f' }}>{it.text}</Text>
                <Text className="text-xs text-neutral-400">{dateLabel((it.created || '').slice(0, 16))}</Text>
              </View>
            ))}
            <Pressable onPress={() => patchPage((p) => { const t = (p.comments || []).find((x: any) => x.id === th.id); if (t) t.resolved = !t.resolved; })}>
              <Text className="text-xs font-medium" style={{ color: '#2383e2' }}>{th.resolved ? 'Reopen' : 'Resolve'}</Text>
            </Pressable>
          </View>
        ))}
        {!comments.length ? <Text className="px-4 py-3 text-sm text-neutral-400">No comments yet.</Text> : null}
        <View className="flex-row items-center gap-2 px-4 py-3">
          <TextInput value={commentText} onChangeText={setCommentText} placeholder="Add a comment…" placeholderTextColor="#a5a49f" multiline
            className="flex-1 rounded-lg border px-3 py-2 text-base" style={{ borderColor: dark ? '#333' : '#e9e9e7', color: dark ? '#e3e2e0' : '#37352f' }} />
          <Pressable onPress={() => {
            const t = commentText.trim();
            if (!t) return;
            patchPage((p) => { p.comments = [...(p.comments || []), { id: uid('th'), items: [{ id: uid('cm'), text: t, created: new Date().toISOString() }] }]; });
            setCommentText('');
          }} className="rounded-lg px-4 py-2.5" style={{ backgroundColor: '#2383e2' }}><Text className="font-semibold text-white">Post</Text></Pressable>
        </View>
      </Sheet>
    </ScrollView>
  );
}

function SegmentedLayout({ page, patch }: { page: Page; patch: (fn: (p: Page) => void) => void }) {
  return (
    <View className="gap-2 px-4" style={{ flex: 1 }}>
      <View className="flex-row items-center gap-2">
        <Text className="w-20 text-xs text-neutral-500">Font</Text>
        <View style={{ flex: 1 }}><Segmented options={[{ value: 'sans', label: 'Sans' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Mono' }]} value={(page.font || 'sans') as any} onChange={(v) => patch((p) => { if (v === 'sans') delete p.font; else p.font = v; })} /></View>
      </View>
      <View className="flex-row items-center gap-2">
        <Text className="w-20 text-xs text-neutral-500">Text size</Text>
        <View style={{ flex: 1 }}><Segmented options={[{ value: 'normal', label: 'Normal' }, { value: 'small', label: 'Small' }]} value={page.smallText ? 'small' : 'normal'} onChange={(v) => patch((p) => { p.smallText = v === 'small'; })} /></View>
      </View>
      <View className="flex-row items-center gap-2">
        <Text className="w-20 text-xs text-neutral-500">Width</Text>
        <View style={{ flex: 1 }}><Segmented options={[{ value: 'center', label: 'Centered' }, { value: 'full', label: 'Full' }]} value={page.fullWidth ? 'full' : 'center'} onChange={(v) => patch((p) => { p.fullWidth = v === 'full'; })} /></View>
      </View>
      <PrimaryBtn title="Done" onPress={() => {}} />
    </View>
  );
}
