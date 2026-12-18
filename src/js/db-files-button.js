// ---- Files and media -----------------------------------------------------------------------
const FILE_MAX = 15 * 1024 * 1024 // Limit for embedding in a file. Larger files become links.
const FILE_IMG_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)(?:[?#].*)?$/i
const SAFE_OPEN = /^(image\/(png|jpeg|gif|webp|avif|bmp)|application\/pdf|text\/plain|audio\/|video\/)/i // Formats that may open directly in a new tab. The rest are downloaded.
function safeFileSrc(v) {
  v = str(v).trim()
  if (!v) return ''
  if (/^[a-z]:[\\/]/i.test(v)) return 'file:///' + v.replace(/\\/g, '/') // C:\… drive letter reads as a scheme: check it first
  const s = schemeOf(v)
  if (s === 'asset') return /^asset:[\w.-]+$/i.test(v) ? v : ''
  if (s === 'http' || s === 'https' || s === 'file') return v
  if (s) return '' // Block javascript:, data: ...
  return v // Relative path (file beside the HTML file)
}
function fileNameOf(src) {
  if (src.startsWith('asset:')) return tt('File')
  try { return decodeURIComponent(src.split(/[?#]/)[0].split(/[\\/]/).filter(Boolean).pop() || src) } catch { return src }
}
function normFiles(v) {
  return (Array.isArray(v) ? v : []).filter(isObj).map((f) => {
    const src = safeFileSrc(f.src)
    if (!src) return null
    const o = { name: str(f.name).trim() || fileNameOf(src), src }
    if (str(f.type)) o.type = f.type.slice(0, 100)
    if (Number.isFinite(f.size) && f.size >= 0) o.size = f.size
    return o
  }).filter(Boolean)
}
const fileList = (row, p) => normFiles(row.props && row.props[p.id])
const fileHref = (f) => resolveSrc(f.src)
const isImageFile = (f) => /^image\//i.test(f.type || '') || FILE_IMG_EXT.test(f.src) || FILE_IMG_EXT.test(f.name) || /^data:image\//i.test(f.src.startsWith('asset:') ? fileHref(f) : '')
const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : n >= 1024 ? Math.round(n / 1024) + 'KB' : n + 'B')
/** Address of the first image, for a gallery card preview */
const firstFileImage = (row, p) => { const f = fileList(row, p).find(isImageFile); return f ? fileHref(f) : '' }
/** One file drawn in a cell: thumbnail for images, label for the rest. In view mode clicking opens it (in edit mode the cell edit popover opens). */
function fileChip(f) {
  const href = fileHref(f), img = isImageFile(f) && href
  const el = h('span', { class: 'db-file' + (img ? ' img' : ''), role: 'button', title: f.name, onclick: (e) => { if (S.mode !== 'edit') { e.stopPropagation(); openFile(f) } } },
    img ? h('img', { src: href, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : [svgIcon('paperclip'), ' ', f.name])
  // An image that cannot be loaded (broken link) becomes a label
  if (img) el.firstChild.addEventListener('error', () => { el.classList.remove('img'); el.replaceChildren(svgIcon('image'), ' ', f.name) })
  return el
}
function showImage(src, name) {
  const back = h('div', { class: 'db-lightbox', 'data-transient': '', title: tt('Click to close'), onclick: () => back.remove() }, h('img', { src, alt: name, referrerpolicy: 'no-referrer' }))
  document.body.append(back)
}
async function openFile(f) {
  const href = fileHref(f)
  if (!href) { toast(tt('File not found')); return }
  if (isImageFile(f)) return showImage(href, f.name)
  if (!f.src.startsWith('asset:')) { window.open(href, '_blank', 'noopener'); return }
  const m = /^data:([^;,]*)/.exec(href)
  if (!m || !SAFE_OPEN.test(m[1])) return downloadFile(f)
  try {
    const url = URL.createObjectURL(await (await fetch(href)).blob())
    window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch { downloadFile(f) }
}
function downloadFile(f) {
  const href = fileHref(f)
  if (!href) { toast(tt('File not found')); return }
  const a = h('a', { href, download: f.name || tt('File'), target: '_blank', rel: 'noopener' })
  document.body.append(a)
  a.click()
  a.remove()
}
function pickAnyFiles(cb) {
  const inp = h('input', { type: 'file', multiple: true })
  inp.addEventListener('change', () => cb(Array.from(inp.files || [])))
  inp.click()
}
/** Embed the chosen files in this HTML file (as assets) and attach them to the row's file property. Photos are stored shrunk, like image blocks. */
/** Embed the chosen files as assets and return them as file value entries (skip files that are too large). */
async function readFileEntries(files) {
  const add = []
  for (const f of files) {
    if (f.size > FILE_MAX) { toast(tt('“{name}” ({size}) is too large and wasn’t added. Files up to {max} can be embedded; add larger files as links.', { name: f.name, size: fmtSize(f.size), max: fmtSize(FILE_MAX) }), 7000); continue }
    try {
      let src
      if (/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(f.type)) src = await fileToAsset(f)
      else { const data = await readAsDataURL(f), key = 'file-' + cyrb53(data).toString(36); if (S.doc.assets[key] || docRoom(data.length)) { S.doc.assets[key] = data; src = 'asset:' + key } }
      if (!src) break // Exceeds what one document can hold (doc-split.js asks about splitting)
      add.push({ name: f.name, src, type: f.type || '', size: f.size })
    } catch { toast(tt('Couldn’t read “{name}”', { name: f.name })) }
  }
  return add
}
async function addFiles(dbId, rowId, propId, files) {
  const add = await readFileEntries(files)
  const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId)
  if (!add.length || !row || !p || p.type !== 'files') return
  commit(() => setPropVal(row, p, [...fileList(row, p), ...add]))
  rebuildPop()
}

// ---- Button ----------------------------------------------------------------------------
const BUTTON_KINDS = { set: tt('Edit property'), open: tt('Open row note'), url: tt('Open URL') }
const BTN_SETTABLE = new Set(['title', 'text', 'number', 'select', 'status', 'multi_select', 'date', 'checkbox', 'url', 'email', 'phone'])
const BTN_CHECK = [['true', tt('Check')], ['false', tt('Uncheck')], ['toggle', tt('Toggle')]]
const BTN_DATE = [['today', tt('Today')], ['now', tt('Now (with time)')], ['clear', tt('Clear')]]
function buttonSetLabel(dbp, s) {
  const t = propById(dbp, s.prop)
  if (!t) return ''
  const v = OPTION_TYPES.has(t.type) ? (optOf(t, s.value) || {}).name || '' : t.type === 'checkbox' ? (BTN_CHECK.find(([k]) => k === s.value) || BTN_CHECK[0])[1]
    : t.type === 'date' ? (BTN_DATE.find(([k]) => k === s.value) || BTN_DATE[0])[1] : s.value
  return `${t.name} → ${v}`
}
function buttonHint(p, dbp) {
  const a = normAction(p.action)
  if (a.kind === 'open') return tt('Open row note')
  if (a.kind === 'url') return tt('Open URL: {url}', { url: a.url })
  return dbp && a.sets.length ? a.sets.map((s) => buttonSetLabel(dbp, s)).filter(Boolean).join('\n') : tt('No action — set one in the property menu')
}
function applyButtonSet(row, t, value) {
  switch (t.type) {
    case 'checkbox': setPropVal(row, t, value === 'toggle' ? !propVal(row, t) : value !== 'false'); break
    case 'date': { const now = new Date(); setPropVal(row, t, value === 'clear' ? null : value === 'now' ? dateStr(now, true) : DATE_RE.test(value) ? value : ymd(now)); break }
    case 'number': { // "5" sets that value, "+1" and "-1" add and subtract, "=-1" sets a negative number
      const s = value.trim(), m = /^([+-])\s*(.+)$/.exec(s), n = parseNum(m ? m[2] : s.replace(/^=/, ''))
      if (n == null) { if (!s) setPropVal(row, t, null); break }
      setPropVal(row, t, m ? +((Number(propVal(row, t)) || 0) + (m[1] === '-' ? -n : n)).toFixed(10) : s.startsWith('=-') ? -Math.abs(n) : n)
      break
    }
    case 'select': case 'status': setPropVal(row, t, optOf(t, value) ? value : null); break
    case 'multi_select': { const cur = Array.isArray(propVal(row, t)) ? propVal(row, t) : []; if (optOf(t, value) && !cur.includes(value)) setPropVal(row, t, [...cur, value]); break }
    default: setPropVal(row, t, value)
  }
}
function runDbButton(dbId, rowId, propId) {
  const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId)
  if (!row || !p || p.type !== 'button') return
  const a = normAction(p.action)
  if (a.kind === 'open') { if (S.pageId === rowId) go(rowId); else openRow(rowId, { dbId, viewId: '' }); return } // To the view's "page open" default (side pane)
  if (a.kind === 'url') { // {{property name}} is replaced with this row's value
    const whole = /^\s*\{\{[^{}]+\}\}\s*$/.test(a.url)
    const url = safeHref(a.url.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, name) => { const x = dbp.db.props.find((q) => q.name === name); return x ? (whole ? valText(row, x) : encodeURIComponent(valText(row, x))) : m }))
    if (!url || /[{}]/.test(url)) { toast(tt('This URL can’t be opened. Check the button’s URL in the property menu.')); return }
    window.open(url, '_blank', 'noopener')
    return
  }
  if (S.mode !== 'edit') { toast(tt('Buttons that change values only work in edit mode')); return }
  if (rowId === S.pageId && pageLocked()) { toast(tt('This note is locked. Unlock it to change values')); return }
  if (!a.sets.length) { toast(tt('This button has no actions. Set them in the property menu.')); return }
  dbCommit(() => { for (const s of a.sets) { const t = propById(dbp, s.prop); if (t && BTN_SETTABLE.has(t.type)) applyButtonSet(row, t, s.value) } })
}

