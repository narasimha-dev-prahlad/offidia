// Shared by build.mjs and split.mjs: reading src and joining pieces. Node built-in modules only.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import os from 'node:os'

export const MARK = { doc: '<!--@build:doc-->\n', css: '<!--@build:css-->\n', js: '<!--@build:js-->\n' }
export const DOC_OPEN = '<script type="application/offidia+json" id="offidia-doc">\n'
export const DOC_CLOSE = '</script>'

const read = (p) => fs.readFileSync(p, 'utf8')

/** order.txt → array of file names (blank lines and # comments are skipped) */
export function readOrder(dir) {
  const file = path.join(dir, 'order.txt')
  if (!fs.existsSync(file)) throw new Error(`순서 파일이 없습니다: ${file}`)
  return read(file).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
}

/** Read one folder's pieces in order → [{ name, text, lines }] */
export function readParts(dir, ext) {
  const order = readOrder(dir)
  const seen = new Set()
  for (const name of order) {
    if (seen.has(name)) throw new Error(`${dir}/order.txt: "${name}"이(가) 두 번 나옵니다`)
    seen.add(name)
    if (!fs.existsSync(path.join(dir, name))) throw new Error(`${dir}/order.txt: "${name}" 파일이 없습니다`)
  }
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith(ext) && !seen.has(name)) throw new Error(`${dir}/${name}: order.txt에 없는 파일입니다(순서를 적어 주세요)`)
  }
  return order.map((name) => {
    const text = read(path.join(dir, name))
    if (text.includes('\r')) throw new Error(`${dir}/${name}: CR(\\r)이 들어 있습니다. 줄 끝은 LF만 씁니다`)
    if (text && !text.endsWith('\n')) throw new Error(`${dir}/${name}: 파일 끝에 줄바꿈이 없습니다`)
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
  if (!t) throw new Error(`src/js/core-base.js: const APP_VERSION = '주.부.x' 틀이 없습니다(지금 ${m ? `'${m[1]}'` : '줄 없음'})`)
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
  if (shell.includes('\r') || doc.includes('\r')) throw new Error('index.html 또는 doc.json에 CR(\\r)이 들어 있습니다')
  const fill = { doc, css: css.map((p) => p.text).join(''), js: js.map((p) => p.text).join('') }
  if (version != null) {
    const m = VERSION_RE.exec(fill.js)
    if (!m || !TEMPLATE_RE.test(m[1])) throw new Error(`src/js/core-base.js: const APP_VERSION = '주.부.x' 틀이 없습니다`)
    fill.js = fill.js.replace(VERSION_RE, () => `\nconst APP_VERSION = '${version}'`)
  }
  // Build-only: CommandCode key goes only into output (gitignored offidia.html). No key in source/commits; split restores placeholder.
  if (fill.js.includes('__OFFIDIA_CC_KEY__')) {
    let ccKey = process.env.OFFIDIA_CC_KEY || ''
    if (!ccKey) { try { ccKey = JSON.parse(read(path.join(os.homedir(), '.config/opencode/opencode.json'))).providers.commandcode.settings.apiKey || '' } catch { /* no key */ } }
    fill.js = fill.js.split('__OFFIDIA_CC_KEY__').join(ccKey.replace(/\\/g, '\\\\').replace(/'/g, "\\'"))
  }
  let html = '', at = 0
  for (const k of ['doc', 'css', 'js']) {
    const i = shell.indexOf(MARK[k], at)
    if (i < 0 || shell.indexOf(MARK[k]) !== shell.lastIndexOf(MARK[k])) throw new Error(`src/index.html: ${MARK[k].trim()} 자리 표시가 (doc, css, js 순서로) 정확히 한 번씩 있어야 합니다`)
    if (fill[k] && !fill[k].endsWith('\n')) throw new Error(`${k}: 내용 끝에 줄바꿈이 없습니다`)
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
