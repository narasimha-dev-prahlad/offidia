import './global.css';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Bell, Menu } from 'lucide-react-native';
import { StoreProvider, useStore } from './src/store';
import { collectReminders, pageById } from './src/lib';
import { Sidebar, type SideSection } from './src/components/Sidebar';
import { PageView } from './src/components/PageView';
import { HistoryPanel, LibraryPanel, RemindersPanel, SearchPanel, SettingsPanel, TemplatesPanel, TrashPanel } from './src/components/Panels';
import { AiPanel } from './src/components/AiPanel';

function Shell() {
  const store = useStore();
  const { doc, dark, prefs } = store;
  const { width } = useWindowDimensions();
  const docked = width >= 760;
  const [sideOpen, setSideOpen] = useState(width >= 760);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [currentPageId, setCurrentPageId] = useState<string>(() => doc.home || doc.pages?.[0]?.id || '');
  const [section, setSection] = useState<SideSection | null>(null);
  const [historyPageId, setHistoryPageId] = useState<string | undefined>(undefined);
  const [aiOpen, setAiOpen] = useState(false);
  const [editMode, setEditMode] = useState(true);
  const widthRef = useRef(width);
  widthRef.current = width;

  useEffect(() => { if (width >= 760) setSideOpen(true); }, [width]);

  useEffect(() => {
    if (!currentPageId || !pageById(doc, currentPageId)) {
      const home = (doc.home && pageById(doc, doc.home)) ? doc.home : doc.pages?.[0]?.id;
      if (home && home !== currentPageId) setCurrentPageId(home);
    }
  }, [doc, currentPageId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { SplashScreen } = await import('@capacitor/splash-screen');
        if (!cancelled) await SplashScreen.hide().catch(() => {});
      } catch { /* web/no-op */ }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'k') { e.preventDefault(); setSection('search'); }
      else if (k === 'z') { e.preventDefault(); store.undo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store]);

  const dueCount = useMemo(() => {
    const now = Date.now();
    return collectReminders(doc).filter((r) => r.at <= now && prefs.seenReminders[r.key] !== 'a').length;
  }, [doc, prefs.seenReminders]);

  const openPage = useCallback((id: string) => {
    setCurrentPageId(id);
    setDrawerOpen(false);
  }, []);

  const edgePan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 6 && g.dx > 0,
    onPanResponderRelease: (_e, g) => { if (g.dx > 56) setDrawerOpen(true); },
  })).current;

  const drawerAnim = useRef(new Animated.Value(0)).current;
  const pageFade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (drawerOpen) {
      drawerAnim.setValue(0);
      Animated.timing(drawerAnim, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    }
  }, [drawerOpen, drawerAnim]);
  useEffect(() => {
    pageFade.setValue(0);
    Animated.timing(pageFade, { toValue: 1, duration: 160, useNativeDriver: true }).start();
  }, [currentPageId, pageFade]);

  const page = pageById(doc, currentPageId);
  const sidebarVisible = docked && sideOpen;

  const sidebarEl = (
    <Sidebar
      currentPageId={currentPageId}
      onOpenPage={openPage}
      onNavigate={(s) => { if (s === 'history') { setHistoryPageId(undefined); setSection('history'); } else setSection(s); }}
      onOpenAi={() => setAiOpen(true)}
      onCloseMobile={() => setDrawerOpen(false)}
      onToggleSidebar={() => { if (width >= 760) setSideOpen((v) => !v); else setDrawerOpen(false); }}
    />
  );

  const syncLabel = store.sync === 'saved' ? 'Saved' : store.sync === 'saving' ? 'Saving…' : store.sync === 'connecting' ? 'Connecting…' : store.sync === 'error' ? 'Sync error' : 'Offline copy';
  const syncColor = store.sync === 'error' ? '#e03e3e' : store.sync === 'saved' ? '#448361' : '#a5a49f';

  return (
    <View className={dark ? 'dark flex-1' : 'flex-1'} style={{ backgroundColor: dark ? '#191919' : '#ffffff' }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View className="flex-row" style={{ flex: 1 }}>
        {sidebarVisible ? (
          <View style={{ width: 260, borderRightWidth: 0.5, borderRightColor: dark ? '#333' : '#e9e9e7' }}>{sidebarEl}</View>
        ) : null}

        <View className="flex-1">
          <View className="flex-row items-center gap-1 border-b px-2" style={{ height: 52, borderColor: dark ? '#333' : '#e9e9e7', backgroundColor: dark ? '#191919' : '#ffffff' }}>
            <Pressable accessibilityLabel="Toggle sidebar" onPress={() => { if (docked) setSideOpen((v) => !v); else setDrawerOpen((v) => !v); }} className="items-center justify-center" style={{ width: 38, height: 38 }}>
              <Menu size={20} color={dark ? '#e3e2e0' : '#37352f'} />
            </Pressable>
            <View className="flex-1 px-1">
              <Text className="text-sm font-medium" numberOfLines={1} style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{page?.title || doc.title || 'Offidia'}</Text>
              <View className="flex-row items-center gap-1">
                <View style={{ width: 7, height: 7, borderRadius: 99, backgroundColor: syncColor }} />
                <Text className="text-[11px] text-neutral-400">{syncLabel}{store.sync === 'error' && store.syncMsg ? ' · ' + store.syncMsg : ''}</Text>
              </View>
            </View>
            <Pressable accessibilityLabel="Reminders" onPress={() => setSection('reminders')} className="p-2">
              <View>
                <Bell size={19} color={dark ? '#e3e2e0' : '#37352f'} />
                {dueCount ? (
                  <View className="absolute -right-2 -top-1.5 items-center justify-center rounded-full" style={{ minWidth: 16, height: 16, backgroundColor: '#e03e3e', paddingHorizontal: 3 }}>
                    <Text style={{ fontSize: 10, fontWeight: '700', color: '#fff' }}>{dueCount > 9 ? '9+' : dueCount}</Text>
                  </View>
                ) : null}
              </View>
            </Pressable>
            <Pressable accessibilityLabel={editMode ? 'View mode' : 'Edit mode'} onPress={() => setEditMode((v) => !v)}
              className="flex-row items-center gap-1 rounded-full border px-3 py-1.5" style={{ borderColor: dark ? '#444' : '#d9d9d6' }}>
              <Text className="text-sm" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{editMode ? '✓ Done' : '✏️ Edit'}</Text>
            </Pressable>
          </View>

          <Animated.View style={{ flex: 1, opacity: pageFade }}>
          <PageView
            pageId={currentPageId}
            editable={editMode}
            onOpenPage={openPage}
            onShowHistory={(pid) => { setHistoryPageId(pid); setSection('history'); }}
            onPageDeleted={() => {
              const home = doc.home && pageById(doc, doc.home) && doc.home !== currentPageId ? doc.home : doc.pages?.find((p) => p.id !== currentPageId)?.id;
              if (home) setCurrentPageId(home);
            }}
          />
          </Animated.View>
        </View>
      </View>

      {!docked ? <View {...edgePan.panHandlers} style={{ position: 'absolute', left: 0, top: 56, bottom: 0, width: 18, zIndex: 40 }} /> : null}

      {!docked && drawerOpen ? (
        <View className="absolute inset-0" style={{ zIndex: 50 }}>
          <Pressable className="absolute inset-0" style={{ backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={() => setDrawerOpen(false)} />
          <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: Math.min(320, width * 0.86), borderRightWidth: 0.5, borderRightColor: dark ? '#333' : '#e9e9e7', transform: [{ translateX: drawerAnim.interpolate({ inputRange: [0, 1], outputRange: [-340, 0] }) }] }}>
            {sidebarEl}
          </Animated.View>
        </View>
      ) : null}

      <SearchPanel visible={section === 'search'} onClose={() => setSection(null)} onOpenPage={openPage} />
      <LibraryPanel visible={section === 'library'} onClose={() => setSection(null)} onOpenPage={openPage} />
      <RemindersPanel visible={section === 'reminders'} onClose={() => setSection(null)} onOpenPage={openPage} />
      <TrashPanel visible={section === 'trash'} onClose={() => setSection(null)} onOpenPage={openPage} />
      <TemplatesPanel visible={section === 'templates'} onClose={() => setSection(null)} onOpenPage={openPage} />
      <SettingsPanel visible={section === 'settings'} onClose={() => setSection(null)} onOpenAi={() => setAiOpen(true)} onOpenPage={openPage} />
      <HistoryPanel visible={section === 'history'} onClose={() => setSection(null)} pageId={historyPageId} onCloseAndOpen={openPage} />
      <AiPanel visible={aiOpen} onClose={() => setAiOpen(false)} currentPageId={currentPageId} onOpenPage={openPage} />
    </View>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
