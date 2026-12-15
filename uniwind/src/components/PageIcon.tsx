import React, { useMemo } from 'react';
import { Image as RNImage, Text } from 'react-native';
import * as LucideIcons from 'lucide-react-native';
import { useStore } from '../store';

const COLOR_FG: Record<string, string> = {
  red: '#d44c47', blue: '#337ea9', green: '#448361', yellow: '#cb912f', orange: '#d9730d',
  purple: '#9065b0', pink: '#c14c8a', brown: '#9f6b53', gray: '#787774', default: '#787774',
};

let pascalMap: Map<string, any> | null = null;
function lucideByName(name: string): any {
  if (!pascalMap) {
    pascalMap = new Map();
    for (const [k, v] of Object.entries(LucideIcons as any)) {
      pascalMap.set(k.toLowerCase(), v);
    }
  }
  const pascal = name.split('-').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join('');
  return pascalMap.get(pascal.toLowerCase()) || pascalMap.get(name.toLowerCase().replace(/-/g, ''));
}

/** Page/callout icon in desktop formats: emoji · 'icon:name[:color]' · 'asset:key' · URL. */
export function PageIcon({ icon, size = 18, emojiSize }: { icon?: string | null; size?: number; emojiSize?: number }) {
  const store = useStore();
  const assetUrl = store.assetUrl;
  const uri = useMemo(() => (icon && !String(icon).startsWith('icon:') ? assetUrl(String(icon)) : undefined), [icon, assetUrl]);
  if (!icon || typeof icon !== 'string') {
    return <Text style={{ fontSize: emojiSize ?? size }}>📄</Text>;
  }
  if (icon.startsWith('icon:')) {
    const rest = icon.slice(5);
    const [name, colorName] = rest.split(':');
    const Comp = lucideByName((name || '').trim());
    if (Comp) return <Comp size={size} color={COLOR_FG[colorName || ''] || COLOR_FG.default} />;
    return <Text style={{ fontSize: emojiSize ?? size }}>📄</Text>;
  }
  if (icon.startsWith('asset:') || /^https?:|^data:/.test(icon)) {
    if (uri) return <RNImage source={{ uri }} style={{ width: size, height: size, borderRadius: 4 }} resizeMode="cover" />;
    return <Text style={{ fontSize: emojiSize ?? size }}>📄</Text>;
  }
  return <Text style={{ fontSize: emojiSize ?? size }}>{icon}</Text>;
}
