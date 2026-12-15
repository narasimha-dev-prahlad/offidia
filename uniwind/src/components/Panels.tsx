import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Bell, Check, ChevronRight, Download, RefreshCw, Search, Star, Trash2 } from 'lucide-react-native';
import type { Doc, Page } from '../types';
import { blockPlainText, collectReminders, dateLabel, htmlToBlocks, mdToBlocks, pageById, remapPageRefs, uid } from '../lib';
import { PageIcon } from './PageIcon';
import { useStore } from '../store';
import { apiImportDoc, apiListVersions } from '../api';
import { Chip, EmptyNote, Field, PrimaryBtn, RowItem, SectionTitle, Segmented, Sheet } from './ui';

type OpenFn = (id: string) => void;


export function LibraryPanel({ visible, onClose, onOpenPage }: { visible: boolean; onClose: () => void; onOpenPage: OpenFn }) {
  const store = useStore();
  const { doc, dark } = store;
  const [tab, setTab] = useState<'pages' | 'fav' | 'recent'>('pages');
  const [sort, setSort] = useState<'default' | 'edited' | 'name'>('default');
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    let list = doc.pages || [];
    if (tab === 'fav') list = list.filter((p) => p.fav);
    if (tab === 'recent') list = list.slice().sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || ''))).slice(0, 30);
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length) list = list.filter((pg) => terms.every((w) => (pg.title || '').toLowerCase().includes(w)));
    if (sort === 'edited') list = list.slice().sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
    else if (sort === 'name') list = list.slice().sort((a, b) => (a.title || '').localeCompare(b.title || '', undefined, { numeric: true }));
    return list.slice(0, 500);
  }, [doc, tab, sort, q]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Library">
      <View className="flex-row flex-wrap gap-2 px-4 py-1">
        <Chip label={`Pages (${(doc.pages || []).length})`} active={tab === 'pages'} onPress={() => setTab('pages')} />
        <Chip label={`Favorites (${(doc.pages || []).filter((p) => p.fav).length})`} active={tab === 'fav'} onPress={() => setTab('fav')} />
        <Chip label="Recent" active={tab === 'recent'} onPress={() => setTab('recent')} />
      </View>
      <View className="flex-row items-center gap-2 px-4 py-2">
        <Search size={17} color="#a5a49f" />
        <TextInput value={q} onChangeText={setQ} placeholder="Search by title" placeholderTextColor="#a5a49f" className="flex-1 text-base" style={{ color: dark ? '#e3e2e0' : '#37352f' }} />
      </View>
      <View className="px-4 pb-1"><Segmented options={[{ value: 'default', label: 'Default' }, { value: 'edited', label: 'Last edited' }, { value: 'name', label: 'Name' }]} value={sort} onChange={setSort} /></View>
      {!rows.length ? <EmptyNote text="No pages match." /> : null}
      {rows.map((pg) => (
        <Pressable key={pg.id} onPress={() => { onClose(); onOpenPage(pg.id); }} className="flex-row items-center gap-2 px-4 py-2.5" style={({ pressed }) => ({ backgroundColor: pressed ? (dark ? '#2c2c2c' : '#f1f1ef') : 'transparent' })}>
          <PageIcon icon={pg.icon} size={18} emojiSize={17} />
          <View className="flex-1">
            <Text className="text-base" numberOfLines={1} style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{pg.title || 'Untitled'}</Text>
            <Text className="text-xs text-neutral-500" numberOfLines={1}>{dateLabel((pg.updated || '').slice(0, 16))}{pg.db ? ' · Database' : ''}</Text>
          </View>
          <Pressable accessibilityLabel="Toggle favorite" onPress={() => store.updatePage(pg.id, (pp) => { pp.fav = pp.fav ? undefined : Date.now(); })} className="p-2">
            <Star size={17} color={pg.fav ? '#eab308' : '#a5a49f'} fill={pg.fav ? '#eab308' : 'none'} />
          </Pressable>
        </Pressable>
      ))}
    </Sheet>
  );
}

