import { Show } from 'solid-js'
import { doc, resolveAsset } from '../store'

/** Page / workspace / callout icon: emoji text, asset image, custom emoji, or line-icon fallback. */
export default function IconView(props: { icon?: string }) {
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
      <Show when={assetSrc()} fallback={<span title={props.icon!.startsWith('icon:') ? props.icon!.slice(5).split(':')[0] : undefined}>{label(props.icon!)}</span>}>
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
