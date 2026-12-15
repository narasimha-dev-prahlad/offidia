import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Send, Settings as SettingsIcon, Sparkles, X } from 'lucide-react-native';
import type { ChatMsg } from '../ai';
import { AI_SYSTEM, aiChat, aiTest, docSummary, executeAction, extractActions, loadChats, localSummarize, saveChats } from '../ai';
import { apiGetChats, apiPutChats } from '../api';
import { pageById, uid } from '../lib';
import { useStore } from '../store';
import { Chip, Field, PrimaryBtn, SectionTitle } from './ui';

export function AiPanel({ visible, onClose, currentPageId, onOpenPage }: {
  visible: boolean; onClose: () => void; currentPageId: string; onOpenPage: (id: string) => void;
}) {
  const store = useStore();
  const { doc, prefs, setPrefs, dark } = store;
  const [chats, setChats] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [testMsg, setTestMsg] = useState('');
  const loadedFor = useRef('');
  const chatsLoaded = useRef(false);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (!visible) return;
    if (loadedFor.current === doc.docId) return;
    loadedFor.current = doc.docId;
    setChats(loadChats(doc.docId));
    const base = (prefs.serverBase || '').replace(/\/$/, '');
    if (base) {
      apiGetChats(base, doc.docId, prefs.token || undefined)
        .then((r) => {
          const list = Array.isArray(r?.chats) ? r.chats : [];
          if (list.length) { setChats(list); saveChats(doc.docId, list); } // server wins over stale local
          chatsLoaded.current = true;
        })
        .catch(() => { chatsLoaded.current = true; });
    } else chatsLoaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, doc.docId]);

  useEffect(() => {
    if (!visible) return;
    saveChats(doc.docId, chats);
    const base = (prefs.serverBase || '').replace(/\/$/, '');
    if (base && chatsLoaded.current) {
      const t = setTimeout(() => { apiPutChats(base, doc.docId, chats, prefs.token || undefined).catch(() => {}); }, 2500);
      return () => clearTimeout(t);
    }
  }, [chats, visible, doc.docId, prefs.serverBase, prefs.token]);

  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(t);
  }, [chats, visible]);

  const currentPage = useMemo(() => pageById(doc, currentPageId), [doc, currentPageId]);
  const hasKey = !!prefs.aiKey;

  function push(msg: ChatMsg) { setChats((prev) => [...prev, msg]); }

  function runActions(text: string): string {
    const { clean, actions } = extractActions(text);
    const results: string[] = [];
    for (const a of actions) {
      if (a.tool === 'delete_page') {
        results.push('⚠ Skipped delete_page — AI never deletes directly. Use the page ⋯ menu → Move to Trash.');
        continue;
      }
      try {
        const r = executeAction(a, {
          doc,
          currentPageId,
          commit: store.commit,
          updatePage: store.updatePage,
          createPage: (title, parent, icon) => {
            const now = new Date().toISOString();
            const id = uid('p');
            store.commit((d) => { d.pages = [...(d.pages || []), { id, title, icon: icon || '📄', parent, created: now, updated: now, blocks: [{ id: uid('b'), type: 'p', html: '' }] }]; });
            onOpenPage(id);
            return id;
          },
          openPage: onOpenPage,
        });
        results.push('✓ ' + r);
        if (a.tool === 'create_page') {
          const m = r.match(/\[(p-[^\]]+)\]/);
          if (m) onOpenPage(m[1]);
        }
      } catch (e: any) {
        results.push('⚠ ' + a.tool + ' failed: ' + (e?.message || e));
      }
    }
    return (clean + (results.length ? '\n\n' + results.join('\n') : '')).trim();
  }

  async function send(textRaw?: string) {
    const text = (textRaw ?? input).trim();
    if (!text || busy) return;
    const userMsg: ChatMsg = { id: uid('cm'), role: 'user', text, at: new Date().toISOString() };
    const next = [...chats, userMsg];
    setChats(next);
    setInput('');
    if (!hasKey) {
      push({ id: uid('cm'), role: 'assistant', text: 'No AI API key set yet. Add one in AI settings below (CommandCode default), or use the quick actions — Summarize works offline.', at: new Date().toISOString() });
      setShowSettings(true);
      return;
    }
    setBusy(true);
    try {
      const system: ChatMsg = { id: 'sys', role: 'system', text: AI_SYSTEM + '\n\nNotebook context:\n' + docSummary(store.doc, currentPageId), at: '' };
      const reply = await aiChat(prefs, [system, ...next.slice(-14)]);
      push({ id: uid('cm'), role: 'assistant', text: runActions(reply), at: new Date().toISOString() });
    } catch (e: any) {
      push({ id: uid('cm'), role: 'assistant', text: 'AI request failed: ' + (e?.message || e) + '\n\nCheck the key/model in AI settings, or use the quick actions below.', at: new Date().toISOString() });
    } finally { setBusy(false); }
  }

  function quick(kind: string) {
    if (kind === 'summarize-local') {
      push({ id: uid('cm'), role: 'user', text: 'Summarize this page (local)', at: new Date().toISOString() });
      push({ id: uid('cm'), role: 'assistant', text: localSummarize(currentPage), at: new Date().toISOString() });
    } else if (kind === 'summarize') {
      void send('Summarize the current page in 3 bullet points. ' + (currentPage ? `Page: ${currentPage.title || 'Untitled'}` : ''));
    } else if (kind === 'todos') {
      if (!currentPage) return;
      const heads = (currentPage.blocks || []).filter((b) => b.type.startsWith('h'));
      if (!heads.length) { push({ id: uid('cm'), role: 'assistant', text: 'No headings on this page to turn into to-dos.', at: new Date().toISOString() }); return; }
      store.updatePage(currentPage.id, (p) => {
        for (const h of heads) {
          p.blocks = [...(p.blocks || []), { id: uid('b'), type: 'todo', html: h.html || '', checked: false }];
        }
      });
      push({ id: uid('cm'), role: 'assistant', text: `Added ${heads.length} to-do(s) from the headings at the end of “${currentPage.title || 'Untitled'}”.`, at: new Date().toISOString() });
    } else if (kind === 'remind') {
      const d = new Date(Date.now() + 86400000);
      d.setHours(9, 0, 0, 0);
      const iso = d.toISOString().slice(0, 16);
      store.updatePage(currentPageId, (p) => { p.remind = { date: iso, rm: '0' }; });
      push({ id: uid('cm'), role: 'assistant', text: `Reminder set on “${currentPage?.title || 'this page'}” for tomorrow 09:00. It will appear in the Reminders inbox.`, at: new Date().toISOString() });
    } else if (kind === 'newnote') {
      void send('Create a new note titled “Meeting notes” with a To-dos heading and 2 example to-dos.');
    }
  }

  if (!visible) return null;

  return (
    <View className="absolute inset-0" style={{ zIndex: 60 }}>
      <Pressable className="absolute inset-0" style={{ backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={onClose} />
      <View
        className={dark ? 'bg-neutral-900' : 'bg-white'}
        style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: '100%', maxWidth: 430, borderLeftWidth: 0.5, borderLeftColor: dark ? '#333' : '#e9e9e7' }}
      >
        <View className="flex-row items-center gap-2 border-b px-4 py-3" style={{ borderColor: dark ? '#333' : '#e9e9e7' }}>
          <Sparkles size={19} color="#2383e2" />
          <View className="flex-1">
            <Text className="text-base font-semibold" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>Offidia AI</Text>
            <Text className="text-xs text-neutral-500" numberOfLines={1}>{hasKey ? `${prefs.aiModel || 'model'} · via API key` : 'No key set · quick actions work offline'}</Text>
          </View>
          <Pressable accessibilityLabel="AI settings" onPress={() => setShowSettings((v) => !v)} className="p-2"><SettingsIcon size={19} color="#787774" /></Pressable>
          <Pressable accessibilityLabel="Close AI" onPress={onClose} className="p-2"><X size={19} color="#787774" /></Pressable>
        </View>

        {showSettings ? (
          <ScrollView style={{ maxHeight: 300 }} keyboardShouldPersistTaps="handled">
            <SectionTitle>Provider (OpenAI-compatible)</SectionTitle>
            <Field label="Base URL" value={prefs.aiBase} onChangeText={(v) => setPrefs({ aiBase: v })} placeholder="https://api.commandcode.ai/provider/v1" />
            <Field label="API key (stored only on this device)" value={prefs.aiKey} secure onChangeText={(v) => setPrefs({ aiKey: v })} placeholder="user_…" />
            <Field label="Model" value={prefs.aiModel} onChangeText={(v) => setPrefs({ aiModel: v })} placeholder="deepseek/deepseek-v4.1-flash" />
            <PrimaryBtn title="Test connection" onPress={async () => {
              setTestMsg('Testing…');
              try { setTestMsg(await aiTest(prefs)); } catch (e: any) { setTestMsg('Failed: ' + (e?.message || e)); }
            }} />
            {testMsg ? <Text className="px-4 pb-3 text-sm text-neutral-500">{testMsg}</Text> : null}
            <Text className="px-4 pb-3 text-xs text-neutral-400">Same contract as desktop: key never enters the document or server prefs. Actions the model proposes run locally as create_page / insert_blocks / update_block / set_reminder / search_pages / read_page / delete_page.</Text>
          </ScrollView>
        ) : null}

        <ScrollView ref={scrollRef} className="flex-1 px-3 py-2" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 12 }}>
          {!chats.length ? (
            <View className="px-2 py-6">
              <Text className="text-base" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>Ask about your notes — or let AI act on them.</Text>
              <Text className="mt-1 text-sm text-neutral-500">Try: “Create a note ‘Trip plan’ with 3 to-dos”, “Remind me tomorrow 9:00”, or use a quick action below.</Text>
            </View>
          ) : null}
          {chats.map((m) => (
            <View key={m.id} className="mb-2 max-w-[92%]" style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
              <View className="rounded-2xl px-3 py-2" style={{ backgroundColor: m.role === 'user' ? '#2383e2' : dark ? '#2c2c2c' : '#f1f1ef' }}>
                <Text className="text-sm" style={{ color: m.role === 'user' ? '#fff' : dark ? '#e3e2e0' : '#37352f' }}>{m.text}</Text>
              </View>
            </View>
          ))}
          {busy ? <Text className="px-2 py-1 text-sm text-neutral-400">Thinking…</Text> : null}
        </ScrollView>

        <View className="border-t px-3 py-2" style={{ borderColor: dark ? '#333' : '#e9e9e7' }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 6 }}>
            <Chip label="Summarize page" onPress={() => quick('summarize')} />
            <Chip label="Summarize (local)" onPress={() => quick('summarize-local')} />
            <Chip label="Headings → to-dos" onPress={() => quick('todos')} />
            <Chip label="Remind tomorrow 9:00" onPress={() => quick('remind')} />
            <Chip label="New meeting note" onPress={() => quick('newnote')} />
          </ScrollView>
          <View className="flex-row items-end gap-2">
            <TextInput value={input} onChangeText={setInput} placeholder="Message Offidia AI…" placeholderTextColor="#a5a49f" multiline
              onSubmitEditing={() => void send()}
              className="flex-1 rounded-full border px-4 py-2.5 text-base" style={{ borderColor: dark ? '#333' : '#e9e9e7', color: dark ? '#e3e2e0' : '#37352f', maxHeight: 110 }} />
            <Pressable accessibilityLabel="Send" onPress={() => void send()} className="items-center justify-center rounded-full" style={{ width: 44, height: 44, backgroundColor: busy ? '#a5a49f' : '#2383e2' }}>
              <Send size={19} color="#fff" />
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}