export function SearchPanel({ visible, onClose, onOpenPage }: { visible: boolean; onClose: () => void; onOpenPage: OpenFn }) {
  const { doc, dark } = useStore();
  const [q, setQ] = useState('');
  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return [] as { page: Page; snippet: string }[];
    const out: { page: Page; snippet: string }[] = [];
    for (const p of doc.pages || []) {
      if ((p.title || '').toLowerCase().includes(needle)) { out.push({ page: p, snippet: p.title || 'Untitled' }); continue; }
      for (const b of p.blocks || []) {
        const t = blockPlainText(b);
        const idx = t.toLowerCase().indexOf(needle);
        if (idx >= 0) { out.push({ page: p, snippet: t.slice(Math.max(0, idx - 30), idx + 70) }); break; }
      }
      if (out.length >= 40) break;
    }
    return out;
  }, [doc, q]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Search">
      <View className="flex-row items-center gap-2 px-4 py-2">
        <Search size={18} color="#a5a49f" />
        <TextInput value={q} onChangeText={setQ} placeholder="Search notes and text…" placeholderTextColor="#a5a49f" autoFocus
          className="flex-1 text-base" style={{ color: dark ? '#e3e2e0' : '#37352f' }} />
      </View>
      {!q.trim() ? <EmptyNote text="Type to search every page and block." /> : null}
      {q.trim() && !results.length ? <EmptyNote text="No results." /> : null}
      {results.map(({ page, snippet }) => (
        <Pressable key={page.id} onPress={() => { onClose(); onOpenPage(page.id); }} className="flex-row items-center gap-2 px-4 py-2.5" style={({ pressed }) => ({ backgroundColor: pressed ? (dark ? '#2c2c2c' : '#f1f1ef') : 'transparent' })}>
          <Text className="text-lg">{page.icon && !String(page.icon).startsWith('icon:') && !String(page.icon).startsWith('asset:') ? String(page.icon) : '📄'}</Text>
          <View className="flex-1">
            <Text className="text-base" numberOfLines={1} style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{page.title || 'Untitled'}</Text>
            <Text className="text-xs text-neutral-500" numberOfLines={2}>{snippet}</Text>
          </View>
          <ChevronRight size={16} color="#a5a49f" />
        </Pressable>
      ))}
    </Sheet>
  );
}

export function RemindersPanel({ visible, onClose, onOpenPage }: { visible: boolean; onClose: () => void; onOpenPage: OpenFn }) {
  const store = useStore();
  const { doc, prefs, setPrefs } = store;
  const [msg, setMsg] = useState('');
  const items = useMemo(() => collectReminders(doc), [doc]);
  const now = Date.now();
  const due = items.filter((r) => r.at <= now && prefs.seenReminders[r.key] !== 'a');
  const upcoming = items.filter((r) => r.at > now);

  async function scheduleDevice() {
    setMsg('Scheduling…');
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const perm = await LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') { setMsg('Notification permission not granted'); return; }
      const future = upcoming.slice(0, 20).map((r, i) => ({
        id: 1000 + i,
        title: 'Offidia reminder',
        body: pageById(doc, r.pageId)?.title || r.text || 'Reminder',
        schedule: { at: new Date(Math.max(r.at, Date.now() + 60000)) },
      }));
      if (future.length) await LocalNotifications.schedule({ notifications: future as any });
      setMsg(future.length ? `Scheduled ${future.length} reminder(s)` : 'No upcoming reminders to schedule');
    } catch (e: any) {
      setMsg('Native notifications unavailable here (' + (e?.message || 'web build') + '). In-app inbox still works.');
    }
  }

  const row = (r: (typeof items)[number]) => {
    const p = pageById(doc, r.pageId);
    return (
      <Pressable key={r.key} onPress={() => { onClose(); onOpenPage(r.pageId); }} className="flex-row items-center gap-3 border-b px-4 py-3" style={{ borderColor: store.dark ? '#333' : '#e9e9e7' }}>
        <View className="items-center justify-center rounded-full" style={{ width: 36, height: 36, backgroundColor: r.at <= now ? '#fdebec' : '#e7f3f8' }}>
          <Bell size={17} color={r.at <= now ? '#e03e3e' : '#2383e2'} />
        </View>
        <View className="flex-1">
          <Text className="text-base" numberOfLines={1} style={{ color: store.dark ? '#e3e2e0' : '#37352f' }}>{p?.title || 'Untitled'}</Text>
          <Text className="text-xs text-neutral-500" numberOfLines={2}>{r.text ? r.text + ' · ' : ''}{dateLabel(r.iso)}{r.rm !== '0' ? ` · remind ${r.rm} before` : ''}</Text>
        </View>
        {r.at <= now ? (
          <Pressable accessibilityLabel="Mark seen" onPress={() => setPrefs({ seenReminders: { ...prefs.seenReminders, [r.key]: 'a' } })} className="p-2">
            <Check size={18} color="#448361" />
          </Pressable>
        ) : null}
      </Pressable>
    );
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Reminders">
      <SectionTitle>Due now · {due.length}</SectionTitle>
      {due.map(row)}
      {!due.length ? <EmptyNote text="Nothing due. Page reminders, to-do reminders and date chips all land here." /> : null}
      <SectionTitle>Upcoming · {upcoming.length}</SectionTitle>
      {upcoming.slice(0, 30).map(row)}
      <PrimaryBtn title="Schedule device notifications" onPress={() => void scheduleDevice()} />
      <PrimaryBtn title="Enable push notifications" onPress={async () => {
        setMsg('Registering for push…');
        try {
          const { PushNotifications } = await import('@capacitor/push-notifications') as any;
          const perm = await PushNotifications.requestPermissions();
          if (perm.receive !== 'granted') { setMsg('Push permission not granted'); return; }
          PushNotifications.addListener('registration', (t: any) => {
            setPrefs({ fcmToken: String(t.value || '') });
            setMsg('Push registered — token saved on this device (see Settings).');
          });
          PushNotifications.addListener('registrationError', (e: any) => setMsg('Push registration failed: ' + (e?.error || e) + ' (needs Firebase Android app / google-services.json)'));
          PushNotifications.addListener('pushNotificationReceived', (n: any) => setMsg('Push received: ' + (n.title || '') + ' ' + (n.body || '')));
          await PushNotifications.register();
        } catch (e: any) { setMsg('Push unavailable here: ' + (e?.message || e)); }
      }} />
      {msg ? <Text className="px-4 pb-3 text-center text-sm text-neutral-500">{msg}</Text> : null}
    </Sheet>
  );
}

