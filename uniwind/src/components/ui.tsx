import React from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useStore } from '../store';

export function useDark(): boolean { return useStore().dark; }

export function IconBtn({ label, onPress, children, danger }: { label: string; onPress: () => void; children: React.ReactNode; danger?: boolean }) {
  const dark = useDark();
  return (
    <Pressable
      accessibilityLabel={label}
      onPress={onPress}
      className="items-center justify-center rounded-md"
      style={({ pressed }) => [{ width: 36, height: 36, opacity: pressed ? 0.55 : 1, backgroundColor: pressed ? (dark ? '#2f2f2f' : '#efefed') : 'transparent' }]}
    >{children}</Pressable>
  );
}

export function RowItem({ title, sub, danger, onPress, right }: { title: string; sub?: string; danger?: boolean; onPress?: () => void; right?: React.ReactNode }) {
  const dark = useDark();
  return (
    <Pressable onPress={onPress} className="flex-row items-center gap-3 px-4 py-3" style={({ pressed }) => ({ backgroundColor: pressed ? (dark ? '#2c2c2c' : '#f1f1ef') : 'transparent' })}>
      <View className="flex-1">
        <Text className={danger ? 'text-base text-red-600' : dark ? 'text-base text-neutral-100' : 'text-base text-neutral-800'} numberOfLines={1}>{title}</Text>
        {sub ? <Text className="text-xs text-neutral-500" numberOfLines={2}>{sub}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const dark = useDark();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable className="flex-1" style={{ backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={onClose} />
      <View
        className={dark ? 'bg-neutral-900' : 'bg-white'}
        style={{ maxHeight: '88%', borderTopLeftRadius: 16, borderTopRightRadius: 16, position: 'absolute', left: 0, right: 0, bottom: 0 }}
      >
        <View className="flex-row items-center justify-between px-4 pt-3 pb-1">
          <Text className={dark ? 'text-lg font-semibold text-neutral-100' : 'text-lg font-semibold text-neutral-900'}>{title}</Text>
          <Pressable onPress={onClose} accessibilityLabel="Close" className="px-2 py-1">
            <Text className={dark ? 'text-base text-neutral-300' : 'text-base text-neutral-600'}>✕</Text>
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 28 }}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

export function Field({ label, value, onChangeText, placeholder, secure, multiline, keyboardType }: {
  label: string; value: string; onChangeText: (v: string) => void; placeholder?: string; secure?: boolean; multiline?: boolean; keyboardType?: any;
}) {
  const dark = useDark();
  return (
    <View className="px-4 py-2">
      <Text className="mb-1 text-xs font-medium uppercase text-neutral-500">{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#a5a49f"
        secureTextEntry={secure}
        multiline={multiline}
        keyboardType={keyboardType}
        autoCapitalize="none"
        autoCorrect={false}
        className={dark ? 'rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-base text-neutral-100' : 'rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base text-neutral-900'}
      />
    </View>
  );
}

export function PrimaryBtn({ title, onPress, danger }: { title: string; onPress: () => void; danger?: boolean }) {
  const dark = useDark();
  return (
    <Pressable onPress={onPress} className={danger ? 'mx-4 my-2 items-center rounded-lg bg-red-600 px-4 py-3' : 'mx-4 my-2 items-center rounded-lg px-4 py-3'} style={({ pressed }) => ({ backgroundColor: danger ? (pressed ? '#b91c1c' : '#dc2626') : pressed ? '#1a6fc4' : '#2383e2', opacity: pressed ? 0.85 : 1 })}>
      <Text className="text-base font-semibold text-white">{title}</Text>
    </Pressable>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  const dark = useDark();
  return (
    <Pressable onPress={onPress} className="rounded-full px-3 py-1.5" style={{ backgroundColor: active ? '#2383e2' : dark ? '#2f2f2f' : '#f1f1ef' }}>
      <Text className="text-sm" style={{ color: active ? '#fff' : dark ? '#e5e5e5' : '#37352f' }}>{label}</Text>
    </Pressable>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text className="px-4 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-neutral-500">{children}</Text>;
}

export function EmptyNote({ text }: { text: string }) {
  return (
    <View className="items-center px-6 py-10">
      <Text className="text-center text-base text-neutral-500">{text}</Text>
    </View>
  );
}

const RM_OFFSETS = ['0', '15m', '1h', '12h', '1d', '1w'];
export function RemindEditor({ value, onChange }: { value: { date: string; rm: string } | null; onChange: (v: { date: string; rm: string } | null) => void }) {
  const [dateText, setDateText] = React.useState(value?.date || '');
  React.useEffect(() => { setDateText(value?.date || ''); }, [value?.date]);
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const plus1h = new Date(Date.now() + 3600000).toISOString().slice(0, 16);
  return (
    <View>
      <View className="flex-row flex-wrap gap-2 px-4 py-2">
        <Chip label="Today 09:00" onPress={() => { const d = today + 'T09:00'; setDateText(d); onChange({ date: d, rm: value?.rm || '0' }); }} />
        <Chip label="Tomorrow 09:00" onPress={() => { const d = tomorrow + 'T09:00'; setDateText(d); onChange({ date: d, rm: value?.rm || '0' }); }} />
        <Chip label="In 1 hour" onPress={() => { setDateText(plus1h); onChange({ date: plus1h, rm: '0' }); }} />
        {value ? <Chip label="Remove reminder" onPress={() => { setDateText(''); onChange(null); }} /> : null}
      </View>
      <Field label="Date · YYYY-MM-DD or YYYY-MM-DDTHH:MM" value={dateText} placeholder="2026-12-25 or 2026-12-25T09:00"
        onChangeText={(v) => { setDateText(v); if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v.trim())) onChange({ date: v.trim(), rm: value?.rm || '0' }); }} />
      <View className="flex-row flex-wrap items-center gap-2 px-4 py-1">
        <Text className="text-sm text-neutral-500">Remind before:</Text>
        {RM_OFFSETS.map((o) => (
          <Chip key={o} label={o === '0' ? 'At time' : o} active={(value?.rm || '0') === o}
            onPress={() => { const d = dateText.trim() || value?.date; if (d) onChange({ date: d, rm: o }); }} />
        ))}
      </View>
    </View>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const dark = useDark();
  return (
    <View className="flex-row rounded-lg p-1" style={{ backgroundColor: dark ? '#2f2f2f' : '#f1f1ef' }}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} className="flex-1 items-center rounded-md px-2 py-1.5" style={{ backgroundColor: value === o.value ? (dark ? '#404040' : '#ffffff') : 'transparent' }}>
          <Text className="text-sm font-medium" style={{ color: value === o.value ? (dark ? '#fff' : '#37352f') : '#787774' }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
