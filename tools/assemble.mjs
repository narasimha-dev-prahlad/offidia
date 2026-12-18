// Shared by build.mjs and split.mjs: reading src and joining pieces. Node built-in modules only.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import os from 'node:os'

export const MARK = { doc: '<!--@build:doc-->\n', css: '<!--@build:css-->\n', js: '<!--@build:js-->\n' }
export const DOC_OPEN = '<script type="application/offidia+json" id="offidia-doc">\n'
export const DOC_CLOSE = '</script>'

const read = (p) => fs.readFileSync(p, 'utf8')

/** order.txt → array of file names (blank lines and # comments are skipped) */
export function readOrder(dir) {
  const file = path.join(dir, 'order.txt')
  if (!fs.existsSync(file)) throw new Error(`Order File does not exist: ${file}`)
  return read(file).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
}

/** Read one folder's pieces in order → [{ name, text, lines }] */
export function readParts(dir, ext) {
  const order = readOrder(dir)
  const seen = new Set()
  for (const name of order) {
    if (seen.has(name)) throw new Error(`${dir}/order.txt: "${name}" appears twice`)
    seen.add(name)
    if (!fs.existsSync(path.join(dir, name))) throw new Error(`${dir}/order.txt: "${name}" File does not exist`)
  }
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith(ext) && !seen.has(name)) throw new Error(`${dir}/${name}: order.txtis a File not in (please write the order)`)
  }
  return order.map((name) => {
    const text = read(path.join(dir, name))
    if (text.includes('\r')) throw new Error(`${dir}/${name}: CR(\\r)is included. Line endings use LF only`)
    if (text && !text.endsWith('\n')) throw new Error(`${dir}/${name}: No newline at end of File`)
    return { name, text, lines: text.split('\n').length - 1 }
  })
}

// ---- App version ----------------------------------------------------------------------
// Source (src/js/core-base.js) holds only const APP_VERSION = 'major.minor.x' template; build replaces x with revision count (git rev-list --count HEAD:
// commits reachable from HEAD) → e.g. '1.4.41'. It grows by at least one per commit, so never bump version by hand.
// Edit major · minor numbers in template only on big changes. Without git (e.g. source-only copy), last digit is 0.
export const VERSION_RE = /\nconst APP_VERSION = '([^'\n]*)'/
const TEMPLATE_RE = /^(\d+)\.(\d+)\.x$/
/** Revision count of HEAD in git repo holding this folder. null if not a repo or no git */
export function revisionCount(dir) {
  const r = spawnSync('git', ['rev-list', '--count', 'HEAD'], { cwd: dir, encoding: 'utf8', windowsHide: true })
  const n = !r.error && r.status === 0 ? Number(String(r.stdout).trim()) : NaN
  return Number.isInteger(n) && n > 0 ? n : null
}
/** Version with revision count filled into src version template (major.minor.x). Without rev, count HEAD of repo holding src */
export function appVersion(srcDir, rev = revisionCount(srcDir)) {
  const m = VERSION_RE.exec(fs.readFileSync(path.join(srcDir, 'js', 'core-base.js'), 'utf8'))
  const t = m && TEMPLATE_RE.exec(m[1])
  if (!t) throw new Error(`src/js/core-base.js: const APP_VERSION = 'Main.Sub.x' template does not exist (now ${m ? `'${m[1]}'` : 'no line'})`)
  return `${t[1]}.${t[2]}.${rev == null ? 0 : rev}`
}
/** App version in finished html (null if none) */
export const versionOf = (html) => { const m = VERSION_RE.exec(html); return m ? m[1] : null }

/** src folder → { html, doc, css, js, shell, version }. With docOverride, use that text as document instead of src/doc.json.
  *  version: app version to insert (default appVersion(srcDir)). null keeps version template as-is (when splitter restores old file). */