export function TrashPanel({ visible, onClose, onOpenPage }: { visible: boolean; onClose: () => void; onOpenPage: OpenFn }) {
  const store = useStore();
  const trash = store.doc.trash || [];
  return (
    <Sheet visible={visible} onClose={onClose} title="Trash">
      {!trash.length ? <EmptyNote text="Trash is empty." /> : null}
      {trash.map((e: any) => {
        const root = (e.pages || [])[0];
        return (
          <View key={e.id} className="border-b px-4 py-2" style={{ borderColor: store.dark ? '#333' : '#e9e9e7' }}>
            <Text className="text-base" style={{ color: store.dark ? '#e3e2e0' : '#37352f' }}>{root?.title || 'Deleted page'}</Text>
            <Text className="text-xs text-neutral-500">Deleted {dateLabel(String(e.at || '').slice(0, 16))} · {(e.pages || []).length} page(s)</Text>
            <View className="mt-2 flex-row gap-2">
              <Chip label="Restore" onPress={() => store.commit((d) => {
                d.pages = [...(d.pages || []), ...(e.pages || [])];
                d.trash = (d.trash || []).filter((x: any) => x.id !== e.id);
              })} />
              <Chip label="Delete forever" onPress={() => store.commit((d) => { d.trash = (d.trash || []).filter((x: any) => x.id !== e.id); })} />
            </View>
          </View>
        );
      })}
    </Sheet>
  );
}

export function TemplatesPanel({ visible, onClose, onOpenPage }: { visible: boolean; onClose: () => void; onOpenPage: OpenFn }) {
  const store = useStore();
  const templates = store.doc.templates || [];
  return (
    <Sheet visible={visible} onClose={onClose} title="Templates">
      {!templates.length ? <EmptyNote text="No templates yet. (Desktop: save a page as a template.)" /> : null}
      {templates.map((t: any) => (
        <RowItem key={t.id} title={`${t.icon && !String(t.icon).startsWith('icon:') && !String(t.icon).startsWith('asset:') ? String(t.icon) + '  ' : ''}${t.name || 'Template'}`} sub={`${(t.pages || []).length} page(s)`}
          right={<View className="flex-row gap-2"><Chip label="Edit" onPress={() => {
            const idMap = new Map<string, string>();
            for (const p0 of t.pages || []) idMap.set(p0.id, uid('p'));
            const copies: Page[] = (t.pages || []).map((p0: any) => ({
              ...JSON.parse(JSON.stringify(p0)),
              id: idMap.get(p0.id),
              parent: p0.parent && idMap.has(p0.parent) ? idMap.get(p0.parent) : null,
              blocks: (p0.blocks || []).map((b: any) => ({ ...b, id: uid('b') })),
            }));
            const root = copies.find((x: any) => x.id === idMap.get(t.root)) || copies[0];
            if (root) (root as any).tplEdit = t.id;
            const remapped = remapPageRefs(copies, idMap);
            if (root) { const rr = remapped.find((x: any) => x.id === root.id); if (rr) (rr as any).tplEdit = t.id; }
            store.commit((d) => { d.pages = [...(d.pages || []), ...remapped]; });
            onClose();
            if (root) onOpenPage(root.id);
          }} /><Chip label="Use" onPress={() => {
            const idMap = new Map<string, string>();
            const now = new Date().toISOString();
            for (const p of t.pages || []) idMap.set(p.id, uid('p'));
            const copies: Page[] = (t.pages || []).map((p: any) => ({
              ...JSON.parse(JSON.stringify(p)),
              id: idMap.get(p.id),
              parent: p.parent && idMap.has(p.parent) ? idMap.get(p.parent) : null,
              created: now, updated: now,
              blocks: (p.blocks || []).map((b: any) => ({ ...b, id: uid('b') })),
            }));
            const remappedCopies = remapPageRefs(copies, idMap);
            store.commit((d) => { d.pages = [...(d.pages || []), ...remappedCopies]; });
            onClose();
            if (copies[0]) onOpenPage(copies[0].id);
          }} /></View>} />
      ))}
    </Sheet>
  );
}

