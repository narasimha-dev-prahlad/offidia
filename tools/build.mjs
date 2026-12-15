#!/usr/bin/env node
// src/ → offidia.html (build). Node built-in modules only. No transform/minify; joins pieces in fixed order only.
//
//   node tools/build.mjs              Bundle src and write offidia.html at repo root
//   node tools/build.mjs --check      Only check root offidia.html equals src (exit 1 if different)
//   node tools/build.mjs --keep-doc   Keep document (#offidia-doc) and title (<title>) already in offidia.html; rebundle app only
//   node tools/build.mjs --reset-doc  Discard document in current offidia.html and bundle with starter document (src/doc.json)
//   --out <file>  Write output elsewhere      --src <folder>  Use another src folder
//
// Development notes
// - Edit src/ only. Root offidia.html is build output; never edit it directly.
//   offidia.html is not versioned (.gitignore). Only src/ is committed; recipients run node tools/build.mjs.
// - Structure
//     src/index.html    Shell (head, header comment, body). <!--@build:doc--> <!--@build:css--> <!--@build:js--> lines
//                       are where document, CSS, JS go. 'use strict'; (() => { … })(); wrapping script lives here too.
//     src/doc.json      Starter document (content of #offidia-doc block). Write "<" as <.
//     src/css/*.css     Styles by area.   Order: src/css/order.txt
//     src/js/*.js       Scripts by area. Order: src/js/order.txt
// - JS pieces are not modules. All join in order inside one <script>, one function, so they share one scope.
//   No import/export; top-level names (function, const, let) unique across all pieces (build checks duplicates).
// - Order rule: order in order.txt is execution order. Function declarations may sit anywhere, but top-level const/let and
//   top-level statements (defineBlock registration, inserting into lists, etc.) must precede users. Never change existing order.
// - Adding a file: create it in src/js (or src/css), add its name as one line at its spot in order.txt.
//   A file in folder but not in order.txt fails build. LF line endings; files end with newline.
//   Put new feature as new file right after related piece to reduce parallel-work overlap.
// - Document preservation: in edit mode app rewrites its own file's #offidia-doc block. So if you opened root offidia.html and
//   wrote text there, its document differs from src/doc.json. Build then stops instead of overwriting.
//   Keep document with --keep-doc; discard it back to starter document with --reset-doc.
// - Changes received as single offidia.html (edited app copy etc.) are unfolded back into src with node tools/split.mjs <file>.
// - Icons: screen icons are SVG in src/js/icons-data.js (only used Lucide icons, generated). For a new icon name,
//   rebuild with node tools/icons.mjs <icons.json>. Build stops if used name is missing from bundle.
// - Emoji images: emoji icons drawn from src/js/twemoji-data.js (compressed Twemoji SVG of emoji in source, generated).
//   For new emoji in EMOJI_DATA etc., rebuild with node tools/twemoji.mjs <svg folder>. Missing ones only warn (drawn with font).
// - i18n: write screen text as tt('한국어 원문', vars); translations live in src/js/i18n-<lang>.js (rules in src/js/i18n.js header).
//   src/js/demo-<lang>.js holds language versions of starter document (src/doc.json): opening distribution-copy document shows it translated to screen language.
//   node tools/i18n.mjs shows missing translations and Korean strings not wrapped in tt(), and --sync tidies dictionary slots.
// - Version: APP_VERSION in src/js/core-base.js is 'major.minor.x' template; build fills x with revision count (git rev-list --count HEAD).
//   So after committing, output version line differs even for same src (--check reports it). Release with node tools/release.mjs (Publish).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { MARK, VERSION_RE, DOC_OPEN, DOC_CLOSE, assemble, appVersion, revisionCount } from './assemble.mjs'
import { missingIcons } from './icons.mjs'
import { missingEmoji } from './twemoji.mjs'
import { i18nReport } from './i18n.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const opt = { src: path.join(root, 'src'), out: path.join(root, 'offidia.html'), check: false, keepDoc: false, resetDoc: false }
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--check') opt.check = true
  else if (a === '--keep-doc') opt.keepDoc = true
  else if (a === '--reset-doc') opt.resetDoc = true
  else if (a === '--out') opt.out = path.resolve(args[++i])
  else if (a === '--src') opt.src = path.resolve(args[++i])
  else die(`모르는 옵션: ${a}`, 2)
}
if (opt.keepDoc && opt.resetDoc) die('--keep-doc 과 --reset-doc 은 함께 쓸 수 없습니다.', 2)

