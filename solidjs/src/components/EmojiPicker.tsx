import { For, Show } from 'solid-js'
import { doc, resolveAsset } from '../store'

const EMOJIS = ['📒','📝','👋','🚀','💡','🎨','🧩','📋','👥','📚','🔥','⭐','❤️','✅','🎯','🏠','💼','📄','🗂️','⌨️','🧪','🎉','🌱','🐞','📈','🖼️','💻','📱','🎵','✏️','🧭','🔗','📎','🕐','🔴','🟢','🟡','🔵','⚪','🟣','🟠','📌','🔖','💬','👤','🏷️','🧲','🛠️','🎨','🌍']

export default function EmojiPicker(props: { onPick: (e: string) => void; onRemove?: () => void }) {
  return (
    <div class="solid-emoji-picker" role="dialog" aria-label="Pick an icon">
      <div class="solid-emoji-grid">
        <For each={EMOJIS}>
          {(e) => (
            <button type="button" class="solid-emoji-btn" onClick={() => props.onPick(e)}>{e}</button>
          )}
        </For>
        <For each={doc.emojis ?? []}>
          {(em) => {
            const src = resolveAsset(em.src)
            return src ? (
              <button type="button" class="solid-emoji-btn" title={em.name} onClick={() => props.onPick(em.src)}>
                <img src={src} alt={em.name} style="width:22px;height:22px;object-fit:contain" />
              </button>
            ) : null
          }}
        </For>
      </div>
      <Show when={props.onRemove}>
        <button type="button" class="solid-emoji-remove" onClick={() => props.onRemove!()}>Remove icon</button>
      </Show>
    </div>
  )
}
