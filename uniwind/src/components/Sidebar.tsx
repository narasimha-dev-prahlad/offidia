import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Bell, ChevronDown, ChevronRight, Clock, FileText, Library, MessageSquare, PanelLeft, Pencil, Plus, Search, Settings, Sparkles, Star, Table, Trash2, LayoutTemplate, SquareCheckBig } from 'lucide-react-native';
import type { Doc, Page } from '../types';
import { childrenOf, cleanRemind, collectReminders, pageById, uid } from '../lib';
import { useStore } from '../store';
import { Field, PrimaryBtn, RowItem, Sheet } from './ui';
import { PageIcon } from './PageIcon';

export type SideSection = 'reminders' | 'search' | 'settings' | 'trash' | 'templates' | 'history' | 'library';

function iconText(p: Page): string {
  const i = p.icon;
  if (i && typeof i === 'string' && !i.startsWith('icon:') && !i.startsWith('asset:')) return i;
  return '📄';
}

export function Sidebar({ currentPageId, onOpenPage, onNavigate, onOpenAi, onCloseMobile, onToggleSidebar }: {
  currentPageId: string;
  onOpenPage: (id: string) => void;
  onNavigate: (s: SideSection) => void;
  onOpenAi: () => void;
  onCloseMobile?: () => void;
  onToggleSidebar?: () => void;
}) {
  const store = useStore();
  const { doc, dark, prefs } = store;
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [newMenu, setNewMenu] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [wsTitle, setWsTitle] = useState(doc.title || '');
  const [pageMenu, setPageMenu] = useState<Page | null>(null);

  const dueCount = useMemo(() => {
    const now = Date.now();
    return collectReminders(doc).filter((r) => r.at <= now && prefs.seenReminders[r.key] !== 'a').length;
  }, [doc, prefs.seenReminders]);

  const favorites = useMemo(() => (doc.pages || []).filter((p) => p.fav).sort((a, b) => (a.fav || 0) - (b.fav || 0)), [doc]);
  const roots = useMemo(() => childrenOf(doc, null), [doc]);

  function toggleExpand(id: string) {
    setExpanded((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  function open(id: string) {
    onOpenPage(id);
    onCloseMobile?.();
  }

  function createPage(kind: 'page' | 'todo' | 'db') {
    const now = new Date().toISOString();
    const id = uid('p');
    let np: Page;
    if (kind === 'todo') {
      np = { id, title: 'To-do list', icon: '✅', parent: null, created: now, updated: now, blocks: [
        { id: uid('b'), type: 'todo', html: '', checked: false },
      ] };
    } else if (kind === 'db') {
      np = { id, title: 'Database', icon: '📋', parent: null, created: now, updated: now, db: {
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
      np = { id, title: '', icon: '📄', parent: null, created: now, updated: now, blocks: [{ id: uid('b'), type: 'p', html: '' }] };
    }
    store.commit((d) => { d.pages = [...(d.pages || []), np]; });
    open(id);
  }

  function trashPage(target: Page) {
    const bundle: Page[] = [];
    const walk = (id: string) => {
      const p = pageById(doc, id);
      if (!p) return;
      bundle.push(JSON.parse(JSON.stringify(p)));
      for (const c of childrenOf(doc, id)) walk(c.id);
    };
    walk(target.id);
    const ids = new Set(bundle.map((p) => p.id));
    store.commit((d) => {
      d.pages = (d.pages || []).filter((p) => !ids.has(p.id));
      d.trash = [{ id: uid('trash'), at: new Date().toISOString(), root: target.id, from: target.parent, pos: (d.pages || []).length, pages: bundle }, ...(d.trash || [])];
    });
  }

  function renderTree(pages: Page[], depth: number): React.ReactNode {
    return pages.map((p) => {
      const kids = childrenOf(doc, p.id);
      const isOpen = expanded.has(p.id);
      const active = p.id === currentPageId;
      const hasRemind = !!cleanRemind(p.remind);
      return (
        <View key={p.id}>
          <View
            className="flex-row items-center rounded-md"
            style={{ marginLeft: depth * 14, backgroundColor: active ? (dark ? '#2f2f2f' : '#efefed') : 'transparent' }}
          >
            <Pressable onPress={() => kids.length && toggleExpand(p.id)} className="items-center justify-center" style={{ width: 22, height: 34 }}>
              {kids.length ? (isOpen ? <ChevronDown size={14} color="#a5a49f" /> : <ChevronRight size={14} color="#a5a49f" />) : null}
            </Pressable>
            <Pressable className="flex-1 flex-row items-center gap-2 py-1.5 pr-1" onPress={() => open(p.id)} onLongPress={() => setPageMenu(p)}>
              <PageIcon icon={p.icon} size={17} emojiSize={16} />
              <Text className="flex-1 text-sm" numberOfLines={1} style={{ color: dark ? '#e3e2e0' : '#37352f', fontWeight: active ? '600' : '400' }}>{p.title || 'Untitled'}</Text>
              {hasRemind ? <Bell size={12} color="#2383e2" /> : null}
            </Pressable>
            <Pressable accessibilityLabel="Page actions" onPress={() => setPageMenu(p)} className="px-1.5 py-1">
              <Text className="text-neutral-400">⋯</Text>
            </Pressable>
          </View>
          {isOpen && kids.length ? renderTree(kids, depth + 1) : null}
        </View>
      );
    });
  }

  const navRow = (label: string, icon: React.ReactNode, onPress: () => void, badge?: number) => (
    <Pressable onPress={onPress} className="flex-row items-center gap-2.5 rounded-md px-2 py-2" style={({ pressed }) => ({ backgroundColor: pressed ? (dark ? '#2f2f2f' : '#efefed') : 'transparent' })}>
      {icon}
      <Text className="flex-1 text-sm" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{label}</Text>
      {badge ? <View className="rounded-full px-1.5 py-0.5" style={{ backgroundColor: '#e03e3e' }}><Text className="text-[11px] font-bold text-white">{badge}</Text></View> : null}
    </Pressable>
  );

  return (
    <View className="flex-1" style={{ backgroundColor: dark ? '#202020' : '#f7f7f5' }}>
      <View className="flex-row items-center gap-1 px-3 pb-1 pt-3">
        <Pressable accessibilityLabel="Toggle sidebar" onPress={() => onToggleSidebar?.()} className="items-center justify-center rounded-md" style={{ width: 34, height: 34 }}>
          <PanelLeft size={18} color={dark ? '#e3e2e0' : '#37352f'} />
        </Pressable>
        <Pressable accessibilityLabel="New note" onPress={() => setNewMenu(true)} className="items-center justify-center rounded-md" style={{ width: 34, height: 34 }}>
          <Pencil size={17} color={dark ? '#e3e2e0' : '#37352f'} />
        </Pressable>
      </View>

      <View className="px-2">
        {navRow('Search', <Search size={17} color="#787774" />, () => { onNavigate('search'); onCloseMobile?.(); })}
        {navRow('Library', <Library size={17} color="#787774" />, () => { onNavigate('library'); onCloseMobile?.(); })}
        {navRow('Reminders', <Bell size={17} color="#787774" />, () => { onNavigate('reminders'); onCloseMobile?.(); }, dueCount || undefined)}
        {navRow('AI chat', <Sparkles size={17} color="#787774" />, () => { onOpenAi(); onCloseMobile?.(); })}
      </View>

      <ScrollView className="flex-1 px-2" contentContainerStyle={{ paddingBottom: 12 }}>
        {favorites.length ? (
          <View className="mt-3">
            <Text className="px-2 pb-1 text-xs font-semibold uppercase text-neutral-400">Favorites</Text>
            {favorites.map((p) => (
              <Pressable key={p.id} onPress={() => open(p.id)} onLongPress={() => setPageMenu(p)} className="flex-row items-center gap-2 rounded-md px-2 py-1.5" style={{ backgroundColor: p.id === currentPageId ? (dark ? '#2f2f2f' : '#efefed') : 'transparent' }}>
                <Star size={14} color="#eab308" fill="#eab308" />
                <PageIcon icon={p.icon} size={17} emojiSize={16} />
                <Text className="flex-1 text-sm" numberOfLines={1} style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{p.title || 'Untitled'}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View className="mt-4">
          <View className="flex-row items-center justify-between px-2 pb-1">
            <Text className="text-xs font-semibold uppercase text-neutral-400">Private</Text>
            <Pressable accessibilityLabel="New" onPress={() => setNewMenu(true)} className="p-1"><Plus size={16} color="#787774" /></Pressable>
          </View>
          {renderTree(roots, 0)}
          {!roots.length ? <Text className="px-2 py-2 text-sm text-neutral-400">No pages yet. Tap + to create one.</Text> : null}
        </View>
      </ScrollView>

      <View className="border-t px-2 py-2" style={{ borderColor: dark ? '#333' : '#e9e9e7' }}>
        <Pressable className="flex-row items-center gap-2 rounded-md px-2 py-2" onPress={() => { setWsTitle(doc.title || ''); setRenameOpen(true); }}>
          <PageIcon icon={doc.icon || '📒'} size={18} emojiSize={18} />
          <Text className="flex-1 text-sm font-semibold" numberOfLines={1} style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{doc.title || 'Untitled notebook'}</Text>
          <ChevronDown size={14} color="#a5a49f" />
        </Pressable>
        {navRow('Templates', <LayoutTemplate size={17} color="#787774" />, () => { onNavigate('templates'); onCloseMobile?.(); })}
        {navRow('Trash', <Trash2 size={17} color="#787774" />, () => { onNavigate('trash'); onCloseMobile?.(); }, (doc.trash || []).length || undefined)}
        {navRow('History', <Clock size={17} color="#787774" />, () => { onNavigate('history'); onCloseMobile?.(); })}
        {navRow('Settings', <Settings size={17} color="#787774" />, () => { onNavigate('settings'); onCloseMobile?.(); })}
      </View>

      <Pressable onPress={() => setNewMenu(true)} className="flex-row items-center gap-2 px-4 py-3" style={{ backgroundColor: dark ? '#2f2f2f' : '#efefed' }}>
        <View className="items-center justify-center rounded-md" style={{ width: 26, height: 26, backgroundColor: '#2383e2' }}><Plus size={17} color="#fff" /></View>
        <Text className="text-sm font-medium" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>New</Text>
      </Pressable>

      <Sheet visible={newMenu} onClose={() => setNewMenu(false)} title="Create">
        <RowItem title="New note" sub="Blank page" right={<FileText size={18} color="#787774" />} onPress={() => { setNewMenu(false); createPage('page'); }} />
        <RowItem title="New to-do" sub="To-do page with reminders" right={<SquareCheckBig size={18} color="#787774" />} onPress={() => { setNewMenu(false); createPage('todo'); }} />
        <RowItem title="New database" sub="Table · Board · List · Gallery · Calendar · Form" right={<Table size={18} color="#787774" />} onPress={() => { setNewMenu(false); createPage('db'); }} />
        <RowItem title="New chat" sub="Ask Offidia AI" right={<MessageSquare size={18} color="#787774" />} onPress={() => { setNewMenu(false); onOpenAi(); }} />
      </Sheet>

      <Sheet visible={renameOpen} onClose={() => setRenameOpen(false)} title="Notebook name">
        <Field label="Workspace name" value={wsTitle} onChangeText={setWsTitle} placeholder="Offidia" />
        <PrimaryBtn title="Save" onPress={() => { store.commit((d) => { d.title = wsTitle.trim(); }); setRenameOpen(false); }} />
      </Sheet>

      <Sheet visible={!!pageMenu} onClose={() => setPageMenu(null)} title={pageMenu?.title || 'Page'}>
        {pageMenu ? (
          <View>
            <RowItem title="Open" onPress={() => { const id = pageMenu.id; setPageMenu(null); open(id); }} />
            <RowItem title={pageMenu.fav ? 'Remove from Favorites' : 'Add to Favorites'} onPress={() => store.updatePage(pageMenu.id, (p) => { p.fav = p.fav ? undefined : Date.now(); })} />
            <RowItem title="Add sub-note" onPress={() => {
              const now = new Date().toISOString();
              const id = uid('p');
              store.commit((d) => { d.pages = [...(d.pages || []), { id, title: '', icon: '📄', parent: pageMenu.id, created: now, updated: now, blocks: [{ id: uid('b'), type: 'p', html: '' }] }]; });
              setPageMenu(null);
              open(id);
            }} />
            <RowItem title="Move to Trash" danger onPress={() => { trashPage(pageMenu); setPageMenu(null); }} />
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}
