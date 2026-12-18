// ---- Media: bookmarks, video·audio·file·PDF, embeds -------------------------------
// Model: bookmark {url,title,desc,thumb,caption} · embed {url,height?,caption}
//       video|audio|file|pdf {src,name,size?,caption} (pdf also height?)
// src is one of 'asset:<key>' (embedded in this file) like images · http(s) address · relative path (file beside HTML file).
const MEDIA_META = {
  bookmark: { icon: '🔖', label: tt('Web bookmark'), add: tt('Add a web bookmark — click to enter a URL') },
  video: { icon: '🎬', label: tt('Video'), add: tt('Add a video — click to choose a file or enter a URL'), accept: 'video/*' },
  audio: { icon: '🎵', label: tt('Audio'), add: tt('Add audio — click to choose a file or enter a URL'), accept: 'audio/*' },
  file: { icon: '📎', label: tt('File'), add: tt('Add a file — click to choose a file or enter a URL'), accept: '' },
  pdf: { icon: '📄', label: 'PDF', add: tt('Add a PDF — click to choose a file or enter a URL'), accept: 'application/pdf,.pdf' },
  embed: { icon: '🌐', label: tt('Embed'), add: tt('Add an embed — click to enter a URL (YouTube · Vimeo · Figma · Google Maps · CodePen …)') },
}
const MEDIA_KEYS = ['url', 'title', 'desc', 'thumb', 'name', 'size', 'height']
const MEDIA_WARN = 5 * 1024 * 1024 // Larger than this: ask embed-or-link
const MEDIA_MAX = 100 * 1024 * 1024 // Larger than this: do not embed (link only)
const isLinkMedia = (t) => t === 'bookmark' || t === 'embed'
const clampHeight = (n) => Math.max(120, Math.min(2000, Math.round(n)))

