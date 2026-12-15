import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Plus, SlidersHorizontal, X } from 'lucide-react-native';
import type { Page } from '../types';
import { applyView, childrenOf, dateLabel, formatPropForRow, pageById, runAutomations, uid } from '../lib';
import { useStore } from '../store';
import { Chip, Field, PrimaryBtn, SectionTitle, Sheet } from './ui';
import { PageIcon } from './PageIcon';

const OPT_BG: Record<string, string> = {
  gray: '#f1f1ef', red: '#fdebec', blue: '#e7f3f8', green: '#edf3ec', yellow: '#fbf3db',
  orange: '#fbecdd', purple: '#f6f3f9', pink: '#faf1f5', brown: '#f4eeee', default: '#f1f1ef',
};
const OPT_FG: Record<string, string> = { gray: '#787774', red: '#d44c47', blue: '#337ea9', green: '#448361', yellow: '#cb912f', orange: '#d9730d', purple: '#9065b0', pink: '#c14c8a', brown: '#9f6b53', default: '#37352f' };

const FILTER_OPS: Record<string, string[]> = {
  text: ['contains', 'not_contains', 'is', 'is_not', 'starts', 'empty', 'not_empty'],
  number: ['eq', 'ne', 'gt', 'lt', 'ge', 'le', 'empty', 'not_empty'],
  option: ['is', 'is_not', 'empty', 'not_empty'],
  multi: ['has', 'has_not', 'empty', 'not_empty'],
  date: ['is', 'before', 'after', 'on_before', 'on_after', 'empty', 'not_empty'],
  checkbox: ['checked', 'unchecked'],
};
const NO_VALUE_OPS = new Set(['empty', 'not_empty', 'checked', 'unchecked']);
function opKind(type: string): string {
  return ({ number: 'number', unique_id: 'number', select: 'option', status: 'option', multi_select: 'multi', person: 'multi', date: 'date', date_range: 'date', created_time: 'date', checkbox: 'checkbox' } as Record<string, string>)[type] || 'text';
}