function die(msg, code = 1) { console.error('Build failed: ' + msg); process.exit(code) }
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16)
const rel = (p) => path.relative(process.cwd(), p) || p

// App version: fill revision count into src template (major.minor.x) (tools/assemble.mjs). Decided once, same value for all assembly
let version, built
try {
  const rev = revisionCount(opt.src)
  version = appVersion(opt.src, rev)
  if (rev == null) console.warn(`Note: cannot get git revision count; version last digit stays 0(${version}).`)
  built = assemble(opt.src, undefined, { version })
} catch (e) { die(e.message) }

// ---- Checks ----
const errors = []
function checkDoc(doc, label) {
  if (!doc.trim()) { console.warn(`Note: ${label} is empty (app boots with built-in starter document).`); return }
  try {
    const d = JSON.parse(doc)
    if (!d || d.format !== 'offidia/notes' || !Array.isArray(d.pages)) errors.push(`${label}: offidia 문서 형식이 아닙니다(format, pages).`)
  } catch (e) { errors.push(`${label}: JSON으로 읽히지 않습니다: ${e.message}`) }
  if (doc.includes('<')) errors.push(`${label}: "<" 글자가 그대로 들어 있습니다. \\u003c 로 적어야 문서 블록이 스스로 닫히지 않습니다.`)
}
checkDoc(built.doc, 'src/doc.json')
for (const p of built.css) if (/<\/style/i.test(p.text)) errors.push(`css/${p.name}: 닫는 style 태그 글자가 들어 있습니다.`)
for (const p of built.js) if (/<\/script/i.test(p.text)) errors.push(`js/${p.name}: 닫는 script 태그 글자가 들어 있습니다(SCRIPT_CLOSE를 쓰세요).`)

// Top-level declaration overlap: pieces share one scope, so with two same-name functions the later silently wins.
const decl = new Map()
for (const p of built.js) {
  p.text.split('\n').forEach((line, i) => {
    const m = /^(?:async\s+)?function\*?\s+([\w$]+)|^(?:const|let|var|class)\s+([\w$]+)/.exec(line)
    if (!m) return
    const name = m[1] || m[2]
    if (!decl.has(name)) decl.set(name, [])
    decl.get(name).push(`js/${p.name}:${i + 1}`)
  })
}
for (const [name, where] of decl) if (where.length > 1) errors.push(`최상위 선언이 겹칩니다: ${name} (${where.join(', ')})`)

// Icons: every name source calls for must be in icons-data.js (else blank icon). Add with node tools/icons.mjs <icons.json>
for (const [name, where] of missingIcons(path.join(opt.src, 'js'))) errors.push(`icons-data.js 에 없는 아이콘: ${name} (${where.join(', ')}) — node tools/icons.mjs 로 다시 만드세요`)
// Emoji images: emoji in source missing from twemoji-data.js are drawn with font (build does not stop). Add with node tools/twemoji.mjs <svg folder>
{
  const miss = missingEmoji(opt.src)
  if (miss.length) console.warn(`Note: ${miss.length} emoji missing from twemoji-data.js (drawn with font): ${miss.slice(0, 12).map(([em, w]) => `${em} ${w[0]}`).join(', ')}${miss.length > 12 ? ' …' : ''} — rebuild with node tools/twemoji.mjs`)
}