export function HistoryPanel({ visible, onClose, pageId, onCloseAndOpen }: { visible: boolean; onClose: () => void; pageId?: string; onCloseAndOpen: OpenFn }) {
  const store = useStore();
  const [rows, setRows] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [openSnap, setOpenSnap] = useState<any>(null);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    (async () => {
      setLoaded(false);
      const base = (store.prefs.serverBase || '').replace(/\/$/, '');
      let list: any[] = [];
      if (base) {
        try {
          const r = await apiListVersions(base, store.doc.docId, store.prefs.token || undefined);
          list = Array.isArray(r?.versions) ? r.versions : [];
        } catch { list = []; }
      }
      if (!list.length) list = (store.doc.history || []).map((h: any) => ({ ...h }));
      if (pageId) list = list.filter((v: any) => v.page === pageId);
      list.sort((a: any, b: any) => String(b.at || '').localeCompare(String(a.at || '')));
      if (!cancelled) { setRows(list); setLoaded(true); }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, pageId]);

  async function showVersion(v: any) {
    const base = (store.prefs.serverBase || '').replace(/\/$/, '');
    if (base && v.id) {
      try {
        const res = await fetch(`${base}/api/docs/${encodeURIComponent(store.doc.docId)}/versions/${encodeURIComponent(v.id)}`, {
          headers: { ...(store.prefs.token ? { Authorization: 'Bearer ' + store.prefs.token } : {}) },
        });
        if (res.ok) { setOpenSnap(await res.json()); return; }
      } catch { /* fall back to embedded snapshot */ }
    }
    setOpenSnap(v.snapshot || v);
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={pageId ? 'Version history' : 'History'}>
      {!loaded ? <EmptyNote text="Loading…" /> : null}
      {loaded && !rows.length ? <EmptyNote text="No versions. The server keeps auto, pinned and conflict versions (up to 50 per page)." /> : null}
      {rows.slice(0, 100).map((v: any, i: number) => (
        <RowItem key={v.id || i} title={`${v.title || 'Untitled'}${v.kind === 'conflict' ? ' · conflict' : ''}`}
          sub={`${dateLabel(String(v.at || '').slice(0, 16))} · ${v.nBlocks ?? (v.snapshot?.blocks?.length || 0)} blocks`}
          onPress={() => void showVersion(v)} />
      ))}
      {openSnap ? (
        <View className="px-4 py-3">
          <Text className="mb-2 text-base font-semibold" style={{ color: store.dark ? '#e3e2e0' : '#37352f' }}>Version preview</Text>
          {(openSnap.blocks || []).map((b: any) => {
            const t = blockPlainText(b);
            return t ? <Text key={b.id} className="mb-1 text-sm text-neutral-600">{t}</Text> : null;
          })}
          {!openSnap.blocks?.length ? <Text className="text-sm text-neutral-400">No readable blocks in this version.</Text> : null}
          <PrimaryBtn title="Restore this version" onPress={() => {
            const pid = openSnap.page;
            if (!pid) return;
            store.updatePage(pid, (p) => {
              p.blocks = JSON.parse(JSON.stringify(openSnap.blocks || []));
              if (openSnap.props) p.props = { ...(p.props || {}), ...openSnap.props };
            });
            setOpenSnap(null);
            onClose();
            onCloseAndOpen(pid);
          }} />
        </View>
      ) : null}
    </Sheet>
  );
}

