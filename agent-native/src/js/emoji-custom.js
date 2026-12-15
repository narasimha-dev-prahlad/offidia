// ---- Custom emoji -------------------------------------------------------------------
// Upload a picture and give it a name, and it appears in the icon picker's "custom emoji" section, searchable by name (page and callout icons).
// Model (top of the document, optional): emojis: [{ name, src }]  -- src is 'asset:key' (an image embedded in the file) or an https URL.
// Near settings, so it is not left in undo (quietTouch). Image assets are safe: usedAssets counts this list too, so they are never deleted.
function emojiNameOk(n) { return /^[\p{L}\p{N}_+-]{1,32}$/u.test(n) }
function normalizeEmojis(doc) {
  const seen = new Set(), out = []
  for (const e of Array.isArray(doc.emojis) ? doc.emojis : []) {
    if (!isObj(e)) continue
    const name = str(e.name).trim().toLowerCase(), src = str(e.src)
    if (!emojiNameOk(name) || seen.has(name)) continue
    const ok = src.startsWith('asset:') ? !!doc.assets[src.slice(6)] : isRemote(safeSrc(src))
    if (!ok) continue
    seen.add(name)
    out.push({ name, src })
  }
  if (out.length) doc.emojis = out; else delete doc.emojis
}
const customEmojis = () => (Array.isArray(S.doc.emojis) ? S.doc.emojis : [])
function searchCustomEmoji(q) {
  const k = str(q).trim().toLowerCase().replace(/^:|:$/g, '')
  if (!k) return []
  return customEmojis().filter((e) => e.name.includes(k)).sort((a, b) => (b.name.startsWith(k) - a.name.startsWith(k)) || a.name.localeCompare(b.name))
}
/** The "custom emoji" section of the picker. In edit mode the + button (add new) and right-click menu (rename, delete) apply. */
function customEmojiGrid(list, pick, { add = false } = {}) {
  const edit = S.mode === 'edit'
  const grid = h('div', { class: 'emoji-grid ep-custom' }, list.map((e) => h('button', { title: `:${e.name}:`, dataset: { emoji: e.name }, onclick: () => pick(e.src),
    oncontextmenu: edit ? (ev) => { ev.preventDefault(); customEmojiMenu(e.name, ev.currentTarget.getBoundingClientRect()) } : null }, iconNode(e.src))))
  if (add && edit) grid.append(h('button', { class: 'ep-add', title: tt('Add custom emoji (upload an image and name it)'), onclick: (ev) => addCustomEmoji(ev.currentTarget.getBoundingClientRect()) }, svgIcon('plus')))
  return grid
}
function addCustomEmoji(rect) {
  closeMenu()
  pickImages(async (files) => {
    const f = files && files[0]
    if (!f) return
    const src = await iconToAsset(f)
    const base = str(f.name).replace(/\.[^.]+$/, '').toLowerCase().replace(/[^\p{L}\p{N}_+-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 32)
    promptPop(rect, tt('Emoji name (letters, numbers, _ and -, up to 32 characters, e.g. company-logo)'), base, (v) => saveCustomEmoji(v, src))
  })
}
function saveCustomEmoji(nameRaw, src) {
  const name = str(nameRaw).trim().toLowerCase().replace(/^:|:$/g, '')
  if (!emojiNameOk(name)) { toast(tt('Names can use letters, numbers, _ and -, up to 32 characters.')); return false }
  const list = customEmojis().filter((e) => e.name !== name)
  S.doc.emojis = [...list, { name, src }]
  quietTouch()
  toast(tt('Added custom emoji :{name}:', { name }))
  return true
}
function customEmojiMenu(name, rect) {
  openMenu(rect, [{ section: `:${name}:` },
    { label: tt('Rename'), icon: '✎', action: () => promptPop(rect, tt('New name'), name, (v) => {
      const e = customEmojis().find((x) => x.name === name)
      const nv = str(v).trim().toLowerCase()
      if (!e || nv === name) return
      if (customEmojis().some((x) => x.name === nv)) { toast(tt('A custom emoji with that name already exists.')); return }
      if (saveCustomEmoji(nv, e.src)) { S.doc.emojis = customEmojis().filter((x) => x.name !== name); if (!S.doc.emojis.length) delete S.doc.emojis; quietTouch() }
    }) },
    { label: tt('Delete'), icon: '🗑', danger: true, hint: tt('Icons already using it stay as they are'), action: () => {
      S.doc.emojis = customEmojis().filter((x) => x.name !== name)
      if (!S.doc.emojis.length) delete S.doc.emojis
      quietTouch()
      toast(tt('Deleted :{name}:', { name }))
    } }], { keyboard: true })
}
