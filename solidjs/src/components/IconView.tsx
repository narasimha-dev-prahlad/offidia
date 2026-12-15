import { Show, createEffect, createSignal, onCleanup } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import Star from 'lucide-solid/icons/star'
import Heart from 'lucide-solid/icons/heart'
import House from 'lucide-solid/icons/house'
import Search from 'lucide-solid/icons/search'
import Settings from 'lucide-solid/icons/settings'
import User from 'lucide-solid/icons/user'
import Users from 'lucide-solid/icons/users'
import Calendar from 'lucide-solid/icons/calendar'
import Clock from 'lucide-solid/icons/clock'
import Check from 'lucide-solid/icons/check'
import X from 'lucide-solid/icons/x'
import Plus from 'lucide-solid/icons/plus'
import Trash from 'lucide-solid/icons/trash'
import Download from 'lucide-solid/icons/download'
import Upload from 'lucide-solid/icons/upload'
import FileText from 'lucide-solid/icons/file-text'
import Folder from 'lucide-solid/icons/folder'
import ImageIcon from 'lucide-solid/icons/image'
import Link from 'lucide-solid/icons/link'
import Lock from 'lucide-solid/icons/lock'
import Bell from 'lucide-solid/icons/bell'
import Bookmark from 'lucide-solid/icons/bookmark'
import Tag from 'lucide-solid/icons/tag'
import Flag from 'lucide-solid/icons/flag'
import Zap from 'lucide-solid/icons/zap'
import Globe from 'lucide-solid/icons/globe'
import Mail from 'lucide-solid/icons/mail'
import Phone from 'lucide-solid/icons/phone'
import MapPin from 'lucide-solid/icons/map-pin'
import Briefcase from 'lucide-solid/icons/briefcase'
import GraduationCap from 'lucide-solid/icons/graduation-cap'
import BookOpen from 'lucide-solid/icons/book-open'
import Coffee from 'lucide-solid/icons/coffee'
import Lightbulb from 'lucide-solid/icons/lightbulb'
import Target from 'lucide-solid/icons/target'
import TrendingUp from 'lucide-solid/icons/trending-up'
import ChartPie from 'lucide-solid/icons/chart-pie'
import ChartColumn from 'lucide-solid/icons/chart-column'
import Pencil from 'lucide-solid/icons/pencil'
import Eye from 'lucide-solid/icons/eye'
import MessageCircle from 'lucide-solid/icons/message-circle'
import Sparkles from 'lucide-solid/icons/sparkles'

const LUCIDE: Record<string, any> = {
  star: Star, heart: Heart, home: House, house: House, search: Search, settings: Settings, user: User, users: Users,
  calendar: Calendar, clock: Clock, check: Check, x: X, plus: Plus, 'trash-2': Trash, trash: Trash,
  download: Download, upload: Upload, 'file-text': FileText, folder: Folder, image: ImageIcon, link: Link,
  lock: Lock, bell: Bell, bookmark: Bookmark, tag: Tag, flag: Flag, zap: Zap, globe: Globe, mail: Mail,
  phone: Phone, 'map-pin': MapPin, briefcase: Briefcase, 'graduation-cap': GraduationCap, 'book-open': BookOpen,
  coffee: Coffee, lightbulb: Lightbulb, target: Target, 'trending-up': TrendingUp, 'chart-pie': ChartPie,
  'pie-chart': ChartPie, 'chart-column': ChartColumn, 'bar-chart': ChartColumn, 'bar-chart-3': ChartColumn,
  pencil: Pencil, eye: Eye, 'message-circle': MessageCircle, sparkles: Sparkles,
}
const LUCIDE_COLORS: Record<string, string> = {
  red: '#d3382c', blue: '#2383e2', green: '#448361', yellow: '#cb6c1d', orange: '#d9730d',
  purple: '#6940a5', pink: '#ad1a72', brown: '#9b6b4a', gray: '#787774',
}
function lucideOf(icon: string): any {
  return icon.startsWith('icon:') ? LUCIDE[icon.slice(5).split(':')[0]] : undefined
}
const lazyLucide = import.meta.glob('/node_modules/lucide-solid/dist/esm/icons/*.mjs')
function lucideColor(icon: string): string | undefined {
  if (!icon.startsWith('icon:')) return undefined
  return LUCIDE_COLORS[icon.slice(5).split(':')[1] || '']
}
import { doc, resolveAsset } from '../store'

/** Page / workspace / callout icon: emoji text, asset image, custom emoji, or line-icon fallback. */
export default function IconView(props: { icon?: string }) {
  const [dynComp, setDynComp] = createSignal<any>(null)
  createEffect(() => {
    const ic = props.icon || ''
    setDynComp(null)
    if (!ic.startsWith('icon:') || lucideOf(ic)) return
    const name = ic.slice(5).split(':')[0]
    if (!/^[a-z0-9-]+$/.test(name)) return
    const loader = lazyLucide[`/node_modules/lucide-solid/dist/esm/icons/${name}.mjs`]
    if (!loader) return
    let live = true
    onCleanup(() => { live = false })
    loader().then((m: any) => { if (live && m?.default) setDynComp(() => m.default) }).catch(() => {})
  })
  const custom = () => doc.emojis?.find((e) => e.name === props.icon)
  const assetSrc = () => {
    const i = props.icon
    if (!i) return undefined
    if (i.startsWith('asset:')) return resolveAsset(i)
    const c = custom()
    if (c) return resolveAsset(c.src) ?? c.src
    return undefined
  }
  return (
    <Show
      when={props.icon}
      fallback={null}
    >
      <Show when={assetSrc()} fallback={
        <Show when={lucideOf(props.icon!)} fallback={
        <Show when={dynComp()} fallback={
        <Show when={looksLikeEmoji(props.icon!)} fallback={<span title={props.icon!.startsWith('icon:') ? props.icon!.slice(5).split(':')[0] : undefined}>{label(props.icon!)}</span>}>
          <img
            class="emo"
            src={twemojiUrl(props.icon!)}
            alt={props.icon!}
            loading="lazy"
            onError={(e) => { const img = e.currentTarget; img.replaceWith(document.createTextNode(props.icon!)) }}
          />
        </Show>
        }>
          {(c) => <Dynamic component={c()} style="width:1em;height:1em;vertical-align:-0.12em" color={lucideColor(props.icon!)} />}
        </Show>
        }>
          {(c) => <Dynamic component={c()} style="width:1em;height:1em;vertical-align:-0.12em" color={lucideColor(props.icon!)} />}
        </Show>
      }>
        {(src) => <img class="icon-img" src={src()} alt="" style="width:1em;height:1em;object-fit:contain;vertical-align:-0.12em" />}
      </Show>
    </Show>
  )
}

function label(icon: string): string {
  if (icon.startsWith('icon:')) return '✦' // line-icon packs are phase 2; keep a visible mark
  if (icon.startsWith('asset:')) return '▦' // missing asset data
  return icon
}


function looksLikeEmoji(icon: string): boolean {
  return /[\u{1F000}-\u{1FAFF}\u{200D}\u{FE0F}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{203C}\u{2049}\u{20E3}]/u.test(icon) && !/[A-Za-z]{2,}/.test(icon)
}

function twemojiUrl(icon: string): string {
  const cp = Array.from(icon).map((c) => (c.codePointAt(0) || 0).toString(16)).filter((x) => x !== 'fe0f').join('-')
  return 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/' + cp + '.png'
}