function Pill({ label, color }: { label: string; color?: string }) {
  const safe = color && OPT_BG[color] ? color : 'default';
  return (
    <View style={{ backgroundColor: OPT_BG[safe], borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <Text style={{ color: OPT_FG[safe], fontSize: 12, fontWeight: '500' }}>{label}</Text>
    </View>
  );
}


export function DatabaseView({ dbPageId, inlineViews, onOpenPage, editable, onPatchViews }: {
  dbPageId: string; inlineViews?: any[]; onOpenPage: (id: string) => void; editable: boolean;
  onPatchViews?: (views: any[]) => void;
}) {
  const store = useStore();
  const { doc, dark } = store;
  const dbPage = pageById(doc, dbPageId);
  const db = dbPage?.db || {};
  const props: any[] = Array.isArray(db.props) ? db.props : [{ id: 'title', name: 'Name', type: 'title' }];
  const views: any[] = (inlineViews && inlineViews.length ? inlineViews : db.views) || [{ id: 'v1', name: 'Table', type: 'table' }];
  const [activeId, setActiveId] = useState<string>(views[0]?.id || 'v1');
  const active = views.find((v) => v.id === activeId) || views[0];
  const hiddenSet = new Set<string>(Array.isArray(active?.hidden) ? active.hidden : []);
  const visibleProps = props.filter((p) => p.id === 'title' || !hiddenSet.has(p.id));

  const rows = useMemo(() => {
    const all = childrenOf(doc, dbPageId)
      .filter((p) => !(p as any).tpl)
      .sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    return applyView(doc, all, active, props);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, dbPageId, activeId, JSON.stringify(active?.filters || []), JSON.stringify(active?.sorts || [])]);

  const [formTitle, setFormTitle] = useState('');
  const [formVals, setFormVals] = useState<Record<string, string>>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newViewName, setNewViewName] = useState('');
  const [fProp, setFProp] = useState<string>(props[1]?.id || props[0]?.id || 'title');
  const [fOp, setFOp] = useState<string>('is');
  const [fValue, setFValue] = useState('');
  const [aName, setAName] = useState('');
  const [aTrigType, setATrigType] = useState<'add' | 'edit'>('add');
  const [aTrigProp, setATrigProp] = useState<string>(props.find((pp) => pp.id !== 'title')?.id || 'title');
  const [aTrigTo, setATrigTo] = useState('');
  const [aActProp, setAActProp] = useState<string>(props.find((pp) => pp.id !== 'title')?.id || 'title');
  const [aActValue, setAActValue] = useState('');
  const [aClear, setAClear] = useState(false);

  if (!dbPage) {
    return <View className="rounded-md border px-3 py-4" style={{ borderColor: dark ? '#333' : '#e9e9e7', backgroundColor: dark ? '#202020' : '#f7f7f5' }}><Text className="text-sm text-neutral-500">Database not found</Text></View>;
  }

  function patchViews(nextViews: any[]) {
    if (onPatchViews) onPatchViews(nextViews);
    else store.updatePage(dbPageId, (p) => { p.db = { ...(p.db || {}), views: nextViews }; });
  }
  function patchActive(patch: Record<string, any>) {
    patchViews(views.map((v: any) => (v.id === (active?.id || activeId) ? { ...v, ...patch } : v)));
  }
  const automations: any[] = Array.isArray(db.automations) ? db.automations : [];
  function patchAutomations(list: any[]) {
    store.updatePage(dbPageId, (pg) => { pg.db = { ...(pg.db || {}), automations: list.length ? list : undefined }; });
  }

  function createRow(title: string, vals: Record<string, string>) {
    const now = new Date().toISOString();
    const id = uid('p');
    const propValues: Record<string, any> = {};
    for (const pr of props) {
      if (pr.id === 'title') continue;
      const raw = vals[pr.id];
      if (raw == null || raw === '') continue;
      if (pr.type === 'number') { const n = Number(raw); if (!isNaN(n)) propValues[pr.id] = n; }
      else if (pr.type === 'checkbox') propValues[pr.id] = raw === 'yes' || raw === 'true';
      else if (pr.type === 'multi_select') propValues[pr.id] = raw.split(',').map((s) => s.trim()).filter(Boolean);
      else propValues[pr.id] = raw;
    }
    const page: Page = { id, title: title || 'Untitled', icon: '□', parent: dbPageId, created: now, updated: now, props: propValues, blocks: [{ id: uid('b'), type: 'p', html: '' }] };
    store.commit((d) => { runAutomations(d, pageById(d, dbPageId), page, { type: 'add' }); d.pages = [...(d.pages || []), page]; });
    return id;
  }

  function cycleOption(row: Page, prop: any) {
    if (!editable || !prop.options?.length) return;
    const cur = row.props?.[prop.id];
    const idx = prop.options.findIndex((o: any) => o.id === cur);
    const next = prop.options[(idx + 1) % prop.options.length];
    store.updatePage(row.id, (p) => { p.props = { ...(p.props || {}), [prop.id]: next.id }; });
  }

  function cell(row: Page, prop: any) {
    const val = prop.id === 'title' ? row.title : row.props?.[prop.id];
    if (prop.type === 'select' || prop.type === 'status') {
      const opt = (prop.options || []).find((o: any) => o.id === val);
      if (!opt) return <Text className="text-sm text-neutral-400">—</Text>;
      return (
        <Pressable onPress={() => cycleOption(row, prop)} disabled={!editable}>
          <Pill label={opt.name} color={opt.color} />
        </Pressable>
      );
    }
    if (prop.type === 'date') return <Text className="text-sm" style={{ color: dark ? '#e3e2e0' : '#37352f' }}>{val ? dateLabel(String(val).split('/')[0]) : '—'}</Text>;
    if (prop.type === 'checkbox') return <Text className="text-sm">{val ? '☑' : '☐'}</Text>;
    return <Text className="text-sm" style={{ color: dark ? '#e3e2e0' : '#37352f' }} numberOfLines={2}>{formatPropForRow(doc, row, prop) || '—'}</Text>;
  }

  const border = dark ? '#333' : '#e9e9e7';
  const fg = dark ? '#e3e2e0' : '#37352f';

  function renderTable() {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View>
          <View className="flex-row" style={{ borderWidth: 0.5, borderColor: border, backgroundColor: dark ? '#262626' : '#f7f7f5' }}>
            {visibleProps.map((pr) => (
              <View key={pr.id} style={{ width: pr.id === 'title' ? 190 : 130, paddingHorizontal: 8, paddingVertical: 6 }}>
                <Text className="text-xs font-semibold text-neutral-500">{pr.name}</Text>
              </View>
            ))}
          </View>
          {rows.map((row) => (
            <View key={row.id} className="flex-row" style={{ borderWidth: 0.5, borderColor: border }}>
              {visibleProps.map((pr) => (
                <View key={pr.id} style={{ width: pr.id === 'title' ? 190 : 130, paddingHorizontal: 8, paddingVertical: 8, justifyContent: 'center' }}>
                  {pr.id === 'title' ? (
                    <Pressable onPress={() => onOpenPage(row.id)}><Text className="text-sm font-medium" style={{ color: fg }} numberOfLines={2}><PageIcon icon={row.icon} size={16} emojiSize={15} />{'  '}{row.title || 'Untitled'}</Text></Pressable>
                  ) : cell(row, pr)}
                </View>
              ))}
            </View>
          ))}
          {!rows.length ? <Text className="px-3 py-4 text-sm text-neutral-400">No rows match this view</Text> : null}
        </View>
      </ScrollView>
    );
  }

  function renderBoard() {
    const groupProp = props.find((p) => p.id === active?.group) || props.find((p) => p.type === 'status' || p.type === 'select');
    if (!groupProp) return renderList();
    const groups: { opt: any | null; rows: Page[] }[] = [];
    for (const opt of groupProp.options || []) groups.push({ opt, rows: rows.filter((r) => r.props?.[groupProp.id] === opt.id) });
    groups.push({ opt: null, rows: rows.filter((r) => !r.props?.[groupProp.id]) });
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
        {groups.map((g, gi) => (
          <View key={gi} className="rounded-lg px-2 py-2" style={{ width: 230, backgroundColor: dark ? '#202020' : '#f7f7f5', borderWidth: 0.5, borderColor: border }}>
            <View className="mb-2 flex-row items-center gap-2 px-1">
              {g.opt ? <Pill label={g.opt.name} color={g.opt.color} /> : <Text className="text-xs text-neutral-400">No value</Text>}
              <Text className="text-xs text-neutral-400">{g.rows.length}</Text>
            </View>
            {g.rows.map((r) => (
              <Pressable key={r.id} onPress={() => onOpenPage(r.id)} className="mb-2 rounded-md border px-3 py-2" style={{ borderColor: border, backgroundColor: dark ? '#191919' : '#ffffff' }}>
                <Text className="text-sm font-medium" style={{ color: fg }}><PageIcon icon={r.icon} size={16} emojiSize={15} />{'  '}{r.title || 'Untitled'}</Text>
                <View className="mt-1 gap-1">
                  {visibleProps.filter((p) => p.id !== 'title' && p.id !== groupProp.id).slice(0, 2).map((p) => (
                    <Text key={p.id} className="text-xs text-neutral-500">{p.name}: {formatPropForRow(doc, r, p) || '—'}</Text>
                  ))}
                </View>
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
    );
  }

  function rowSummary(r: Page) {
    return visibleProps.filter((p) => p.id !== 'title').map((p) => formatPropForRow(doc, r, p)).filter(Boolean).join(' · ');
  }

  function renderList() {
    return (
      <View>
        {rows.map((r) => (
          <Pressable key={r.id} onPress={() => onOpenPage(r.id)} className="flex-row items-center gap-2 border-b px-2 py-2.5" style={{ borderColor: border }}>
            <PageIcon icon={r.icon} size={18} emojiSize={16} />
            <View className="flex-1">
              <Text className="text-sm font-medium" style={{ color: fg }} numberOfLines={1}>{r.title || 'Untitled'}</Text>
              <Text className="text-xs text-neutral-500" numberOfLines={1}>{rowSummary(r)}</Text>
            </View>
          </Pressable>
        ))}
        {!rows.length ? <Text className="px-3 py-4 text-sm text-neutral-400">No rows match this view</Text> : null}
      </View>
    );
  }

  function renderGallery() {
    return (
      <View className="flex-row flex-wrap gap-3 py-2">
        {rows.map((r) => (
          <Pressable key={r.id} onPress={() => onOpenPage(r.id)} className="rounded-lg border" style={{ width: '47%', borderColor: border, backgroundColor: dark ? '#202020' : '#ffffff', overflow: 'hidden' }}>
            <View style={{ height: 64, backgroundColor: dark ? '#2f2f2f' : '#e7f3f8', alignItems: 'center', justifyContent: 'center' }}>
              <PageIcon icon={r.icon} size={28} emojiSize={26} />
            </View>
            <View className="px-3 py-2">
              <Text className="text-sm font-medium" style={{ color: fg }} numberOfLines={1}>{r.title || 'Untitled'}</Text>
              <Text className="text-xs text-neutral-500" numberOfLines={1}>{rowSummary(r) || ' '}</Text>
            </View>
          </Pressable>
        ))}
        {!rows.length ? <Text className="text-sm text-neutral-400">No rows match this view</Text> : null}
      </View>
    );
  }

  function renderCalendar() {
    const dateProp = props.find((p) => p.type === 'date' || p.type === 'date_range');
    if (!dateProp) return renderList();
    const byDate = new Map<string, Page[]>();
    for (const r of rows) {
      const k = String(r.props?.[dateProp.id] || 'No date').split('/')[0];
      const arr = byDate.get(k) || [];
      arr.push(r);
      byDate.set(k, arr);
    }
    const keys = [...byDate.keys()].sort();
    return (
      <View>
        {keys.map((k) => (
          <View key={k} className="mb-2">
            <Text className="py-1 text-xs font-semibold uppercase text-neutral-500">{k === 'No date' ? k : dateLabel(k)}</Text>
            {(byDate.get(k) || []).map((r) => (
              <Pressable key={r.id} onPress={() => onOpenPage(r.id)} className="flex-row items-center gap-2 rounded-md px-2 py-1.5" style={{ backgroundColor: dark ? '#202020' : '#f7f7f5' }}>
                <PageIcon icon={r.icon} size={16} emojiSize={15} />
                <Text className="flex-1 text-sm" style={{ color: fg }} numberOfLines={1}>{r.title || 'Untitled'}</Text>
              </Pressable>
            ))}
          </View>
        ))}
        {!rows.length ? <Text className="text-sm text-neutral-400">No rows match this view</Text> : null}
      </View>
    );
  }

  function renderForm() {
    return (
      <View className="gap-2 py-2">
        <TextInput value={formTitle} onChangeText={setFormTitle} placeholder="Title" placeholderTextColor="#a5a49f"
          className="rounded-md border px-3 py-2 text-base" style={{ borderColor: border, color: fg }} />
        {props.filter((p) => p.id !== 'title' && p.type !== 'formula' && p.type !== 'rollup').map((p) => (
          <View key={p.id}>
            <Text className="mb-0.5 text-xs text-neutral-500">{p.name} ({p.type})</Text>
            <TextInput value={formVals[p.id] || ''} onChangeText={(v) => setFormVals((prev) => ({ ...prev, [p.id]: v }))}
              placeholder={p.type === 'date' ? 'YYYY-MM-DD' : p.type === 'number' ? '0' : p.options ? p.options.map((o: any) => o.id).join(' / ') : ''} placeholderTextColor="#a5a49f" keyboardType={p.type === 'number' ? 'numeric' : 'default'}
              className="rounded-md border px-3 py-2 text-base" style={{ borderColor: border, color: fg }} />
          </View>
        ))}
        <Pressable className="items-center rounded-md px-4 py-2.5" style={{ backgroundColor: '#2383e2' }}
          onPress={() => { if (!editable) return; const id = createRow(formTitle, formVals); setFormTitle(''); setFormVals({}); onOpenPage(id); }}>
          <Text className="font-semibold text-white">Add row</Text>
        </Pressable>
      </View>
    );
  }

  function renderTimeline() {
    const dateProp = props.find((pp) => pp.id === active?.date) || props.find((pp) => pp.type === 'date' || pp.type === 'date_range');
    if (!dateProp) return (<View><Text className="px-1 pb-1 text-xs text-neutral-400">No date property — showing as List.</Text>{renderList()}</View>);
    const rangeOf = (r: Page): [number, number] | null => {
      const v = String(r.props?.[dateProp.id] || '').split('/')[0];
      const e = String(r.props?.[dateProp.id] || '').split('/')[1] || v;
      const a = new Date(v + 'T00:00:00').getTime();
      const b = new Date(e + 'T00:00:00').getTime();
      return isNaN(a) ? null : [a, isNaN(b) ? a : b];
    };
    const ranged = rows.map((r) => ({ r, rg: rangeOf(r) })).filter((x) => x.rg);
    const undated = rows.filter((r) => !rangeOf(r));
    if (!ranged.length) return (<View><Text className="px-1 pb-1 text-xs text-neutral-400">No dated rows</Text>{renderList()}</View>);
    const min = Math.min(...ranged.map((x) => x.rg![0]));
    const max = Math.max(...ranged.map((x) => x.rg![1]), min + 86400000);
    const span = Math.max(86400000, max - min);
    const sorted = ranged.slice().sort((a, b) => a.rg![0] - b.rg![0]);
    return (
      <View className="gap-1.5 py-1">
        <Text className="px-1 text-xs text-neutral-400">{dateLabel(new Date(min).toISOString().slice(0, 10))} — {dateLabel(new Date(max).toISOString().slice(0, 10))} · by {dateProp.name}</Text>
        {sorted.map(({ r, rg }) => {
          const left = ((rg![0] - min) / span) * 100;
          const width = Math.max(3, ((rg![1] - rg![0]) / span) * 100);
          return (
            <Pressable key={r.id} onPress={() => onOpenPage(r.id)} className="flex-row items-center gap-2">
              <Text className="text-sm" numberOfLines={1} style={{ width: 130, color: fg }}>{r.title || 'Untitled'}</Text>
              <View className="flex-1" style={{ height: 18, backgroundColor: dark ? '#262626' : '#f1f1ef', borderRadius: 4 }}>
                <View style={{ position: 'absolute', left: `${left}%`, width: `${width}%`, top: 3, height: 12, backgroundColor: '#2383e2', borderRadius: 4 }} />
              </View>
              <Text className="text-xs text-neutral-400" style={{ width: 150 }} numberOfLines={1}>{dateLabel(String(r.props?.[dateProp.id]).split('/')[0])}{String(r.props?.[dateProp.id]).includes('/') ? ' → ' + dateLabel(String(r.props?.[dateProp.id]).split('/')[1]) : ''}</Text>
            </Pressable>
          );
        })}
        {undated.length ? <Text className="px-1 pt-1 text-xs text-neutral-400">No date: {undated.map((r) => r.title || 'Untitled').join(' · ')}</Text> : null}
      </View>
    );
  }

  function renderChart() {
    const groupProp = props.find((pp) => pp.id === active?.group) || props.find((pp) => pp.type === 'status' || pp.type === 'select');
    if (!groupProp) return (<View><Text className="px-1 pb-1 text-xs text-neutral-400">Chart needs a select/status property — showing as List.</Text>{renderList()}</View>);
    const buckets: { label: string; color?: string; n: number }[] = [];
    for (const o of groupProp.options || []) buckets.push({ label: o.name, color: o.color, n: rows.filter((r) => r.props?.[groupProp.id] === o.id).length });
    buckets.push({ label: 'No value', n: rows.filter((r) => !r.props?.[groupProp.id]).length });
    const maxN = Math.max(1, ...buckets.map((b) => b.n));
    return (
      <View className="gap-2 py-2">
        <Text className="px-1 text-xs text-neutral-400">Count by {groupProp.name} · {rows.length} rows</Text>
        {buckets.map((b, i) => (
          <View key={i} className="flex-row items-center gap-2">
            <Text className="text-sm" numberOfLines={1} style={{ width: 130, color: fg }}>{b.label}</Text>
            <View className="flex-1" style={{ height: 18, backgroundColor: dark ? '#262626' : '#f1f1ef', borderRadius: 4 }}>
              <View style={{ width: `${(b.n / maxN) * 100}%`, height: 18, backgroundColor: b.color && OPT_BG[b.color] ? OPT_FG[b.color] : '#2383e2', borderRadius: 4 }} />
            </View>
            <Text className="text-sm font-medium" style={{ width: 36, color: fg, textAlign: 'right' }}>{b.n}</Text>
          </View>
        ))}
      </View>
    );
  }

  function renderFeed() {
    if (!rows.length) return <Text className="px-3 py-4 text-sm text-neutral-400">No rows match this view</Text>;
    return (
      <View className="gap-3 py-2">
        {rows.map((r) => (
          <Pressable key={r.id} onPress={() => onOpenPage(r.id)} className="rounded-lg border px-3 py-3" style={{ borderColor: border, backgroundColor: dark ? '#202020' : '#fbfbfa' }}>
            <View className="flex-row items-center gap-2">
              <PageIcon icon={r.icon} size={20} emojiSize={18} />
              <Text className="flex-1 text-base font-semibold" numberOfLines={1} style={{ color: fg }}>{r.title || 'Untitled'}</Text>
            </View>
            {visibleProps.filter((pp) => pp.id !== 'title').map((pp) => {
              const v = formatPropForRow(doc, r, pp);
              return v ? <Text key={pp.id} className="mt-0.5 text-sm text-neutral-500">{pp.name}: {v}</Text> : null;
            })}
            {(r.blocks || []).slice(0, 3).map((b) => {
              const t = b.type === 'code' ? (b.text || '') : b.type === 'equation' ? (b.tex || '') : '';
              return t ? <Text key={b.id} className="mt-1 text-sm text-neutral-400" numberOfLines={2}>{t}</Text> : null;
            })}
          </Pressable>
        ))}
      </View>
    );
  }

  const vt = active?.type || 'table';
  const fPropObj = props.find((p) => p.id === fProp) || props[0];
  const fOps = FILTER_OPS[opKind(fPropObj?.type || 'text')] || FILTER_OPS.text;

  return (
    <View className="flex-1 py-1">
      <View className="flex-row items-center">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 4 }} style={{ flex: 1 }}>
          {views.map((v: any) => (
            <Pressable key={v.id} onPress={() => setActiveId(v.id)} className="rounded-md px-3 py-1.5" style={{ backgroundColor: activeId === v.id ? (dark ? '#404040' : '#e9e9e7') : 'transparent' }}>
              <Text className="text-sm font-medium" style={{ color: fg }}>{v.name || v.type}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable accessibilityLabel="View settings" onPress={() => setSettingsOpen(true)} className="p-2">
          <SlidersHorizontal size={17} color="#787774" />
        </Pressable>
      </View>
      {vt === 'board' ? renderBoard()
        : vt === 'list' ? renderList()
        : vt === 'gallery' ? renderGallery()
        : vt === 'calendar' ? renderCalendar()
        : vt === 'form' ? renderForm()
        : vt === 'timeline' ? renderTimeline()
        : vt === 'chart' ? renderChart()
        : vt === 'feed' ? renderFeed()
        : (<View>{!['table', 'board', 'list', 'gallery', 'calendar', 'form'].includes(vt) ? <Text className="px-1 pb-1 text-xs text-neutral-400">“{active?.name || vt}” view is not rendered in UniWind yet — showing as Table.</Text> : null}{renderTable()}</View>)}
      {editable && vt !== 'form' ? (
        <Pressable className="mt-2 flex-row items-center gap-1 self-start rounded-md px-3 py-2" style={{ backgroundColor: dark ? '#2f2f2f' : '#f1f1ef' }}
          onPress={() => { const id = createRow('', {}); onOpenPage(id); }}>
          <Plus size={16} color="#2383e2" />
          <Text className="text-sm font-medium" style={{ color: '#2383e2' }}>New row</Text>
        </Pressable>
      ) : null}
      <Text className="mt-1 text-xs text-neutral-400">{rows.length} row{rows.length === 1 ? '' : 's'} · {visibleProps.map((p) => p.name).join(' · ')}</Text>

      <Sheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} title={`View settings — ${active?.name || active?.type}`}>
        <SectionTitle>Properties shown</SectionTitle>
        <View className="flex-row flex-wrap gap-2 px-4 py-1">
          {props.filter((p) => p.id !== 'title').map((p) => (
            <Chip key={p.id} label={p.name} active={!hiddenSet.has(p.id)} onPress={() => {
              const next = new Set(hiddenSet);
              if (next.has(p.id)) next.delete(p.id); else next.add(p.id);
              patchActive({ hidden: [...next] });
            }} />
          ))}
        </View>
        <SectionTitle>Group by (Board)</SectionTitle>
        <View className="flex-row flex-wrap gap-2 px-4 py-1">
          {props.filter((p) => p.type === 'select' || p.type === 'status').map((p) => (
            <Chip key={p.id} label={p.name} active={(active?.group || '') === p.id} onPress={() => patchActive({ group: p.id })} />
          ))}
          {!props.some((p) => p.type === 'select' || p.type === 'status') ? <Text className="px-1 text-sm text-neutral-400">No select/status property</Text> : null}
        </View>
        <SectionTitle>Sort</SectionTitle>
        <View className="flex-row flex-wrap gap-2 px-4 py-1">
          {props.map((p) => {
            const cur = (active?.sorts || []).find((s: any) => s.prop === p.id);
            return (
              <Chip key={p.id} label={p.name + (cur ? (cur.desc ? ' ↓' : ' ↑') : '')} active={!!cur} onPress={() => {
                if (!cur) patchActive({ sorts: [{ prop: p.id, desc: false }] });
                else if (!cur.desc) patchActive({ sorts: [{ prop: p.id, desc: true }] });
                else patchActive({ sorts: [] });
              }} />
            );
          })}
        </View>
        <SectionTitle>Filters</SectionTitle>
        {(active?.filters || []).map((f: any, i: number) => {
          const pr = props.find((x) => x.id === f.prop);
          return (
            <View key={i} className="mx-4 mb-1 flex-row items-center gap-2 rounded-md px-3 py-2" style={{ backgroundColor: dark ? '#2c2c2c' : '#f1f1ef' }}>
              <Text className="flex-1 text-sm" style={{ color: fg }}>{pr?.name || f.prop} · {f.op}{f.value ? ' · ' + f.value : ''}</Text>
              <Pressable accessibilityLabel="Remove filter" onPress={() => patchActive({ filters: (active.filters || []).filter((_: any, j: number) => j !== i) })}><X size={16} color="#e03e3e" /></Pressable>
            </View>
          );
        })}
        <SectionTitle>Add filter</SectionTitle>
        <View className="flex-row flex-wrap gap-2 px-4 py-1">
          {props.filter((p) => p.type !== 'formula' && p.type !== 'rollup').map((p) => (
            <Chip key={p.id} label={p.name} active={fProp === p.id} onPress={() => { setFProp(p.id); setFOp((FILTER_OPS[opKind(p.type)] || ['is'])[0]); }} />
          ))}
        </View>
        <View className="flex-row flex-wrap gap-2 px-4 py-1">
          {fOps.map((o) => <Chip key={o} label={o} active={fOp === o} onPress={() => setFOp(o)} />)}
        </View>
        {!NO_VALUE_OPS.has(fOp) ? (
          <Field label={fPropObj?.type === 'select' || fPropObj?.type === 'status' ? 'Option id (or g:todo / g:doing / g:done for status groups)' : fPropObj?.type === 'date' ? 'Date YYYY-MM-DD' : 'Value'}
            value={fValue} onChangeText={setFValue} placeholder="" />
        ) : null}
        <PrimaryBtn title="Add filter" onPress={() => {
          if (!fProp) return;
          patchActive({ filters: [...(active?.filters || []), { prop: fProp, op: fOp, value: NO_VALUE_OPS.has(fOp) ? '' : fValue }] });
          setFValue('');
        }} />
        <SectionTitle>Automations — when → then</SectionTitle>
        {automations.map((a: any) => (
          <View key={a.id} className="mx-4 mb-1 flex-row items-center gap-2 rounded-md px-3 py-2" style={{ backgroundColor: dark ? '#2c2c2c' : '#f1f1ef' }}>
            <View className="flex-1">
              <Text className="text-sm" style={{ color: fg }}>{a.name || a.id}{a.off ? ' (off)' : ''}</Text>
              <Text className="text-xs text-neutral-500">When {a.trigger?.type === 'add' ? 'row added' : `edited ${props.find((pp) => pp.id === a.trigger?.prop)?.name || a.trigger?.prop}${a.trigger?.to !== undefined ? ' = ' + a.trigger.to : ''}`} → {(a.actions || []).map((x: any) => `${props.find((pp) => pp.id === x.prop)?.name || x.prop} = ${x.clear ? '∅' : x.now ? 'today' : x.value}`).join(', ')}</Text>
            </View>
            <Chip label={a.off ? 'On' : 'Off'} onPress={() => patchAutomations(automations.map((x: any) => (x.id === a.id ? { ...x, off: !x.off } : x)))} />
            <Chip label="Delete" onPress={() => patchAutomations(automations.filter((x: any) => x.id !== a.id))} />
          </View>
        ))}
        <View className="px-4 py-1">
          <TextInput value={aName} onChangeText={setAName} placeholder="Automation name" placeholderTextColor="#a5a49f" className="rounded-md border px-3 py-2 text-base" style={{ borderColor: border, color: fg }} />
        </View>
        <View className="flex-row flex-wrap gap-2 px-4 py-1">
          <Chip label="Row added" active={aTrigType === 'add'} onPress={() => setATrigType('add')} />
          <Chip label="Property edited…" active={aTrigType === 'edit'} onPress={() => setATrigType('edit')} />
        </View>
        {aTrigType === 'edit' ? (
          <View>
            <View className="flex-row flex-wrap gap-2 px-4 py-1">
              {props.filter((pp) => pp.type !== 'formula' && pp.type !== 'rollup').map((pp) => (
                <Chip key={pp.id} label={pp.name} active={aTrigProp === pp.id} onPress={() => setATrigProp(pp.id)} />
              ))}
            </View>
            <Field label="Only when becomes (option id / true / leave empty = any)" value={aTrigTo} onChangeText={setATrigTo} placeholder="" />
          </View>
        ) : null}
        <Text className="px-4 pt-1 text-xs text-neutral-400">Then set:</Text>
        <View className="flex-row flex-wrap gap-2 px-4 py-1">
          {props.filter((pp) => pp.type !== 'formula' && pp.type !== 'rollup').map((pp) => (
            <Chip key={pp.id} label={pp.name} active={aActProp === pp.id} onPress={() => { setAActProp(pp.id); setAClear(false); }} />
          ))}
          <Chip label="Clear value" active={aClear} onPress={() => setAClear((v) => !v)} />
        </View>
        {!aClear ? <Field label="Value (option id · number · text · date · true/false)" value={aActValue} onChangeText={setAActValue} placeholder="" /> : null}
        <PrimaryBtn title="Add automation" onPress={() => {
          const actProp = props.find((pp) => pp.id === aActProp);
          let action: any;
          if (aClear) action = { prop: aActProp, clear: true };
          else if (actProp?.type === 'date' && aActValue.trim() === 'now') action = { prop: aActProp, now: true };
          else if (actProp?.type === 'multi_select') action = { prop: aActProp, value: aActValue.split(',').map((x) => x.trim()).filter(Boolean) };
          else if (actProp?.type === 'checkbox') action = { prop: aActProp, value: aActValue.trim() === 'true' };
          else if (actProp?.type === 'number') { const n = Number(aActValue); action = isNaN(n) ? null : { prop: aActProp, value: n }; }
          else action = { prop: aActProp, value: aActValue };
          if (!action) return;
          const trigProp = props.find((pp) => pp.id === aTrigProp);
          const trigger: any = aTrigType === 'add' ? { type: 'add' } : { type: 'edit', prop: aTrigProp };
          if (aTrigType === 'edit' && aTrigTo.trim()) {
            trigger.to = trigProp?.type === 'checkbox' ? aTrigTo.trim() === 'true' : aTrigTo.trim();
          }
          patchAutomations([...automations, { id: uid('au'), name: aName.trim() || 'Automation', trigger, actions: [action] }]);
          setAName(''); setAActValue(''); setATrigTo(''); setAClear(false);
        }} />
        <SectionTitle>Views</SectionTitle>
        <View className="flex-row items-center gap-2 px-4 py-1">
          <TextInput value={newViewName} onChangeText={setNewViewName} placeholder="New view name (Table)" placeholderTextColor="#a5a49f"
            className="flex-1 rounded-md border px-3 py-2 text-base" style={{ borderColor: border, color: fg }} />
          <Chip label="+ View" onPress={() => {
            const nv = { id: uid('v'), name: newViewName.trim() || 'Table', type: 'table', sorts: [], filters: [], hidden: [], widths: {} };
            patchViews([...views, nv]);
            setActiveId(nv.id);
            setNewViewName('');
          }} />
          {views.length > 1 ? (
            <Chip label="Delete view" onPress={() => {
              const rest = views.filter((v: any) => v.id !== active?.id);
              patchViews(rest);
              if (rest[0]) setActiveId(rest[0].id);
            }} />
          ) : null}
        </View>
        <View className="px-4 py-2"><Text className="text-xs text-neutral-400">Settings save to this view{onPatchViews ? ' block' : ' database'}. Filters/sorts apply live; hidden props stay in data.</Text></View>
      </Sheet>
    </View>
  );
}