// i18n: tt() first arg must be string literal, local name tt must not shadow, translation placeholders must match source (errors).
// Missing translations and Korean strings not wrapped in tt() only warn. Details: node tools/i18n.mjs
{
  let r = null
  try { r = i18nReport(opt.src) } catch (e) { errors.push('다국어 검사: ' + e.message) }
  if (r) {
    errors.push(...r.errors)
    const miss = Object.entries(r.langs).filter(([, L]) => L.missing.length).map(([lang, L]) => `${lang} ${L.missing.length}개`)
    if (miss.length) console.warn(`Note: missing translations ${miss.join(', ')} (source text shown as-is) — create slots and fill with node tools/i18n.mjs --sync`)
    if (r.loose.length) console.warn(`Note: Korean strings not wrapped in tt(): ${r.loose.length} — check with node tools/i18n.mjs (add // i18n-ignore on that line if text stays untranslated)`)
    // Starter document (demo): if doc.json changed after dictionary was made, demo shows in Korean only
    for (const [lang, L] of Object.entries((r.demo && r.demo.langs) || {})) {
      const what = [L.stale && 'src/doc.json 이 바뀌어 지문이 맞지 않음(데모를 옮기지 않습니다)', L.missing.length && `빠진 번역 ${L.missing.length}개`, L.missingAssets.length && `옮기지 않은 글 에셋 ${L.missingAssets.join(', ')}`].filter(Boolean)
      if (what.length) console.warn(`Note: starter document demo-${lang}.js — ${what.join(' · ')} — sync and fill with node tools/i18n.mjs --sync`)
    }
  }
}

// Syntax: run node --check on whole script including shell wrapper. Error lines are mapped back to piece-file lines.
{
  const at = built.shell.indexOf(MARK.js)
  const open = built.shell.lastIndexOf('<script>\n', at)
  const close = built.shell.indexOf('</script>', at)
  if (open < 0 || close < 0) errors.push('src/index.html: <!--@build:js--> 가 <script> 안에 있지 않습니다.')
  else {
    const head = built.shell.slice(open + '<script>\n'.length, at)
    const body = head + built.js.map((p) => p.text).join('') + built.shell.slice(at + MARK.js.length, close)
    const tmp = path.join(os.tmpdir(), `offidia-build-${process.pid}-${Date.now()}.js`)
    fs.writeFileSync(tmp, body)
    const r = spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8', timeout: 60000 })
    fs.rmSync(tmp, { force: true })
    if (r.error) errors.push('node --check 를 돌리지 못했습니다: ' + r.error.message)
    else if (r.status !== 0) {
      const text = (r.stderr || '').split(tmp).join('<script>')
      const m = /<script>:(\d+)/.exec(text)
      let where = ''
      if (m) {
        let n = Number(m[1]) - (head.split('\n').length - 1)
        if (n < 1) where = 'src/index.html (스크립트 머리)'
        else {
          where = 'src/index.html (스크립트 꼬리)'
          for (const p of built.js) { if (n <= p.lines) { where = `src/js/${p.name}:${n}`; break } n -= p.lines }
        }
      }
      errors.push(`스크립트 문법 오류${where ? ' → ' + where : ''}\n${text.trim().split('\n').slice(0, 6).join('\n')}`)
    }
  }
}
if (errors.length) die('\n- ' + errors.join('\n- '))

const summary = `버전 ${version}, css ${built.css.length}개, js ${built.js.length}개, ${Buffer.byteLength(built.html)}바이트, sha256 ${sha(built.html)}`
// Current output is read as bytes: large documents hold images · files separately in asset blocks after document block (src/js/core-fileformat.js), so can exceed
// single-text limit (about 530 million chars). Extract only document-block text as text; move asset blocks as raw bytes.
const ASSET_TAG = Buffer.from('<script type="application/offidia' + '+asset"')
/** Output (Buffer) → { doc: document-block text (line after opening tag to before closing tag), assets: bytes of asset blocks right after document block }. null if no block */
function splitOut(buf) {
  const open = Buffer.from(DOC_OPEN), close = Buffer.from(DOC_CLOSE)
  const i = buf.indexOf(open)
  if (i < 0) return null
  const a = i + open.length, j = buf.indexOf(close, a)
  if (j < 0) return null
  const after = j + close.length
  let k = after
  for (;;) {
    let p = k
    while (p < buf.length && buf[p] <= 32) p++
    if (!buf.subarray(p, p + ASSET_TAG.length).equals(ASSET_TAG)) break
    const e = buf.indexOf(close, p)
    if (e < 0) break
    k = e + close.length
  }
  return { doc: buf.toString('utf8', a, j), assets: buf.subarray(after, k), head: buf.toString('utf8', 0, i) }
}
const existingBuf = fs.existsSync(opt.out) ? fs.readFileSync(opt.out) : null
const existingOut = existingBuf && splitOut(existingBuf)
const existingDoc = existingOut ? existingOut.doc : null
const existingAssets = existingOut ? existingOut.assets : Buffer.alloc(0)
/** Current output as text (when --check compares and shows first difference). null for documents over single-text limit */
const existingText = () => { try { return existingBuf.toString('utf8') } catch { return null } }
/** Is current output a build differing only in document? */
const sameButDoc = () => existingDoc != null && !existingAssets.length && Buffer.from(assemble(opt.src, existingDoc, { version }).html).equals(existingBuf)