export function SettingsPanel({ visible, onClose, onOpenAi, onOpenPage }: { visible: boolean; onClose: () => void; onOpenAi: () => void; onOpenPage?: (id: string) => void }) {
  const store = useStore();
  const { prefs, setPrefs, serverDocs, sync, syncMsg } = store;
  const [msg, setMsg] = useState('');

  function exportJson() {
    const text = JSON.stringify(store.doc, null, 2);
    if (typeof document !== 'undefined') {
      const blob = new Blob([text], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (store.doc.title || 'offidia') + '.json';
      a.click();
      URL.revokeObjectURL(a.href);
      setMsg('Downloaded JSON');
    } else setMsg('Export needs the web/Capacitor build');
  }

  function importMdHtml() {
    if (typeof document === 'undefined') { setMsg('Import needs the web/Capacitor build'); return; }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.md,.markdown,.html,.htm,.zip,.docx,text/markdown,text/html,application/zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const now = new Date().toISOString();
        const pushPage = (title: string, blocks: any[], parent: string | null) => {
          const pid = uid('p');
          store.commit((d) => { d.pages = [...(d.pages || []), { id: pid, title, icon: '📄', parent, created: now, updated: now, blocks }]; });
          return pid;
        };
        if (/\.docx$/i.test(f.name)) {
          const { unzipSync } = await import('fflate');
          const files = unzipSync(new Uint8Array(await f.arrayBuffer()));
          const xml = files['word/document.xml'] ? new TextDecoder().decode(files['word/document.xml']) : '';
          if (!xml) throw new Error('No document.xml in .docx');
          const paras = [...xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)].map((m) => m[0].replace(/<w:tab[^>]*\/>/g, ' ').replace(/<[^>]+>/g, '').trim()).filter(Boolean);
          const blocks = mdToBlocks(paras.join('\n\n'));
          const pid = pushPage(f.name.replace(/\.docx$/i, ''), blocks, null);
          setMsg(`Imported Word doc (${blocks.length} blocks)`);
          onClose(); onOpenPage?.(pid);
          return;
        }
        if (/\.zip$/i.test(f.name)) {
          const { unzipSync } = await import('fflate');
          const files = unzipSync(new Uint8Array(await f.arrayBuffer()));
          const names = Object.keys(files).filter((n) => /\.(md|markdown|html?)$/i.test(n) && !n.startsWith('__MACOSX')).sort();
          if (!names.length) throw new Error('No .md/.html files in zip (Notion export supported)');
          const parentTitle = f.name.replace(/\.zip$/i, '').replace(/[-_]+/g, ' ').trim() || 'Imported';
          const parentId = pushPage(parentTitle, [], null);
          let count = 0;
          for (const name of names.slice(0, 50)) {
            const text = new TextDecoder().decode(files[name]);
            const isHtml = /\.html?$/i.test(name);
            const blocks = isHtml ? htmlToBlocks(text) : mdToBlocks(text);
            const h1 = text.match(/<h1[^>]*>([^<]+)<\/h1>/i) || text.match(/^#\s+(.+)$/m);
            const title = (h1 && h1[1].trim()) || name.split('/').pop()!.replace(/\.(md|markdown|html?)$/i, '').replace(/[-_]+/g, ' ').replace(/\s[a-f0-9]{32,}$/i, '') || 'Untitled';
            pushPage(title.trim(), blocks, parentId);
            count++;
          }
          setMsg(`Imported ${count} page(s) from zip under “${parentTitle}”`);
          onClose(); onOpenPage?.(parentId);
          return;
        }
        const text = await f.text();
        const isHtml = /\.html?$/i.test(f.name);
        const blocks = isHtml ? htmlToBlocks(text) : mdToBlocks(text);
        const title = f.name.replace(/\.(md|markdown|html?|txt)$/i, '').replace(/[-_]+/g, ' ').trim() || 'Imported';
        const pid = pushPage(title, blocks, null);
        setMsg(`Imported ${blocks.length} blocks as “${title}”`);
        onClose();
        onOpenPage?.(pid);
      } catch (e: any) { setMsg('Import failed: ' + (e?.message || e)); }
    };
    input.click();
  }

  function importJson() {
    if (typeof document === 'undefined') { setMsg('Import needs the web/Capacitor build'); return; }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text()) as Doc;
        if (!parsed || !Array.isArray(parsed.pages)) throw new Error('Not an Offidia document');
        const base = (store.prefs.serverBase || '').replace(/\/$/, '');
        let importedToServer = false;
        if (base) {
          try {
            const docToImport = { ...parsed, docId: parsed.docId || store.doc.docId };
            await apiImportDoc(base, docToImport.docId, docToImport, store.prefs.token || undefined);
            importedToServer = await store.reloadDoc(docToImport.docId);
          } catch { importedToServer = false; }
        }
        if (!importedToServer) store.commit((d) => parsed as any, false);
        setMsg((importedToServer ? 'Imported to server: “' : 'Imported locally: “') + (parsed.title || 'Untitled') + '”');
      } catch (e: any) { setMsg('Import failed: ' + (e?.message || e)); }
    };
    input.click();
  }

  return (
    <Sheet visible={visible} onClose={onClose} title="Settings">
      <SectionTitle>Server (MongoDB)</SectionTitle>
      <Field label="Server URL" value={prefs.serverBase} onChangeText={(v) => setPrefs({ serverBase: v })} placeholder="https://offidia.advancequiz.cloud" />
      {/^http:\/\//i.test(prefs.serverBase || '') && !/localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\./.test(prefs.serverBase) ? (
        <Text className="px-4 pb-1 text-sm text-amber-600">⚠ HTTP server URL: auth token and data travel unencrypted. Prefer HTTPS except on your own LAN.</Text>
      ) : null}
      <Field label="Auth token (Firebase ID token, optional)" value={prefs.token} secure onChangeText={(v) => setPrefs({ token: v })} placeholder="Leave empty on loopback/demo" />
      <View className="flex-row flex-wrap gap-2 px-4 py-2">
        <Chip label={sync === 'saved' ? '✓ Synced' : sync === 'saving' ? 'Saving…' : sync === 'error' ? 'Sync error' : 'Connect'} onPress={() => {}} />
        <Chip label="Sync now" onPress={() => { void store.flushSync(); }} />
        <Chip label="Reload from server" onPress={() => { void store.reloadDoc(prefs.docId || serverDocs[0]?.docId || store.doc.docId).then((ok) => setMsg(ok ? 'Reloaded' : 'Reload failed — ' + syncMsg)); }} />
      </View>
      {syncMsg ? <Text className="px-4 text-sm text-red-500">{syncMsg}</Text> : null}
      <SectionTitle>Notebook on server</SectionTitle>
      {serverDocs.length ? serverDocs.map((d) => (
        <RowItem key={d.docId} title={`${d.icon && !String(d.icon).startsWith('icon:') ? String(d.icon) + '  ' : ''}${d.title || d.docId}`}
          sub={`${d.docId} · ${d.pageCount ?? '?'} pages${prefs.docId === d.docId ? ' · current' : ''}`}
          right={prefs.docId === d.docId ? <Check size={18} color="#448361" /> : undefined}
          onPress={() => { setPrefs({ docId: d.docId }); void store.reloadDoc(d.docId); }} />
      )) : <Text className="px-4 py-2 text-sm text-neutral-500">No server notebooks listed (offline or empty server). Local copy is active.</Text>}
      <SectionTitle>Appearance</SectionTitle>
      <View className="px-4 py-1">
        <Segmented options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} value={prefs.dark} onChange={(v) => setPrefs({ dark: v })} />
      </View>
      <SectionTitle>Data</SectionTitle>
      <View className="flex-row gap-2 px-4 py-1">
        <Chip label="Export JSON" onPress={exportJson} />
        <Chip label="Import JSON…" onPress={importJson} />
        <Chip label="Import .md/.html/.zip/.docx…" onPress={importMdHtml} />
        <Chip label="AI provider…" onPress={() => { onClose(); onOpenAi(); }} />
      </View>
      {msg ? <Text className="px-4 py-2 text-sm text-neutral-500">{msg}</Text> : null}
      <View className="px-4 py-3">
        <Text className="text-xs text-neutral-400">Local copy: browser storage on this device. Server edits diff per page (PUT /api/docs/:id/pages/:pageId) with revision checks — conflicts are kept as versions, never silently overwritten. Assets stay server-side; imported data-URL assets are not re-uploaded.</Text>
      </View>
      {prefs.fcmToken ? <Text className="px-4 pb-1 text-xs text-neutral-400" numberOfLines={1}>Push token: …{prefs.fcmToken.slice(-8)} (stored on this device only)</Text> : null}
      <Text className="px-4 pb-2 text-xs text-neutral-400">Offidia UniWind 1.0.0</Text>
    </Sheet>
  );
}