/** data: addresses embeddable as assets. Images as before, others base64 only. */
function validAssetData(v) {
  return /^data:image\//i.test(v) || /^data:[\w.+-]+\/[\w.+-]+[;,]/i.test(v) // Database file properties embed any format
}
/** Bookmark · embed addresses: http(s) only. */
function httpUrl(v) {
  v = str(v).trim()
  if (!/^https?:\/\/[^\s<>"']+$/i.test(v)) return ''
  try { return new URL(v).href ? v : '' } catch { return '' }
}
/** User-typed address → http(s) address. If bare, prefix https:// to example.com/… shapes. */
function toHttpUrl(v, bare = true) {
  v = str(v).trim()
  if (/^https?:\/\//i.test(v)) return httpUrl(v)
  if (bare ? /^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(v) : /^www\.[\w-]+\.[\w-]+/i.test(v)) return httpUrl('https://' + v)
  return ''
}
/** File block src: asset · http(s) · relative path. Other schemes (javascript:, data:, file: …) discarded. */
function mediaSrc(v) {
  v = str(v).trim()
  const s = schemeOf(v)
  if (s === 'asset') return v
  if (s === 'http' || s === 'https') return httpUrl(v)
  if (s || v.startsWith('//') || /[<>"\n]/.test(v)) return ''
  return v
}
function mediaDefaults(b, type) {
  if (type === 'bookmark') { b.url = ''; b.title = ''; b.desc = ''; b.thumb = '' }
  else if (type === 'embed') b.url = ''
  else { b.src = ''; b.name = '' }
  b.caption = ''
}
function normalizeMedia(out, b) {
  const t = out.type
  delete out.html
  out.caption = sanitizeInline(b.caption)
  if (isLinkMedia(t)) {
    out.url = httpUrl(b.url)
    if (t === 'bookmark') {
      out.title = str(b.title).slice(0, 500)
      out.desc = str(b.desc).slice(0, 2000)
      const th = str(b.thumb).trim()
      out.thumb = schemeOf(th) === 'asset' ? th : httpUrl(th)
    }
  } else {
    out.src = mediaSrc(b.src)
    out.name = str(b.name)
    const size = Number(b.size)
    if (size > 0) out.size = Math.round(size); else delete out.size
    const tr = str(b.transcript).trim()
    if (tr) out.transcript = tr.slice(0, 200000); else delete out.transcript
  }
  if (t === 'embed' || t === 'pdf') {
    const hh = Number(b.height)
    if (hh > 0) out.height = clampHeight(hh); else delete out.height
  }
}
function fmtBytes(n) {
  if (!(n > 0)) return ''
  const u = ['B', 'KB', 'MB', 'GB']
  let i = 0
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++ }
  return (i && n < 10 ? n.toFixed(1) : Math.round(n)) + ' ' + u[i]
}
function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }
function nameOfUrl(src) {
  const last = str(src).split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop() || ''
  try { return decodeURIComponent(last) } catch { return last }
}
function mediaTypeOfFile(f) {
  if (/^video\//.test(f.type)) return 'video'
  if (/^audio\//.test(f.type)) return 'audio'
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')) return 'pdf'
  return 'file'
}
function mediaTypeOfUrl(url) {
  const ext = (nameOfUrl(url).match(/\.(\w+)$/) || [])[1]
  if (!ext) return null
  if (/^(mp4|webm|ogv|mov|m4v)$/i.test(ext)) return 'video'
  if (/^(mp3|wav|ogg|oga|m4a|aac|flac|opus)$/i.test(ext)) return 'audio'
  return /^pdf$/i.test(ext) ? 'pdf' : null
}
function fileIcon(name, type) {
  const ext = ((name || '').match(/\.(\w+)$/) || [])[1] || ''
  if (type === 'pdf' || /^pdf$/i.test(ext)) return '📄'
  if (type === 'video' || /^(mp4|webm|mov|avi|mkv|m4v)$/i.test(ext)) return '🎬'
  if (type === 'audio' || /^(mp3|wav|ogg|m4a|flac|aac)$/i.test(ext)) return '🎵'
  if (/^(zip|7z|rar|gz|tar|tgz)$/i.test(ext)) return '🗜'
  if (/^(xlsx?|csv|tsv|numbers)$/i.test(ext)) return '📊'
  if (/^(pptx?|key)$/i.test(ext)) return '📽'
  if (/^(docx?|hwpx?|txt|md|rtf|pages)$/i.test(ext)) return '📝'
  if (/^(png|jpe?g|gif|webp|svg|bmp|heic)$/i.test(ext)) return '🖼'
  return '📎'
}
function findBlockAnywhere(id) {
  for (const p of S.doc.pages) for (const b of p.blocks) if (b.id === id) return [p, b]
  return null
}

// -- Assets: file → data: address (saved in document) → blob: address (for screen use) --
/** Embed one file in document (small: at once, large: ask) or leave as same-folder relative path link. null if cancelled. */
async function fileToMedia(file) {
  const name = file.name || tt('File'), size = file.size || 0
  if (size > MEDIA_WARN) {
    const tooBig = size > MEDIA_MAX
    const how = await modal({
      title: tt('Large file'),
      body: h('div', null,
        h('p', null, `‘${name}’ (${fmtBytes(size)})`),
        h('p', null, tooBig ? tt("Files larger than {size} can't be embedded in this HTML file. They can only be linked.", { size: fmtBytes(MEDIA_MAX) })
          : tt('Embedding it makes this HTML file that much larger and slows down saving.')),
        h('p', null, tt('If you link it, only the name is stored in the document and ‘{name}’ is loaded from the same folder as this HTML file. Keep the file in that folder and move them together.', { name }))),
      actions: [{ label: tt('Cancel'), value: null }, !tooBig && { label: tt('Embed in file'), value: 'embed' }, { label: tt('Keep as link'), value: 'link', primary: true }].filter(Boolean),
    })
    if (!how) return null
    if (how === 'link') return { src: encodeURIComponent(name), name, size }
  }
  let data
  try { data = await readAsDataURL(file) } catch { toast(tt("Couldn't read ‘{name}’", { name })); return null }
  if (!validAssetData(data)) data = 'data:application/octet-stream;base64,' + data.slice(data.indexOf(',') + 1)
  const key = 'file-' + cyrb53(data).toString(36)
  if (!S.doc.assets[key] && !docRoom(data.length)) return null // Exceeds 1-doc size (doc-split.js)   
  S.doc.assets[key] = data
  return { src: 'asset:' + key, name, size }
}
const blobUrls = new Map()
/** Asset blob: URL (cached, reused). type pins format (viewer/dl: no mismatch)   */
function assetBlobUrl(key, type) {
  const ck = key + '|' + (type || '')
  const data = assetData(key)
  if (!data) return Promise.resolve('')
  const hit = blobUrls.get(ck)
  if (hit && hit.data === data) return hit.url
  const url = fetch(data).then((r) => r.blob()).catch(() => {
    const bin = atob(data.slice(data.indexOf(',') + 1)), arr = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
    return new Blob([arr], { type: (data.match(/^data:([^;,]+)/) || [])[1] || '' })
  }).then((bl) => URL.createObjectURL(type ? new Blob([bl], { type }) : bl)).catch(() => '')
  blobUrls.set(ck, { data, url })
  return url
}
function pickMediaFile(type, cb) {
  const inp = h('input', { type: 'file', accept: MEDIA_META[type].accept || null })
  inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; if (f) cb(f) })
  inp.click()
}
async function setMediaFile(id, file) {
  const got = await fileToMedia(file)
  const b = blockById(id)
  if (!got || !b || !MEDIA_TYPES.has(b.type) || isLinkMedia(b.type)) return
  commit(() => { Object.assign(b, got); if (!got.size) delete b.size })
}
/** Dropped/pasted files → image or typed blocks     */
async function addMediaFiles(files, afterId) {
  const nbs = []
  for (const f of files) {
    if (f.type.startsWith('image/')) { const src = await fileToAsset(f); if (!src) break; nbs.push(newBlock('image', { src })); continue }
    const got = await fileToMedia(f)
    if (got) nbs.push(newBlock(mediaTypeOfFile(f), got))
  }
  if (!nbs.length) return
  commit(() => {
    const blocks = curPage().blocks
    const anchor = afterId && blockById(afterId)
    if (!anchor) { blocks.push(...nbs); return }
    for (const nb of nbs) setIndent(nb, indentOf(anchor))
    const i = blockIndex(anchor.id)
    // On empty para/file block: fill spot   
    const emptyMedia = MEDIA_TYPES.has(anchor.type) && !isLinkMedia(anchor.type) && !anchor.src
    if ((anchor.type === 'p' && !htmlToText(anchor.html)) || emptyMedia) blocks.splice(i, 1, ...nbs)
    else blocks.splice(i + 1, 0, ...nbs)
  })
}
/** Fetch external file in (site CORS permitting). No undo step       */
async function embedRemoteMedia(id) {
  const hit = findBlockAnywhere(id)
  if (!hit || !isRemote(hit[1].src)) return
  const url = hit[1].src
  toast(tt('Embedding the file in this file…'), 10000)
  let got = null
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (res.ok) {
      const blob = await res.blob()
      if (blob.size > MEDIA_MAX) { toast(tt("Files larger than {size} can't be embedded", { size: fmtBytes(MEDIA_MAX) })); return }
      let data = await readAsDataURL(blob)
      if (!validAssetData(data)) data = 'data:application/octet-stream;base64,' + data.slice(data.indexOf(',') + 1)
      const key = 'file-' + cyrb53(data).toString(36)
      if (!S.doc.assets[key] && !docRoom(data.length)) return
      S.doc.assets[key] = data
      got = { src: 'asset:' + key, size: blob.size }
    }
  } catch { /* Denied/net error */ }
  const now = findBlockAnywhere(id)
  if (!got || !now || now[1].src !== url) { if (!got) toast(tt("Couldn't embed it in this file because the source site doesn't allow it. Download the file, then choose it or drag and drop it."), 7000); return }
  Object.assign(now[1], got)
  if (!now[1].name) now[1].name = nameOfUrl(url)
  touched()
  if (now[0].id === S.pageId) refreshRow(now[1])
  toast(tt('Embedded the file in this file'))
}

// Embed addr→embed addr  
// iframes: http(s) only + sandbox (script/same-origin = site own; unlike file: docs) 
// No top-navigation permission granted               
const EMBED_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation'
const EMBED_ALLOW = 'fullscreen; picture-in-picture; encrypted-media; clipboard-write'
/** 1h2m3s·90→sec       */
function parseStart(v) {
  v = str(v)
  if (/^\d+$/.test(v)) return Number(v)
  const m = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/)
  return m && m[0] ? (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0) : 0
}
/** Pasted iframe code → extract its src     */
function iframeSrcOf(v) {
  v = str(v).trim()
  const m = v.match(/<iframe[^>]*?\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i)
  if (!m) return v
  const d = INERT.createElement('textarea')
  d.innerHTML = m[1] || m[2] || m[3] // Unescape &amp;-likes(textarea:text)    
  const src = d.value.trim()
  return src.startsWith('//') ? 'https:' + src : src
}
/** URL → {kind,label,icon,src,ratio|height,video?,thumb?,note?}. Non-http(s) null. kind link = unembeddable URL.       */
function embedInfo(url) {
  let u
  try { u = new URL(url) } catch { return null }
  if (!/^https?:$/.test(u.protocol)) return null
  const host = u.hostname.toLowerCase().replace(/^www\./, ''), path = u.pathname, q = u.searchParams
  let m
  if (/^(m\.|music\.)?youtube(-nocookie)?\.com$/.test(host) || host === 'youtu.be') {
    const id = host === 'youtu.be' ? path.slice(1).split('/')[0] : q.get('v') || ((m = path.match(/^\/(?:embed|shorts|live|v)\/([\w-]+)/)) ? m[1] : '')
    const list = /^[\w-]+$/.test(q.get('list') || '') ? q.get('list') : ''
    const okId = /^[\w-]{6,20}$/.test(id) && id !== 'videoseries'
    if (okId || list) {
      const p = new URLSearchParams()
      const start = parseStart(q.get('t') || q.get('start'))
      if (start) p.set('start', start)
      if (list) p.set('list', list)
      const qs = p.toString()
      return { kind: 'youtube', label: 'YouTube', icon: '▶', video: true, ratio: '16/9',
        src: `https://www.youtube-nocookie.com/embed/${okId ? id : 'videoseries'}${qs ? '?' + qs : ''}`,
        thumb: okId ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '' }
    }
  }
  if (host === 'vimeo.com' && (m = path.match(/^\/(?:channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d+)(?:\/([0-9a-f]+))?\/?$/i)))
    return { kind: 'vimeo', label: 'Vimeo', icon: '▶', video: true, ratio: '16/9', src: `https://player.vimeo.com/video/${m[1]}${m[2] ? '?h=' + m[2] : ''}` }
  if (host === 'player.vimeo.com' && /^\/video\/\d+/.test(path)) return { kind: 'vimeo', label: 'Vimeo', icon: '▶', video: true, ratio: '16/9', src: u.href }
  if (host === 'figma.com' && /^\/(file|design|proto|board|slides|deck)\//.test(path))
    return { kind: 'figma', label: 'Figma', icon: '🎨', height: 450, src: 'https://www.figma.com/embed?embed_host=offidia&url=' + encodeURIComponent(u.href) }
  if (host === 'figma.com' && path === '/embed') return { kind: 'figma', label: 'Figma', icon: '🎨', height: 450, src: u.href }
  if (/^(maps\.)?google\.[a-z.]{2,6}$/.test(host) && (host.startsWith('maps.') || /^\/maps(\/|$)/.test(path))) {
    const mk = (src) => ({ kind: 'gmaps', label: tt('Google Maps'), icon: '🗺', height: 400, src })
    if (/^\/maps\/embed/.test(path) || q.get('output') === 'embed') return mk(u.href)
    if ((m = path.match(/^\/maps\/d\/(?:u\/\d+\/)?(?:edit|viewer|embed)/)) && q.get('mid')) return mk('https://www.google.com/maps/d/embed?mid=' + encodeURIComponent(q.get('mid')))
    const p = new URLSearchParams()
    const at = path.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?)z)?/)
    let place = (m = path.match(/^\/maps\/(?:place|search)\/([^/@]+)/)) ? m[1] : q.get('q') || q.get('query') || ''
    try { place = decodeURIComponent(place.replace(/\+/g, ' ')) } catch { /* As-is */ }
    if (place) p.set('q', place); else if (at) p.set('q', `${at[1]},${at[2]}`)
    if (at) { p.set('ll', `${at[1]},${at[2]}`); if (at[3]) p.set('z', String(Math.round(Number(at[3])))) }
    if (p.has('q')) { p.set('output', 'embed'); return mk('https://www.google.com/maps?' + p.toString()) }
    return { kind: 'link', label: tt('Google Maps'), icon: '🗺', note: tt("This map URL can't be embedded. Open the place, then use the URL from the address bar or from “Share → Embed a map”.") }
  }
  if (host === 'maps.app.goo.gl' || (host === 'goo.gl' && /^\/maps\//.test(path)))
    return { kind: 'link', label: tt('Google Maps'), icon: '🗺', note: tt("Short map URLs can't be embedded. Open the place, then use the full URL from the address bar or from “Share → Embed a map”.") }
  if (host === 'codepen.io' && (m = path.match(/^\/([\w-]+)\/(?:pen|full|details|embed|pres|debug)\/(?:preview\/)?(\w+)/)))
    return { kind: 'codepen', label: 'CodePen', icon: '✒', height: 420, src: `https://codepen.io/${m[1]}/embed/${m[2]}?default-tab=result` }
  if (host === 'loom.com' && (m = path.match(/^\/(?:share|embed)\/(\w+)/))) return { kind: 'loom', label: 'Loom', icon: '▶', video: true, ratio: '16/9', src: `https://www.loom.com/embed/${m[1]}` }
  if (host === 'open.spotify.com' && (m = path.match(/^\/(?:intl-\w+\/)?(?:embed\/)?(track|album|playlist|episode|show|artist)\/(\w+)/)))
    return { kind: 'spotify', label: 'Spotify', icon: '🎧', height: m[1] === 'track' || m[1] === 'episode' ? 152 : 352, src: `https://open.spotify.com/embed/${m[1]}/${m[2]}` }
  if (host === 'docs.google.com' && (m = path.match(/^\/(document|spreadsheets|presentation)\/d\/(e\/)?([\w-]+)/)))
    return { kind: 'gdocs', label: tt('Google Docs'), icon: '📝', height: 520, src: m[2] ? u.href : `https://docs.google.com/${m[1]}/d/${m[3]}/${m[1] === 'presentation' ? 'embed' : 'preview'}` }
  if (host === 'drive.google.com' && (m = path.match(/^\/file\/d\/([\w-]+)/))) return { kind: 'gdrive', label: tt('Google Drive'), icon: '📁', height: 480, src: `https://drive.google.com/file/d/${m[1]}/preview` }
  if (host === 'codesandbox.io' && (m = path.match(/^\/(?:s|embed)\/([\w-]+)/))) return { kind: 'codesandbox', label: 'CodeSandbox', icon: '📦', height: 480, src: `https://codesandbox.io/embed/${m[1]}` }
  return { kind: 'iframe', label: host, icon: '🌐', height: 480, src: u.href }
}

// Keep live iframe/video/audio nodes    
// List redraws whole per structure change — video resetting prevented
// Pre-redraw: move live nodes to vault (moveBefore keeps state), restore after  
// No moveBefore: recreate fresh    
const mediaKeep = new Map()
let mediaHold = null, mediaSweep = 0
const canMoveNode = typeof Element !== 'undefined' && typeof Element.prototype.moveBefore === 'function'
function mediaStash(root) {
  if (!canMoveNode || !root) return
  for (const n of root.querySelectorAll('[data-keep]')) {
    if (n.classList.contains('md-ph') || !n.isConnected) continue
    if (!mediaHold) { mediaHold = h('div', { hidden: true, 'data-transient': '' }); document.body.append(mediaHold) }
    try { mediaHold.moveBefore(n, null); mediaKeep.set(n.dataset.keep, n) } catch { /* Move fails: new */ }
  }
  if (mediaKeep.size && !mediaSweep) mediaSweep = setTimeout(() => { // Drop stale leftovers            
    mediaSweep = 0
    for (const n of mediaKeep.values()) n.remove()
    mediaKeep.clear()
  }, 0)
}
/** Live-node spot; swapped post-draw (microtask) to kept/new     */
function keepNode(key, make) {
  const ph = h('div', { class: 'md-ph', 'data-keep': key })
  queueMicrotask(() => {
    if (!ph.parentNode) return
    const old = mediaKeep.get(key)
    if (old && ph.isConnected) {
      try { ph.parentNode.moveBefore(old, ph); ph.remove(); mediaKeep.delete(key); return } catch { /* Made below  */ }
    }
    const n = make()
    n.dataset.keep = key
    ph.replaceWith(n)
  })
  return ph
}

// Render   
function renderMedia(el, b, edit, text) {
  const t = b.type, meta = MEDIA_META[t]
  if (!(isLinkMedia(t) ? b.url : b.src)) {
    if (edit) el.append(h('div', { class: 'body add-hint md-add', onclick: () => openMediaDialog(b.id) }, meta.icon + ' ' + meta.add))
    return
  }
  const fig = h('figure', { class: 'md md-t-' + t })
  if (t === 'bookmark') fig.append(bookmarkCard(b))
  else if (t === 'embed') renderEmbed(fig, b, edit)
  else renderMediaFile(fig, b, edit)
  if (edit) fig.append(h('div', { class: 'md-tools' },
    h('button', { type: 'button', onclick: () => openMediaDialog(b.id) }, ico(t === 'bookmark' ? tt('✎ Edit') : isLinkMedia(t) ? tt('✎ URL') : tt('✎ Replace')))))
  if (edit || b.caption) fig.append(text(b.caption, b.id + ':caption', tt('Caption'), 'figcaption'))
  el.append(fig)
}
function bookmarkCard(b) {
  const host = hostOf(b.url)
  let fav = h('span', null, '🔗')
  if (navigator.onLine !== false) {
    try {
      const img = h('img', { src: new URL('/favicon.ico', b.url).href, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })
      img.addEventListener('error', () => img.replaceWith(h('span', null, '🔗')))
      fav = img
    } catch { /* Bad URL     */ }
  }
  const a = h('a', { class: 'bm', href: b.url, target: '_blank', rel: 'noopener noreferrer', draggable: 'false' },
    h('div', { class: 'bm-t' },
      h('div', { class: 'bm-title' }, b.title || host || b.url),
      b.desc ? h('div', { class: 'bm-desc' }, b.desc) : null,
      h('div', { class: 'bm-url' }, fav, h('span', null, b.url))))
  const thumb = resolveSrc(b.thumb)
  if (thumb) {
    const box = h('div', { class: 'bm-img' }, h('img', { src: thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }))
    box.firstChild.addEventListener('error', () => box.remove())
    a.append(box)
  }
  return a
}
/** Link card: unembeddable/offline + print      */
function mediaLinkCard(url, icon, title, note) {
  return h('a', { class: 'md-file', href: url, target: '_blank', rel: 'noopener noreferrer', draggable: 'false' },
    h('span', { class: 'ic' }, icon),
    h('span', { class: 'nm' }, h('b', null, title), h('small', null, note || url)),
    h('span', { class: 'dl' }, ico(tt('↗ Open'))))
}
function resizeHandle(id, frame) {
  return h('div', { class: 'md-resize', title: tt('Drag to resize height'), onmousedown: (e) => startMediaResize(e, id, frame) })
}
function startMediaResize(e, id, frame) {
  if (e.button !== 0 || S.mode !== 'edit') return
  e.preventDefault()
  const y0 = e.clientY, h0 = Math.round(frame.getBoundingClientRect().height)
  let hh = h0
  document.body.classList.add('md-resizing') // Off: block iframe mouse   
  const move = (ev) => {
    hh = clampHeight(h0 + ev.clientY - y0)
    frame.style.aspectRatio = 'auto'
    frame.style.height = hh + 'px'
  }
  const up = () => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
    document.body.classList.remove('md-resizing')
    const b = blockById(id)
    if (b && hh !== h0) commit(() => { b.height = hh }, { render: false })
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
}
function renderEmbed(fig, b, edit) {
  const info = embedInfo(b.url), offline = navigator.onLine === false
  if (!info || info.kind === 'link' || offline) {
    fig.append(mediaLinkCard(b.url, info ? info.icon : '🌐', info ? info.label : tt('Link'),
      offline ? tt("You're offline — the embed will appear once you're connected · {url}", { url: b.url }) : info && info.note))
    return
  }
  const frame = h('div', { class: 'md-frame', style: b.height ? `height:${b.height}px` : info.ratio ? `aspect-ratio:${info.ratio}` : `height:${info.height || 480}px` })
  if (info.kind === 'youtube' && !/^https?:$/.test(location.protocol)) {
    // YouTube: no playback w/o referrer (local file, 153)      
    // Local file: thumbnail card, click→new tab. http(s): player           
    const img = info.thumb ? h('img', { src: info.thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null
    if (img) img.addEventListener('error', () => img.remove())
    frame.append(h('a', { class: 'md-poster', href: b.url, target: '_blank', rel: 'noopener noreferrer', draggable: 'false', title: tt('Open in YouTube') },
      img, h('span', { class: 'play' }, svgIcon('play', 'tri')), h('span', { class: 'note' }, tt('YouTube blocks in-page playback from local files — click to open in a new tab'))))
  } else frame.append(keepNode(`${b.id}|embed|${info.src}`, () => h('iframe', { src: info.src, title: tt('{name} embed', { name: info.label }), sandbox: EMBED_SANDBOX, allow: EMBED_ALLOW,
    allowfullscreen: true, loading: 'lazy', referrerpolicy: 'strict-origin-when-cross-origin' })))
  if (edit) frame.append(resizeHandle(b.id, frame))
  fig.append(frame, h('div', { class: 'md-src' }, h('span', null, info.icon + ' ' + info.label),
    h('a', { href: b.url, target: '_blank', rel: 'noopener noreferrer', draggable: 'false', title: tt('Open original') }, b.url)))
}
function mediaFileCard(b, name) {
  const asset = b.src.startsWith('asset:'), remote = isRemote(b.src)
  const sub = [fmtBytes(b.size), asset ? '' : remote ? hostOf(b.src) : tt('File in the same folder')].filter(Boolean).join(' · ')
  const a = h('a', { class: 'md-file', draggable: 'false', title: asset ? tt('Download') : tt('Open') },
    h('span', { class: 'ic' }, fileIcon(name, b.type)),
    h('span', { class: 'nm' }, h('b', null, name), sub ? h('small', null, sub) : null),
    h('span', { class: 'dl' }, ico(asset ? tt('⬇ Download') : tt('↗ Open'))))
  if (asset) {
    // Download-only: octet-stream pin (no page render)       
    a.setAttribute('download', name)
    assetBlobUrl(b.src.slice(6), 'application/octet-stream').then((u) => { if (u) a.setAttribute('href', u) })
  } else {
    a.setAttribute('href', b.src)
    a.setAttribute('target', '_blank')
    a.setAttribute('rel', 'noopener noreferrer')
  }
  return a
}
// ---- Gemini transcription for audio blocks ---------------------------------------
// Key lives in browser localStorage only (same trust level as AI provider keys), never in the document.
const GEMINI_KEY_LS = 'offidia:gemini-key'
const GEMINI_MAX_BYTES = 12 * 1024 * 1024 // inline base64 budget; larger files: download + transcribe elsewhere
let mdGeminiKeys = null // Memory-fastest cache (Settings and the player both write here); server copy is the durable one
function geminiLocalKeys() {
  try {
    const raw = lsGet(GEMINI_KEY_LS, '')
    if (Array.isArray(raw)) return raw.map((k) => str(k).trim()).filter(Boolean).slice(0, 2)
    const s = str(raw).trim()
    return s ? [s] : []
  } catch { return [] }
}
function geminiKeys() { return mdGeminiKeys || geminiLocalKeys() }
async function geminiEnsureKeys() {
  if (mdGeminiKeys) return mdGeminiKeys
  let keys = geminiLocalKeys()
  if (typeof MONGO !== 'undefined' && MONGO.on && typeof mongoApi === 'function') {
    try {
      const r = await mongoApi('/api/settings/gemini-keys')
      if (r && Array.isArray(r.keys) && r.keys.length) { keys = r.keys.map((k) => str(k).trim()).filter(Boolean).slice(0, 2); mdGeminiKeys = keys; return keys }
    } catch { /* Offline or server storage unconfigured: local fallback */ }
  }
  mdGeminiKeys = keys
  return keys
}
async function geminiSaveKeys(keys) {
  keys = (keys || []).map((k) => str(k).trim()).filter(Boolean).slice(0, 2)
  mdGeminiKeys = keys
  try { lsSet(GEMINI_KEY_LS, keys.length ? JSON.stringify(keys) : null) } catch { /* storage unavailable */ }
  let serverOk = true
  if (typeof MONGO !== 'undefined' && MONGO.on && typeof mongoApi === 'function') {
    try { await mongoApi('/api/settings/gemini-keys', { method: 'PUT', json: { keys } }) } catch { serverOk = false /* local fallback kept; caller surfaces it */ }
  }
  return { keys, serverOk }
}
async function geminiTranscribe(blob, duration) {
  const keys = await geminiEnsureKeys()
  if (!keys.length) throw new Error('no-key')
  const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob) })
  const models = geminiBatchChain(geminiTranscribePref(), duration) // resolved batch model, then other class; 3.5 skipped >3600 s
  let lastErr = 'failed'
  for (let ki = 0; ki < keys.length; ki++) {
    for (const model of models) {
      const label = model + ' key ' + (ki + 1)
      let resp = null
      try {
        resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': keys[ki] },
          body: JSON.stringify({
            contents: [{ parts: [
              { inlineData: { mimeType: blob.type || 'audio/webm', data: b64 } },
              { text: 'Transcribe this audio verbatim in the language spoken. Output only the transcript text: no timestamps, no commentary, no translation. Preserve paragraphs.' },
            ] }],
            generationConfig: { temperature: 0, audioTranscriptionConfig: { mode: 'VERBATIM' } },
          }),
        })
      } catch { lastErr = label + ': network'; continue } // fetch rejection advances the chain (FR-12)
      if (resp.ok) {
        const j = await resp.json().catch(() => null)
        const text = (((j && j.candidates && j.candidates[0] && j.candidates[0].content) || {}).parts || []).map((p) => p.text || '').join('').trim()
        if (text) return text
        lastErr = label + ': empty'
        continue
      }
      lastErr = label + ': http-' + resp.status
      if (resp.status !== 429 && resp.status !== 403) throw new Error(lastErr) // Never advance on 400/other 4xx
    }
  }
  throw new Error(lastErr)
}
async function geminiKeyPrompt() {
  const inp = h('input', { class: 'md-gemini-key', type: 'password', placeholder: tt('Gemini API key'), autocomplete: 'off' })
  const v = await modal({ title: tt('Gemini API key'), body: h('div', { class: 'md-gemini-box' }, h('p', null, tt('Paste a Gemini API key. Stored encrypted on your account, never in the note.')), inp), actions: [{ label: tt('Cancel'), value: null }, { label: tt('Save'), value: 'save', primary: true }] })
  const key = inp.value.trim()
  if (v === 'save' && key) { const cur = await geminiEnsureKeys(); await geminiSaveKeys([key, ...cur.filter((k) => k !== key)].slice(0, 2)) }
}
let mdAudioCtx = null
function mdFmtClock(s) {
  if (!isFinite(s) || s < 0) s = 0
  const sec = Math.floor(s), hh = Math.floor(sec / 3600), mm = Math.floor(sec % 3600 / 60), ss = sec % 60
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`
}
/** Custom audio player: play/pause, seekable waveform, ±10s, speed, download. The native <audio> stays the hidden source. */
function audioPlayerNode(b, asset, key, name, edit) {
  const meta = MEDIA_META.audio, N = 56
  return keepNode(`${b.id}|audio|${b.src}|${cyrb53(b.transcript || '').toString(36)}`, () => {
    const audio = h('audio', { preload: 'metadata' })
    const playBtn = h('button', { class: 'md-audio-play', 'aria-label': tt('Play') }, '▶')
    const wave = h('div', { class: 'md-wave', tabindex: '0', role: 'slider', 'aria-label': tt('Seek'), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0', 'aria-valuetext': '0:00' })
    const bars = []
    for (let i = 0; i < N; i++) { const bar = h('i', { style: 'height:30%' }); bars.push(bar); wave.append(bar) }
    const curEl = h('span', { class: 'md-audio-cur' }, '0:00')
    const durEl = h('span', null, '0:00')
    const nameEl = h('span', { class: 'md-audio-name' }, `${meta.icon} ${name}`)
    const embedBtn = edit && !asset && isRemote(b.src) ? h('button', { class: 'md-audio-btn', onclick: () => embedRemoteMedia(b.id) }, tt('Embed in file')) : null
    const replaceBtn = edit && !asset ? h('button', { class: 'md-audio-btn', onclick: () => pickMediaFile('audio', (f) => setMediaFile(b.id, f)) }, tt('Replace')) : null
    const skipBack = h('button', { class: 'md-audio-btn', 'aria-label': tt('Back 10 seconds') }, '−10s')
    const skipFwd = h('button', { class: 'md-audio-btn', 'aria-label': tt('Forward 10 seconds') }, '+10s')
    const speedBtn = h('button', { class: 'md-audio-btn md-audio-speed', 'aria-label': tt('Playback speed') }, '1×')
    const dl = h('a', { class: 'md-audio-dl' }, '⬇ ' + tt('Download'))
    const tsText = h('div', { class: 'md-audio-ts-text' })
    const transcribeBtn = h('button', { class: 'md-audio-btn md-audio-transcribe' }, tt('Transcribe with Gemini'))
    const editTsBtn = h('button', { class: 'md-audio-btn' }, tt('Edit'))
    const tsBox = h('div', { class: 'md-audio-ts' },
      h('div', { class: 'md-audio-ts-head' }, h('span', { class: 'md-audio-ts-title' }, tt('Transcript')), transcribeBtn, editTsBtn),
      tsText)
    const card = h('div', { class: 'md-audio' },
      h('div', { class: 'md-audio-main' }, playBtn, wave, h('div', { class: 'md-audio-time' }, curEl, ' / ', durEl)),
      h('div', { class: 'md-audio-row' }, nameEl, h('span', { class: 'md-audio-spacer' }), replaceBtn, embedBtn, skipBack, speedBtn, skipFwd, dl),
      tsBox,
      audio)
    const paintHeights = (heights) => bars.forEach((el, i) => { el.style.height = (heights ? heights[i] : 30) + '%' })
    const paintProgress = () => {
      const d = audio.duration, r = isFinite(d) && d > 0 ? audio.currentTime / d : 0
      const done = Math.round(r * N)
      bars.forEach((el, i) => el.classList.toggle('done', i < done))
      curEl.textContent = mdFmtClock(audio.currentTime)
      wave.setAttribute('aria-valuenow', String(Math.round(r * 100)))
      wave.setAttribute('aria-valuetext', `${mdFmtClock(audio.currentTime)} / ${mdFmtClock(d)}`)
    }
    const decodeWave = () => {
      const url = audio.src
      if (!url) return
      try {
        if (!mdAudioCtx) mdAudioCtx = new (window.AudioContext || window.webkitAudioContext)()
        fetch(url).then((r) => r.arrayBuffer()).then((buf) => mdAudioCtx.decodeAudioData(buf)).then((ch) => {
          const data = ch.getChannelData(0), step = Math.max(1, Math.floor(data.length / N)), stride = Math.max(1, Math.floor(step / 64)), peaks = []
          for (let i = 0; i < N; i++) {
            let m = 0
            for (let j = i * step; j < (i + 1) * step && j < data.length; j += stride) { const v = Math.abs(data[j] || 0); if (v > m) m = v }
            peaks.push(m)
          }
          const max = Math.max(...peaks, 0.01)
          paintHeights(peaks.map((p) => Math.max(8, Math.round(p / max * 100))))
          paintProgress()
        }).catch(() => { /* CORS/undecodable: uniform bars still seek */ })
      } catch { /* No AudioContext: uniform bars still seek */ }
    }
    playBtn.addEventListener('click', () => { if (audio.paused) { const p = audio.play(); if (p && p.catch) p.catch(() => {}) } else audio.pause() })
    audio.addEventListener('play', () => { playBtn.textContent = '❚❚'; playBtn.setAttribute('aria-label', tt('Pause')) })
    audio.addEventListener('pause', () => { playBtn.textContent = '▶'; playBtn.setAttribute('aria-label', tt('Play')) })
    audio.addEventListener('timeupdate', paintProgress)
    audio.addEventListener('loadedmetadata', () => { durEl.textContent = mdFmtClock(audio.duration); paintProgress() })
    audio.addEventListener('ended', paintProgress)
    audio.addEventListener('error', () => { nameEl.textContent = `${meta.icon} ${tt("Couldn't load {type}", { type: meta.label })}`; playBtn.disabled = true }) // Card stays: download still works
    const seekRatio = (ratio) => { if (isFinite(audio.duration) && audio.duration > 0) { audio.currentTime = Math.min(1, Math.max(0, ratio)) * audio.duration; paintProgress() } }
    wave.addEventListener('click', (e) => { const rect = wave.getBoundingClientRect(); if (rect.width) seekRatio((e.clientX - rect.left) / rect.width) })
    wave.addEventListener('keydown', (e) => {
      if (!isFinite(audio.duration)) return
      if (e.key === 'ArrowRight') { audio.currentTime = Math.min(audio.duration, audio.currentTime + 5); e.preventDefault() }
      else if (e.key === 'ArrowLeft') { audio.currentTime = Math.max(0, audio.currentTime - 5); e.preventDefault() }
      else if (e.key === 'Home') { audio.currentTime = 0; e.preventDefault() }
      else if (e.key === 'End') { audio.currentTime = audio.duration; e.preventDefault() }
      else return
      paintProgress()
    })
    skipBack.addEventListener('click', () => { if (isFinite(audio.duration)) { audio.currentTime = Math.max(0, audio.currentTime - 10); paintProgress() } })
    skipFwd.addEventListener('click', () => { if (isFinite(audio.duration)) { audio.currentTime = Math.min(audio.duration, audio.currentTime + 10); paintProgress() } })
    const rates = [1, 1.25, 1.5, 2, 0.75]
    let rateIdx = 0
    speedBtn.addEventListener('click', () => { rateIdx = (rateIdx + 1) % rates.length; audio.playbackRate = rates[rateIdx]; speedBtn.textContent = rates[rateIdx] + '×' })
    let tsBusy = false
    const refreshTs = () => {
      const has = !!b.transcript
      tsText.textContent = b.transcript || ''
      tsBox.hidden = !has && !tsBusy
      transcribeBtn.textContent = has ? tt('Retranscribe') : tt('Transcribe with Gemini')
      editTsBtn.hidden = !has
    }
    const runTranscribe = async () => {
      if (tsBusy) return
      tsBusy = true
      transcribeBtn.disabled = true
      tsBox.hidden = false
      tsText.textContent = tt('Transcribing…')
      try {
        if (S.mode !== 'edit') await enterEdit()
        if (!(await geminiEnsureKeys()).length) await geminiKeyPrompt()
        if (!(await geminiEnsureKeys()).length) { tsText.textContent = b.transcript || ''; return }
        const url = asset ? await assetBlobUrl(key, '') : b.src
        const blob = url ? await (await fetch(url)).blob() : null
        if (!blob) throw new Error('fetch')
        if (blob.size > GEMINI_MAX_BYTES) { toast(tt('Audio too large to transcribe here. Download it and transcribe elsewhere.')); tsText.textContent = b.transcript || ''; return }
        const text = await geminiTranscribe(blob, isFinite(audio.duration) ? audio.duration : undefined)
        commit(() => { b.transcript = text })
        toast(tt('Transcript added'))
      } catch (e) { toast(tt('Transcription failed: {reason}', { reason: String((e && e.message) || 'failed').slice(0, 160) })); tsText.textContent = b.transcript || '' }
      finally { tsBusy = false; transcribeBtn.disabled = false; refreshTs() }
    }
    transcribeBtn.addEventListener('click', () => void runTranscribe())
    editTsBtn.addEventListener('click', async () => {
      if (S.mode !== 'edit') await enterEdit()
      const ta = h('textarea', { class: 'md-gemini-textarea' })
      ta.value = b.transcript || ''
      const v = await modal({ title: tt('Edit transcript'), body: h('div', { class: 'md-gemini-box' }, ta), actions: [{ label: tt('Cancel'), value: null }, { label: tt('Save'), value: 'save', primary: true }] })
      if (v === 'save') { const t = ta.value.trim(); commit(() => { if (t) b.transcript = t; else delete b.transcript }); refreshTs() }
    })
    refreshTs()
    if (asset) {
      dl.setAttribute('download', name)
      assetBlobUrl(key, '').then((u) => { if (u) { dl.setAttribute('href', u); audio.src = u; decodeWave() } })
    } else {
      dl.setAttribute('href', b.src); dl.setAttribute('download', name); dl.setAttribute('target', '_blank'); dl.setAttribute('rel', 'noopener noreferrer')
      audio.src = b.src
      audio.addEventListener('loadedmetadata', decodeWave, { once: true })
    }
    return card
  })
}
function renderMediaFile(fig, b, edit) {
  const t = b.type, meta = MEDIA_META[t], asset = b.src.startsWith('asset:'), key = asset ? b.src.slice(6) : '', remote = isRemote(b.src)
  const name = b.name || nameOfUrl(b.src) || meta.label
  const missing = (why) => h('div', { class: 'img-missing' }, `${meta.icon} ${why}`, h('small', null, asset ? name : b.src))
  if (asset && !assetData(key)) { fig.append(missing(tt("The file isn't included in this document"))); return }
  const setSrc = (node, type) => {
    if (asset) assetBlobUrl(key, type).then((u) => { if (u) node.src = u })
    else node.src = b.src
  }
  const keepKey = `${b.id}|${t}|${b.src}`
  if (t === 'audio') {
    fig.append(audioPlayerNode(b, asset, key, name, edit))
  } else if (t === 'video') {
    fig.append(keepNode(keepKey, () => {
      const v = h(t, { controls: true, preload: 'metadata', playsinline: true })
      v.addEventListener('error', () => v.replaceWith(missing(tt("Couldn't load {type}", { type: meta.label }))))
      setSrc(v, '')
      return v
    }))
    const dl = h('a', { class: 'md-dl' }, tt('Download'))
    if (asset) { dl.setAttribute('download', name); assetBlobUrl(key, '').then((u) => { if (u) dl.setAttribute('href', u) }) }
    else { dl.setAttribute('href', b.src); dl.setAttribute('download', name); dl.setAttribute('target', '_blank'); dl.setAttribute('rel', 'noopener noreferrer') }
    fig.append(h('div', { class: 'md-src md-print' }, h('span', null, meta.icon + ' ' + name), dl))
  } else if (t === 'pdf' && (asset || /\.pdf$/i.test(b.src.split(/[?#]/)[0])) && !(remote && navigator.onLine === false)) {
    // Built-in viewer: embedded files only via application/pdf blob:           
    const frame = h('div', { class: 'md-frame', style: `height:${b.height || 600}px` })
    const pdfSandbox = remote ? 'allow-same-origin allow-scripts allow-popups' : 'allow-same-origin allow-scripts' // Asset bytes are type-pinned blobs; the PDF viewer (esp. Firefox pdf.js) needs scripts. No top-navigation or popup escape anywhere
    frame.append(keepNode(keepKey, () => { const f = h('iframe', { title: name, sandbox: pdfSandbox, referrerpolicy: 'no-referrer' }); setSrc(f, 'application/pdf'); return f }))
    if (edit) frame.append(resizeHandle(b.id, frame))
    fig.append(frame, mediaFileCard(b, name))
  } else fig.append(mediaFileCard(b, name))
  if (edit && !asset && t !== 'audio') fig.append(h('div', { class: 'img-remote md-note' },
    h('span', null, ico(remote ? tt('🔗 Externally linked file — not embedded in this file') : tt('📁 Linked file — loads ‘{name}’ from the same folder as this HTML file', { name }))),
    remote ? h('button', { onclick: () => embedRemoteMedia(b.id) }, tt('Embed in file')) : null,
    h('button', { onclick: () => pickMediaFile(t, (f) => setMediaFile(b.id, f)) }, tt('Choose file'))))
}
/** Net change: redraw embed/bookmark/PDF lines       */
function refreshMediaRows() {
  if (!S.doc || !ui.blocks) return
  const p = curPage()
  if (!p || p.db) return
  for (const b of p.blocks) if ((b.type === 'embed' || b.type === 'bookmark' || b.type === 'pdf') && rowEl(b.id)) refreshRow(b)
}
window.addEventListener('online', refreshMediaRows)
window.addEventListener('offline', refreshMediaRows)

// Bookmark meta   
// Local file: other-site HTML needs CORS (most refuse)                  
// Try quietly; fail → card from domain+URL only. No 3rd-party send 
async function fetchPageMeta(url) {
  const out = {}, info = embedInfo(url)
  if (!info) return null
  if (info.thumb) out.thumb = info.thumb
  if (navigator.onLine !== false) {
    const get = async (u) => {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 7000)
      try {
        const res = await fetch(u, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal })
        return res.ok ? res : null
      } catch { return null } finally { clearTimeout(timer) }
    }
    const clip = (v, n) => str(v).replace(/\s+/g, ' ').trim().slice(0, n)
    // Service own oEmbed (CORS sources only)       
    const oembed = info.kind === 'youtube' ? 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url)
      : info.kind === 'vimeo' ? 'https://vimeo.com/api/oembed.json?url=' + encodeURIComponent(url) : ''
    if (oembed) {
      try {
        const res = await get(oembed), j = res && (await res.json())
        if (isObj(j)) {
          if (j.title) out.title = clip(j.title, 300)
          if (j.author_name) out.desc = clip(j.author_name, 300)
          if (!out.thumb && httpUrl(j.thumbnail_url)) out.thumb = httpUrl(j.thumbnail_url)
        }
      } catch { /* Shh */ }
    }
    if (!out.title) {
      try {
        const res = await get(url)
        if (res && /html/i.test(res.headers.get('content-type') || '')) {
          const d = new DOMParser().parseFromString((await res.text()).slice(0, 400000), 'text/html') // Dead doc  
          const metaOf = (...names) => {
            for (const n of names) {
              const el = d.querySelector(`meta[property="${n}"],meta[name="${n}"]`)
              const v = el && clip(el.getAttribute('content'), 600)
              if (v) return v
            }
            return ''
          }
          const title = metaOf('og:title', 'twitter:title') || clip(d.title, 300)
          const desc = metaOf('og:description', 'twitter:description', 'description')
          let img = metaOf('og:image', 'og:image:url', 'twitter:image', 'twitter:image:src')
          if (img) { try { img = httpUrl(new URL(img, res.url || url).href) } catch { img = '' } }
          if (title) out.title = title.slice(0, 300)
          if (desc && !out.desc) out.desc = desc
          if (img && !out.thumb) out.thumb = img
        }
      } catch { /* Shh */ }
    }
  }
  return Object.keys(out).length ? out : null
}
/** Fill bookmark gaps (force=all) from fetched. No undo. true if got    */
async function fillBookmark(id, force = false) {
  const first = findBlockAnywhere(id)
  if (!first || first[1].type !== 'bookmark' || !first[1].url) return false
  const url = first[1].url
  const meta = await fetchPageMeta(url)
  const hit = findBlockAnywhere(id) // Doc may change   
  if (!meta || !hit || hit[1].type !== 'bookmark' || hit[1].url !== url) return false
  const [p, b] = hit
  let changed = false
  for (const k of ['title', 'desc', 'thumb']) if (meta[k] && (force || !b[k]) && b[k] !== meta[k]) { b[k] = meta[k]; changed = true }
  if (changed) { touched(); if (p.id === S.pageId && rowEl(b.id)) refreshRow(b) }
  return !!(meta.title || meta.desc)
}
/** Edit bookmark fields directly */
async function editBookmark(id) {
  const b = blockById(id)
  if (!b || b.type !== 'bookmark' || S.mode !== 'edit') return
  let assetThumb = str(b.thumb).startsWith('asset:') ? b.thumb : ''
  const fUrl = h('input', { type: 'text', value: b.url, spellcheck: 'false', placeholder: 'https://…' })
  const fTitle = h('input', { type: 'text', value: b.title, placeholder: hostOf(b.url) || tt('Title') })
  const fDesc = h('textarea', { rows: '3', placeholder: tt('Description') })
  fDesc.value = b.desc || ''
  const fThumb = h('input', { type: 'text', value: assetThumb ? '' : b.thumb, spellcheck: 'false', placeholder: tt('Image URL (https://…)') })
  const status = h('span', { class: 'st' })
  const preview = h('div', { class: 'md-thumb' })
  const paint = () => {
    const src = httpUrl(fThumb.value) || resolveSrc(assetThumb)
    preview.replaceChildren(src ? h('img', { src, alt: '', referrerpolicy: 'no-referrer' }) : tt('No thumbnail'))
    fThumb.placeholder = assetThumb ? tt('Using an image embedded in the file — enter a URL to replace it') : tt('Image URL (https://…)')
  }
  fThumb.addEventListener('input', paint)
  const body = h('div', { class: 'md-form' },
    h('label', null, tt('URL'), fUrl),
    h('label', null, tt('Title'), fTitle),
    h('label', null, tt('Description'), fDesc),
    h('label', null, tt('Thumbnail'), fThumb),
    h('div', { class: 'row' }, preview,
      h('button', { type: 'button', onclick: () => pickImages(async (f) => { if (f[0]) { assetThumb = await fileToAsset(f[0]); fThumb.value = ''; paint() } }) }, tt('Choose image')),
      h('button', { type: 'button', onclick: () => { assetThumb = ''; fThumb.value = ''; paint() } }, tt('Remove thumbnail')),
      h('button', { type: 'button', onclick: async () => {
        const url = toHttpUrl(fUrl.value)
        if (!url) { status.textContent = tt('Enter an http(s) URL'); return }
        status.textContent = tt('Fetching…')
        const m = await fetchPageMeta(url)
        if (m && m.title) fTitle.value = m.title
        if (m && m.desc) fDesc.value = m.desc
        if (m && m.thumb) { fThumb.value = m.thumb; assetThumb = '' }
        paint()
        status.textContent = m && (m.title || m.desc) ? tt('Fetched') : m ? tt('Only the thumbnail was fetched. Enter the title and description yourself') : tt("Can't read info from this site. Enter it yourself")
      } }, tt('Fetch info'))),
    status)
  paint()
  const save = await modal({ title: tt('Edit bookmark'), body, actions: [{ label: tt('Cancel'), value: null }, { label: tt('Save'), value: true, primary: true }] })
  if (!save) return
  const url = toHttpUrl(fUrl.value)
  if (!url) { toast(tt('Only http(s) URLs are allowed')); return }
  const cur = blockById(id)
  if (!cur || cur.type !== 'bookmark') return
  commit(() => {
    cur.url = url
    cur.title = fTitle.value.trim().slice(0, 500)
    cur.desc = fDesc.value.trim().slice(0, 2000)
    cur.thumb = httpUrl(fThumb.value) || assetThumb
  })
}

// Insert/replace   
async function openMediaDialog(id) {
  const b = blockById(id)
  if (!b || S.mode !== 'edit' || !MEDIA_TYPES.has(b.type)) return
  const t = b.type, meta = MEDIA_META[t], link = isLinkMedia(t)
  if (t === 'bookmark' && b.url) return editBookmark(id)
  const cur = link ? b.url : isRemote(b.src) ? b.src : ''
  const input = h('input', { type: 'text', value: cur, spellcheck: 'false',
    placeholder: t === 'embed' ? tt('https://… or <iframe> code') : link ? 'https://…' : tt('https://… or the name of a file next to this HTML file') })
  const desc = t === 'bookmark' ? tt("Enter a URL to make a card with a title, description, and thumbnail. For sites whose info can't be read, the card uses just the URL, and you can edit it later.")
    : t === 'embed' ? tt('YouTube · Vimeo · Figma · Google Maps · CodePen URLs are converted to embed URLs. Other URLs are used as is (sites that block embedding may not appear).')
      : tt("Choosing a file embeds it in this HTML file (for files over {size}, you'll be asked whether to link instead). Entering a URL keeps it as a link.", { size: fmtBytes(MEDIA_WARN) })
  const body = h('div', { class: 'md-form' }, h('p', null, desc), input)
  const actions = [{ label: tt('Cancel'), value: null }]
  if (!link) actions.push({ label: tt('📁 Choose file'), run: () => { pickMediaFile(t, (f) => setMediaFile(id, f)); return null } })
  actions.push({ label: t === 'bookmark' ? tt('Create bookmark') : t === 'embed' ? tt('Embed') : tt('Add from URL'), primary: true, run: () => input.value })
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return
    e.preventDefault()
    const btn = input.closest('.modal') && input.closest('.modal').querySelector('.acts .primary')
    if (btn) btn.click()
  })
  const answer = modal({ title: (b.url || b.src ? tt('Replace {type}', { type: meta.label }) : tt('Add {type}', { type: meta.label })), body, actions })
  input.focus()
  input.select()
  const v = await answer
  if (typeof v === 'string' && v.trim()) applyMediaUrl(id, v)
}
function applyMediaUrl(id, raw) {
  const b = blockById(id)
  if (!b || !MEDIA_TYPES.has(b.type)) return
  const t = b.type
  if (isLinkMedia(t)) {
    const url = toHttpUrl(t === 'embed' ? iframeSrcOf(raw) : raw)
    if (!url) { toast(tt('Only http(s) URLs are allowed')); return }
    if (url === b.url) return
    commit(() => {
      b.url = url
      if (t === 'bookmark') { b.title = ''; b.desc = ''; b.thumb = '' } else delete b.height
    })
    if (t === 'bookmark') fillBookmark(id)
    return
  }
  const url = toHttpUrl(raw, false), src = url || mediaSrc(raw)
  if (!src || src.startsWith('asset:') || (/^https?:/i.test(raw.trim()) && !url)) { toast(tt("Couldn't read the URL")); return }
  const info = t === 'video' && url ? embedInfo(url) : null
  if (info && info.video) { // YouTube/Vimeo→player       
    commit(() => { const cap = b.caption; convertBlock(b, 'embed'); b.url = url; b.caption = cap || '' })
    return
  }
  commit(() => { b.src = src; b.name = nameOfUrl(src); delete b.size })
}
/** ⋮⋮ menu +item     */
function mediaMenuItems(b) {
  if (!b || !MEDIA_TYPES.has(b.type)) return []
  const t = b.type, link = isLinkMedia(t), id = b.id
  const url = link ? b.url : isRemote(b.src) ? b.src : ''
  const swap = (to) => () => {
    const cur = blockById(id)
    if (!cur) return
    commit(() => { const u = cur.url, cap = cur.caption; convertBlock(cur, to); cur.url = u; cur.caption = cap || '' })
    if (to === 'bookmark') fillBookmark(id)
  }
  return [
    t === 'bookmark' && b.url && { label: tt('Edit bookmark'), icon: '✎', hint: tt('Title · Description · Thumbnail'), action: () => editBookmark(id) },
    t === 'bookmark' && b.url && { label: tt('Refetch info'), icon: '⟳', action: () => { fillBookmark(id, true).then((ok) => toast(ok ? tt('Fetched bookmark info') : tt("Can't read info from this site. Enter it yourself in Edit bookmark"), 4000)) } },
    t !== 'bookmark' && { label: link ? tt('Change URL') : tt('Replace file'), icon: MEDIA_META[t].icon, action: () => openMediaDialog(id) },
    t === 'bookmark' && b.url && { label: tt('Turn into embed'), icon: '🌐', action: swap('embed') },
    t === 'embed' && b.url && { label: tt('Turn into bookmark'), icon: '🔖', action: swap('bookmark') },
    (t === 'embed' || t === 'pdf') && b.height && { label: tt('Default height'), icon: '↕', action: () => { const cur = blockById(id); if (cur) commit(() => { delete cur.height }) } },
    !link && isRemote(b.src) && { label: tt('Embed in file'), icon: '⬇', hint: tt('Bring the external file into this file'), action: () => embedRemoteMedia(id) },
    url && { label: tt('Copy URL'), icon: '🔗', action: () => copyText(url, tt('URL copied')) },
  ]
}

// Paste·drop      
/** Media block at caret spot: empty text→replace, else below. Caret→next line  */
function placeMediaBlock(b, type, fields) {
  let nid = null, next = null
  commit(() => {
    const blocks = curPage().blocks
    let nb = b
    if (isRich(b.type) && !htmlToText(b.html).trim()) { convertBlock(b, type); Object.assign(b, fields) }
    else nb = insertAfter(b.id, newBlock(type, fields))
    nid = nb.id
    const i = blockIndex(nid)
    next = blocks[i + 1]
    if (!next) { next = newBlock('p'); setIndent(next, indentOf(nb)); blocks.push(next) }
  })
  if (next && isRich(next.type)) focusEditable(next.id, 0)
  return nid
}
/** One URL pasted: link + menu (link/bookmark/embed). Non-image file→block       */
function mediaPaste(dt, el, b) {
  const text = (dt.getData('text/plain') || '').trim()
  const files = Array.from(dt.files || [])
  if (!text && files.some((f) => !f.type.startsWith('image/'))) { addMediaFiles(files, b.id); return true }
  if (files.length || !isRich(b.type) || dt.getData(CLIP_TYPE) || !/^https?:\/\/[^\s<>"']+$/i.test(text)) return false
  const html = dt.getData('text/html')
  if (html && htmlToText(html.replace(/<(style|script|title)[\s\S]*?<\/\1\s*>/gi, '')).trim() !== text) return false
  const url = httpUrl(text)
  if (!url) return false
  if (!getSelection().isCollapsed) { document.execCommand('createLink', false, url); return true } // Link sel    
  const start = caretOffset(el)
  document.execCommand('insertHTML', false, `<a href="${escapeHtml(url)}">${escapeHtml(text)}</a>`)
  openUrlMenu(el, b.id, start, text, url)
  return true
}
function openUrlMenu(el, id, start, text, url) {
  const info = embedInfo(url), ft = mediaTypeOfUrl(url)
  const make = (type) => () => {
    const b = blockById(id)
    if (!b || !document.contains(el)) return
    // Remove only if pasted text still there as-is
    if (el.textContent.slice(start, start + text.length) === text) rangeOf(el, start, start + text.length).deleteContents()
    syncEditable(el)
    const nid = placeMediaBlock(b, type, isLinkMedia(type) ? { url } : { src: url, name: nameOfUrl(url) })
    if (type === 'bookmark') fillBookmark(nid)
  }
  const onType = () => { if (menu === m) closeMenu() }
  const m = openMenu(caretRect() || el.getBoundingClientRect(), [
    { label: tt('Keep as link'), icon: '🔗', hint: tt('Close'), action: () => {} },
    { label: tt('Create bookmark'), icon: '🔖', hint: tt('Card with title, description, and thumbnail'), action: make('bookmark') },
    { label: tt('Embed'), icon: '🌐', hint: info && info.kind !== 'iframe' && info.kind !== 'link' ? info.label : tt('View inside the note'), action: make('embed') },
    ft && { label: tt('Insert as {type} block', { type: MEDIA_META[ft].label }), icon: MEDIA_META[ft].icon, action: make(ft) },
  ].filter(Boolean), { keyboard: true, onClose: () => ui.page.removeEventListener('input', onType) })
  ui.page.addEventListener('input', onType) // Continuing typing closes menu (stays as link)
}
/** If any non-image among externally dragged files, insert all here. */
function mediaDrop(e) {
  const files = Array.from(e.dataTransfer.files || []).filter((f) => !/\.html?$/i.test(f.name || ''))
  if (!files.some((f) => !f.type.startsWith('image/'))) return false
  if (S.mode !== 'edit') { toast(tt('Switch to edit mode to add files')); return true }
  if (pageLocked()) { toast(tt('This note is locked. Unlock it to add files')); return true }
  const row = e.target.closest && e.target.closest('.blk')
  addMediaFiles(files, row ? row.dataset.id : null)
  return true
}
/** Copy·paste within offidia: embedded files and thumbnails move along. */
function mediaClipAssets(b, assets) {
  if (!MEDIA_TYPES.has(b.type)) return
  for (const v of [b.src, b.thumb]) {
    const k = str(v).startsWith('asset:') ? v.slice(6) : null
    if (k && S.doc.assets[k]) assets[k] = S.doc.assets[k]
  }
}
function mediaAdoptClip(nb, assets) {
  for (const f of ['src', 'thumb']) {
    const v = str(nb[f])
    if (!v.startsWith('asset:')) continue
    const k = v.slice(6), data = str(assets[k])
    if (validAssetData(data)) S.doc.assets[k] = data
    else if (!S.doc.assets[k]) nb[f] = ''
  }
}

// -- Search · export --
function mediaPlain(b) {
  return [b.title, b.desc, b.name, b.url, isRemote(b.src) ? b.src : '', htmlToText(b.caption || ''), b.type === 'audio' ? b.transcript || '' : ''].filter(Boolean).join(' ')
}
/** Presigned download URLs for Markdown export (7-day, server-minted). Resolved before copy/export; plain asset path otherwise. */
let MD_DOWNLOAD_LINKS = {}
async function mdResolveDownloads() {
  MD_DOWNLOAD_LINKS = {}
  if (typeof MONGO === 'undefined' || !MONGO.on || typeof mongoApi !== 'function') return
  const hashes = new Set()
  for (const pg of S.doc.pages) for (const b of pg.blocks || []) if (b.type === 'audio' && /^asset:([0-9a-f]{64})$/.test(b.src || '')) hashes.add(b.src.slice(6))
  for (const hash of hashes) {
    try { const r = await mongoApi(`/api/assets/${hash}/download-link`, { method: 'POST', json: {} }); if (r && r.url) MD_DOWNLOAD_LINKS[hash] = MONGO_BASE + r.url } catch { /* plain path fallback */ }
  }
}
function mediaMarkdown(b) {
  const cap = htmlToText(b.caption || '').trim(), esc = (s) => String(s).replace(/([\[\]])/g, '\\$1')
  if (b.type === 'bookmark') return b.url ? `[${esc(b.title || b.url)}](${b.url})` + (b.desc ? `\n\n> ${b.desc.replace(/\s*\n\s*/g, ' ')}` : '') : ''
  if (b.type === 'embed') return b.url ? `[${esc(cap || b.url)}](${b.url})` : ''
  const name = b.name || nameOfUrl(b.src) || MEDIA_META[b.type].label
  if (!b.src) return ''
  if (b.type === 'audio') {
    const hash = /^asset:([0-9a-f]{64})$/.test(b.src || '') ? b.src.slice(6) : ''
    const link = hash ? (MD_DOWNLOAD_LINKS[hash] || `/api/assets/${hash}`) : (b.src.startsWith('asset:') ? '' : b.src)
    let s = link ? `[${esc(cap || name)}](${link})` : `*(${MEDIA_META.audio.label}: ${esc(cap || name)})*`
    if (b.transcript) s += `\n\n> **Transcript**\n>\n${b.transcript.split('\n').map((l) => '> ' + l).join('\n')}`
    return s
  }
  return b.src.startsWith('asset:') ? `*(${MEDIA_META[b.type].label}: ${cap || name})*` : `[${esc(cap || name)}](${b.src})`
}
function mediaHtml(b) {
  const cap = b.caption ? `<figcaption>${b.caption}</figcaption>` : ''
  if (isLinkMedia(b.type)) {
    if (!b.url) return ''
    const t = escapeHtml(b.type === 'bookmark' ? b.title || b.url : b.url)
    return `<p><a href="${escapeHtml(b.url)}">${t}</a>${b.type === 'bookmark' && b.desc ? `<br>${escapeHtml(b.desc)}` : ''}</p>` + (b.caption ? `<p>${b.caption}</p>` : '')
  }
  if (!b.src) return ''
  const name = escapeHtml(b.name || nameOfUrl(b.src) || MEDIA_META[b.type].label)
  if (b.src.startsWith('asset:')) return `<p>${MEDIA_META[b.type].icon} ${name}</p>` + (b.caption ? `<p>${b.caption}</p>` : '')
  const src = escapeHtml(b.src)
  if (b.type === 'video' || b.type === 'audio') return `<figure><${b.type} controls src="${src}"></${b.type}>${cap}</figure>`
  return `<p><a href="${src}">${name}</a></p>` + (b.caption ? `<p>${b.caption}</p>` : '')
}

