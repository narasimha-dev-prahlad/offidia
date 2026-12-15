// ===================================================================
// A. Foundation: utilities, file format (splice), sanitizing, model, starter document
// ===================================================================
const FORMAT = 'offidia/notes'
const DOC_BLOCK_ID = 'offidia-doc'
// This code rides inside script element, so closing tag must not be written literally in strings.
const SCRIPT_CLOSE = '</scr' + 'ipt>'
const APP_NAME = 'offidia'
// App version 'major.minor.revision'. Source keeps only template; build (tools/assemble.mjs) replaces x with revision count (git rev-list --count HEAD).
// Release tag is v<version>, and update (app-update.js) checks version by this line in received file. Only major · minor edited by hand.
const APP_VERSION = '1.4.x'

// Large documents hold images · files one per asset block right after document block (see core-fileformat.js header). Read and detach from DOM before cloning shell:
// So cloned shell (PRISTINE) and screen DOM do not each hold another copy of assets. Read spot same as reading from file (splitDocHtml): only contiguous right after document block.
const ASSET_TYPE = 'application/offidia' + '+asset' // Split-write so block head does not appear literally in this code
const assetTrim = (v) => (v.charCodeAt(0) <= 32 || v.charCodeAt(v.length - 1) <= 32 ? v.trim() : v) // No blank: as-is (do not copy large text)
const BOOT_ASSETS = (() => {
  const out = {}, block = document.getElementById(DOC_BLOCK_ID)
  for (let el = block && block.nextElementSibling; el && el.localName === 'script' && el.getAttribute('type') === ASSET_TYPE;) {
    const next = el.nextElementSibling, k = el.getAttribute('data-key'), v = el.textContent, gap = el.previousSibling
    if (k && v) out[k] = assetTrim(v)
    if (gap && gap.nodeType === 3 && !gap.data.trim()) gap.remove() // Newline before block too: left in shell, blank line grows on every save
    el.remove()
    el = next
  }
  return out
})()
// Right after boot, before runtime changes DOM, clone shell and keep it.
// Fallback path used only without file handle (download save). With handle, splice into actual disk bytes.
const PRISTINE = document.cloneNode(true)
const BOOT_BLOCK = (document.getElementById(DOC_BLOCK_ID)?.textContent || '').trim()
const FILE_NAME = (() => { try { return decodeURIComponent(location.pathname.split('/').pop() || '') } catch { return '' } })()

const $ = (sel, root = document) => root.querySelector(sel)
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel))
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v) => (typeof v === 'string' ? v : '')
const nowIso = () => new Date().toISOString()
const uid = (p = 'b') => p + '-' + Math.random().toString(36).slice(2, 10)
const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16) }))
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** Small element builder. style is string, on* are events, dataset is object. */
function h(tag, props, ...kids) {
  const el = document.createElement(tag)
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue
    if (k === 'class') el.className = v
    else if (k === 'html') el.innerHTML = v
    else if (k === 'text') el.textContent = v
    else if (k === 'dataset') Object.assign(el.dataset, v)
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v)
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid))
  return el
}

function cyrb53(s, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677) }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