// ---- --check ----
if (opt.check) {
  if (existingBuf == null) die(`${rel(opt.out)} 이(가) 없습니다.`)
  if (existingBuf.equals(Buffer.from(built.html))) { console.log(`Match: ${rel(opt.out)} = src (${summary})`); process.exit(0) }
  const existing = existingText()
  if (existing == null || existingAssets.length) die(`${rel(opt.out)} 에 큰 문서(자산 블록)가 들어 있어 src와 다릅니다. 배포본으로 되돌리려면 --reset-doc 으로 빌드하세요.`)
  if (sameButDoc()) die(`${rel(opt.out)} 의 문서(#offidia-doc)가 src/doc.json 과 다릅니다(앱 부분은 같음). 배포본으로 되돌리려면 --reset-doc 으로 빌드하세요.`)
  const unversion = (s) => s.replace(VERSION_RE, '')
  if (unversion(existing) === unversion(built.html)) die(`${rel(opt.out)} 의 앱 버전만 다릅니다(빌드한 뒤 커밋이 늘었음 → 지금은 ${version}). node tools/build.mjs 로 다시 묶으세요.`)
  const a = existing.split('\n'), b = built.html.split('\n')
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  die(`${rel(opt.out)} 이(가) src와 다릅니다(처음 다른 곳: ${i + 1}번째 줄). node tools/build.mjs 로 다시 묶거나, offidia.html 쪽이 최신이면 node tools/split.mjs 로 src를 다시 만드세요.`)
}

// ---- Write ----
let html = built.html, assets = Buffer.alloc(0) // assets: preserved asset blocks (put back right after document block)
if (existingBuf != null && existingDoc != null && (existingDoc !== built.doc || existingAssets.length)) {
  if (opt.keepDoc) {
    html = assemble(opt.src, existingDoc, { version }).html
    assets = existingAssets
    // App also rewrites <title> (document title, already escaped) with document block. Keeping document alone would revert title to shell one, so move it together.
    // First <title> is head one (export <title> inside JS comes after that).
    const title = /<title>([^<]*)<\/title>/.exec(existingOut.head)
    if (title) html = html.replace(/<title>[^<]*<\/title>/, () => title[0])
    if (existingDoc.trim()) { try { JSON.parse(existingDoc) } catch (e) { console.warn('Warning: preserved document does not parse as JSON: ' + e.message) } }
    console.log('Document preserved: #offidia-doc from existing file' + (assets.length ? ' and asset blocks' : '') + ' and <title> kept as-is (differs from distribution build, so --check fails).')
  } else if (!opt.resetDoc) {
    die(`${rel(opt.out)} 에 src/doc.json 과 다른 문서가 들어 있어 덮어쓰지 않았습니다.\n` +
      '  문서를 그대로 두고 앱만 새로 묶으려면:  node tools/build.mjs --keep-doc\n' +
      '  문서를 버리고 시작 문서로 묶으려면:    node tools/build.mjs --reset-doc', 3)
  }
} else if (existingBuf != null && existingDoc == null && opt.keepDoc) die(`${rel(opt.out)} 에서 문서 블록을 찾지 못해 --keep-doc 을 할 수 없습니다.`)

let out = Buffer.from(html)
if (assets.length) { // right after document block closing tag
  const at = html.indexOf(DOC_OPEN), end = Buffer.byteLength(html.slice(0, html.indexOf(DOC_CLOSE, at + DOC_OPEN.length) + DOC_CLOSE.length))
  out = Buffer.concat([out.subarray(0, end), assets, out.subarray(end)])
}
if (existingBuf && existingBuf.equals(out)) console.log(`No change: ${rel(opt.out)} (${summary})`)
else {
  fs.writeFileSync(opt.out, out)
  console.log(`Built: ${rel(opt.out)} (${html === built.html ? summary : `version ${version}, css ${built.css.length}, js ${built.js.length}, ${out.length} bytes, document preserved`})`)
}