export function assemble(srcDir, docOverride, { version } = {}) {
  if (version === undefined) version = appVersion(srcDir)
  const shell = read(path.join(srcDir, 'index.html'))
  const doc = docOverride != null ? docOverride : read(path.join(srcDir, 'doc.json'))
  const css = readParts(path.join(srcDir, 'css'), '.css')
  const js = readParts(path.join(srcDir, 'js'), '.js')
  if (shell.includes('\r') || doc.includes('\r')) throw new Error('index.html or in doc.json CR(\\r)is included')
  const fill = { doc, css: css.map((p) => p.text).join(''), js: js.map((p) => p.text).join('') }
  if (version != null) {
    const m = VERSION_RE.exec(fill.js)
    if (!m || !TEMPLATE_RE.test(m[1])) throw new Error(`src/js/core-base.js: const APP_VERSION = 'Main.Sub.x' template does not exist`)
    fill.js = fill.js.replace(VERSION_RE, () => `\nconst APP_VERSION = '${version}'`)
  }
  // Build-only: CommandCode key goes only into output (gitignored offidia.html). No key in source/commits; split restores placeholder.
  if (fill.js.includes('__OFFIDIA_CC_KEY__')) {
    let ccKey = process.env.OFFIDIA_CC_KEY || ''
    if (!ccKey) { try { ccKey = JSON.parse(read(path.join(os.homedir(), '.config/opencode/opencode.json'))).providers.commandcode.settings.apiKey || '' } catch { /* no key */ } }
    fill.js = fill.js.split('__OFFIDIA_CC_KEY__').join(ccKey.replace(/\\/g, '\\\\').replace(/'/g, "\\'"))
  }
  // Build-only: Meta ASR key, same env-only pattern (process.env.OFFIDIA_META_ASR_KEY; '' = placeholder stays empty at runtime).
  if (fill.js.includes('__OFFIDIA_META_ASR_KEY__')) {
    const asrKey = (process.env.OFFIDIA_META_ASR_KEY || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    fill.js = fill.js.split('__OFFIDIA_META_ASR_KEY__').join(asrKey)
  }
  let html = '', at = 0
  for (const k of ['doc', 'css', 'js']) {
    const i = shell.indexOf(MARK[k], at)
    if (i < 0 || shell.indexOf(MARK[k]) !== shell.lastIndexOf(MARK[k])) throw new Error(`src/index.html: ${MARK[k].trim()} Placeholders must appear exactly once each (in doc, css, js order)`)
    if (fill[k] && !fill[k].endsWith('\n')) throw new Error(`${k}: No newline at end of Content`)
    html += shell.slice(at, i) + fill[k]
    at = i + MARK[k].length
  }
  html += shell.slice(at)
  return { html, doc, css, js, shell, version }
}

/** Extract document block content from finished html (line after opening tag to before closing tag). null if none */
export function extractDoc(html) {
  const i = html.indexOf(DOC_OPEN)
  if (i < 0) return null
  const j = html.indexOf(DOC_CLOSE, i + DOC_OPEN.length)
  return j < 0 ? null : html.slice(i + DOC_OPEN.length, j)
}

// ---- Mobile shell + OTA bundle (shared by tools/build.mjs and root build.mjs; one emitter, no drift) ----
/** Plain desktop html -> mobile shell html. inlineViewer: embed viewer.js source (OTA bundle, one file); otherwise load viewer.js beside it (APK assets). Throws when the entry markers are missing. */
export function mobileHtml(html, viewerSource, version, build, inlineViewer) {
  const entry = /\n(?:void )?boot\(\)\s*(?=\}\)\(\);)/
  if (!entry.test(html)) throw new Error('Could not find the Offidia boot entry')
  if (!html.includes('<div id="app"></div>')) throw new Error('Mobile entry anchor <div id="app"></div> not found')
  const out = html
    .replace('<div id="app"></div>', '<div id="app"></div>\n<script>window.__OFFIDIA_VERSION = ' + JSON.stringify(version) + '</script>\n<script>window.__OFFIDIA_BUILD = ' + JSON.stringify(build) + '</script>\n<script src="viewer.js"></script>')
    .replace("'use strict';\n(() => {", "'use strict';\nwindow.offidiaMobile.prepare.then(() => {")
    .replace(entry, `
void window.offidiaMobile.start({
  boot,
  openPage: (id) => { if (!S.doc) location.hash = '#p/' + encodeURIComponent(id); else if (pageById(id)) go(id) },
  onBack: () => appBack(),
  exitFlush: () => appExitFlush(),
  reminders: () => { const seen = lsGet(remindSeenKey(), {}) || {}; return collectReminders().map((r) => { const u = remindSnoozedUntil(r.key); return { ...r, at: u > 0 ? Math.max(r.at, u) : r.at, pageTitle: (typeof pageById === 'function' && pageById(r.pageId)?.title) || tt('Untitled') } }).filter((r) => remindSnoozedUntil(r.key) !== -1 && seen[r.key] !== 'a') },
  appTriggers: () => collectAppTriggers().map((r) => ({ ...r, pageTitle: (pageById(r.pageId) || {}).title || '', fp: r.key + '|' + (r.txt || r.text || '') + '|' + (r.notBefore || 0) })).filter((r) => remindSnoozedUntil(r.key) !== -1),
  onReminderAction: (key, action) => { try { remindAction(key, action) } catch {} },
  onNativeDone: (list) => { try { applyNativeRemindState(list) } catch {} },
  onTriggerRejected: (pkgs) => { try { toast(tt('App not installed on this phone: {pkg}', { pkg: pkgs.join(', ') })) } catch {} },
  authToken: () => authIdToken(false),
  syncBase: () => MONGO_BASE,
  syncDocId: () => (S.doc && S.doc.docId) || MONGO.docId || '',
})
`)
    .replace(/\}\)\(\);\s*<\/script>\s*<\/body>/, '});\n</script>\n</body>')
  if (!out.includes('window.offidiaMobile.start({')) throw new Error('Mobile entry was not inserted')
  return inlineViewer ? out.replace('<script src="viewer.js"></script>', '<script>\n' + String(viewerSource).replace(/<\/script>/gi, '<\\/script>') + '\n</script>') : out
}
/** Plain desktop html -> Tauri desktop shell html. inlineDesktop: embed desktop.js source (OTA bundle, one file); otherwise load desktop.js beside it. Throws when the entry markers are missing. */
export function desktopHtml(html, desktopSource, version, build, inlineDesktop) {
  const entry = /\n(?:void )?boot\(\)\s*(?=\}\)\(\);)/
  if (!entry.test(html)) throw new Error('Could not find the Offidia boot entry')
  if (!html.includes('<div id="app"></div>')) throw new Error('Desktop entry anchor <div id="app"></div> not found')
  const out = html
    .replace('<div id="app"></div>', '<div id="app"></div>\n<script>window.__OFFIDIA_VERSION = ' + JSON.stringify(version) + '</script>\n<script>window.__OFFIDIA_BUILD = ' + JSON.stringify(build) + '</script>\n<script src="desktop.js"></script>')
    .replace("'use strict';\n(() => {", "'use strict';\nwindow.offidiaDesktop.prepare.then(() => {")
    .replace(entry, `
void window.offidiaDesktop.start({
  boot,
  openPage: (id) => { if (!S.doc) location.hash = '#p/' + encodeURIComponent(id); else if (pageById(id)) go(id) },
  exitFlush: () => appExitFlush(),
  reminders: () => { const seen = lsGet(remindSeenKey(), {}) || {}; return collectReminders().map((r) => { const u = remindSnoozedUntil(r.key); return { ...r, at: u > 0 ? Math.max(r.at, u) : r.at, pageTitle: (typeof pageById === 'function' && pageById(r.pageId)?.title) || tt('Untitled') } }).filter((r) => remindSnoozedUntil(r.key) !== -1 && seen[r.key] !== 'a') },
  onReminderAction: (key, action) => { try { remindAction(key, action) } catch {} },
  onNativeDone: (list) => { try { applyNativeRemindState(list) } catch {} },
  authToken: () => authIdToken(false),
  syncBase: () => MONGO_BASE,
  syncDocId: () => (S.doc && S.doc.docId) || MONGO.docId || '',
})
`)
    .replace(/\}\)\(\);\s*<\/script>\s*<\/body>/, '});\n</script>\n</body>')
  if (!out.includes('window.offidiaDesktop.start({')) throw new Error('Desktop entry was not inserted')
  return inlineDesktop ? out.replace('<script src="desktop.js"></script>', '<script>\n' + String(desktopSource).replace(/<\/script>/gi, '<\\/script>') + '\n</script>') : out
}
/** OTA manifest for a bundle text: full sha256 + byte size, so clients verify before the native install re-verifies. */
export function otaManifest(version, build, otaText, extra = {}) {
  const buf = Buffer.from(String(otaText))
  return { version, build, sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length, url: extra.url || '/api/app/bundle', minNative: extra.minNative || '', minDesktopShell: extra.minDesktopShell || '', notes: extra.notes || '', force: extra.force === true }
}
