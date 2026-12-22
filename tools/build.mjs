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
// - i18n: write screen text as tt('Korean source text', vars); translations live in src/js/i18n-<lang>.js (rules in src/js/i18n.js header).
//   src/js/demo-<lang>.js holds language versions of starter document (src/doc.json): opening distribution-copy document shows it translated to screen language.
//   node tools/i18n.mjs shows missing translations and Korean strings not wrapped in tt(), and --sync tidies dictionary slots.
// - Version: APP_VERSION in src/js/core-base.js is 'major.minor.x' template; build fills x with revision count (git rev-list --count HEAD).
//   So after committing, output version line differs even for same src (--check reports it). Release with node tools/release.mjs (Publish).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { MARK, VERSION_RE, DOC_OPEN, DOC_CLOSE, assemble, appVersion, revisionCount, mobileHtml, desktopHtml, otaManifest } from './assemble.mjs'
import { missingIcons } from './icons.mjs'
import { missingEmoji } from './twemoji.mjs'
import { i18nReport } from './i18n.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const opt = { src: path.join(root, 'src'), out: path.join(root, 'offidia.html'), check: false, keepDoc: false, resetDoc: false, noOta: false }
const FAST = !!process.env.OFFIDIA_FAST // Skip check-only scans (decl/icons/emoji/i18n); output identical, default build still verifies
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--check') opt.check = true
  else if (a === '--keep-doc') opt.keepDoc = true
  else if (a === '--reset-doc') opt.resetDoc = true
  else if (a === '--no-ota') opt.noOta = true
  else if (a === '--out') opt.out = path.resolve(args[++i])
  else if (a === '--src') opt.src = path.resolve(args[++i])
  else die(`Unknown option: ${a}`, 2)
}
if (opt.keepDoc && opt.resetDoc) die('--keep-doc and --reset-doc cannot be used together.', 2)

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
    if (!d || d.format !== 'offidia/notes' || !Array.isArray(d.pages)) errors.push(`${label}: offidia Not in Document format(format, pages).`)
  } catch (e) { errors.push(`${label}: JSONcannot be read as: ${e.message}`) }
  if (doc.includes('<')) errors.push(`${label}: "<" Text is included as-is. \\u003c must be written this way so the Document block does not close itself.`)
}
checkDoc(built.doc, 'src/doc.json')
for (const p of built.css) if (/<\/style/i.test(p.text)) errors.push(`css/${p.name}: Contains closing style tag text.`)
for (const p of built.js) if (/<\/script/i.test(p.text)) errors.push(`js/${p.name}: Contains closing script tag text (use SCRIPT_CLOSE).`)

// Top-level declaration overlap: pieces share one scope, so with two same-name functions the later silently wins.
const decl = new Map()
if (!FAST) {
for (const p of built.js) {
  p.text.split('\n').forEach((line, i) => {
    const m = /^(?:async\s+)?function\*?\s+([\w$]+)|^(?:const|let|var|class)\s+([\w$]+)/.exec(line)
    if (!m) return
    const name = m[1] || m[2]
    if (!decl.has(name)) decl.set(name, [])
    decl.get(name).push(`js/${p.name}:${i + 1}`)
  })
}
for (const [name, where] of decl) if (where.length > 1) errors.push(`Duplicate top-level declaration: ${name} (${where.join(', ')})`)
}

// Icons: every name source calls for must be in icons-data.js (else blank icon). Add with node tools/icons.mjs <icons.json>
if (!FAST) for (const [name, where] of missingIcons(path.join(opt.src, 'js'))) errors.push(`icons-data.js Icon missing from: ${name} (${where.join(', ')}) — node tools/icons.mjs Recreate with`)
// Emoji images: emoji in source missing from twemoji-data.js are drawn with font (build does not stop). Add with node tools/twemoji.mjs <svg folder>
if (!FAST) {
  const miss = missingEmoji(opt.src)
  if (miss.length) console.warn(`Note: ${miss.length} emoji missing from twemoji-data.js (drawn with font): ${miss.slice(0, 12).map(([em, w]) => `${em} ${w[0]}`).join(', ')}${miss.length > 12 ? ' …' : ''} — rebuild with node tools/twemoji.mjs`)
}

// i18n: tt() first arg must be string literal, local name tt must not shadow, translation placeholders must match source (errors).
// Missing translations and Korean strings not wrapped in tt() only warn. Details: node tools/i18n.mjs
if (!FAST) {
  let r = null
  try { r = i18nReport(opt.src) } catch (e) { errors.push('Multilingual check: ' + e.message) }
  if (r) {
    errors.push(...r.errors)
    const miss = Object.entries(r.langs).filter(([, L]) => L.missing.length).map(([lang, L]) => `${lang} ${L.missing.length} missing`)
    if (miss.length) console.warn(`Note: missing translations ${miss.join(', ')} (source text shown as-is) — create slots and fill with node tools/i18n.mjs --sync`)
    if (r.loose.length) console.warn(`Note: Korean strings not wrapped in tt(): ${r.loose.length} — check with node tools/i18n.mjs (add // i18n-ignore on that line if text stays untranslated)`)
    // Starter document (demo): if doc.json changed after dictionary was made, demo shows in Korean only
    for (const [lang, L] of Object.entries((r.demo && r.demo.langs) || {})) {
      const what = [L.stale && 'src/doc.json has changed so the fingerprint does not match (demo is not moved)', L.missing.length && `Missing translations ${L.missing.length}`, L.missingAssets.length && `Unmoved text assets ${L.missingAssets.join(', ')}`].filter(Boolean)
      if (what.length) console.warn(`Note: starter document demo-${lang}.js — ${what.join(' · ')} — sync and fill with node tools/i18n.mjs --sync`)
    }
  }
}

// Syntax: run node --check on whole script including shell wrapper. Error lines are mapped back to piece-file lines.
{
  const at = built.shell.indexOf(MARK.js)
  const open = built.shell.lastIndexOf('<script>\n', at)
  const close = built.shell.indexOf('</script>', at)
  if (open < 0 || close < 0) errors.push('src/index.html: <!--@build:js--> is not inside <script>.')
  else {
    const head = built.shell.slice(open + '<script>\n'.length, at)
    const body = head + built.js.map((p) => p.text).join('') + built.shell.slice(at + MARK.js.length, close)
    const tmp = path.join(os.tmpdir(), `offidia-build-${process.pid}-${Date.now()}.js`)
    fs.writeFileSync(tmp, body)
    const r = spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8', timeout: 60000 })
    fs.rmSync(tmp, { force: true })
    if (r.error) errors.push('node --check failed to run: ' + r.error.message)
    else if (r.status !== 0) {
      const text = (r.stderr || '').split(tmp).join('<script>')
      const m = /<script>:(\d+)/.exec(text)
      let where = ''
      if (m) {
        let n = Number(m[1]) - (head.split('\n').length - 1)
        if (n < 1) where = 'src/index.html (Script head)'
        else {
          where = 'src/index.html (Script tail)'
          for (const p of built.js) { if (n <= p.lines) { where = `src/js/${p.name}:${n}`; break } n -= p.lines }
        }
      }
      const badPieces = [] // Whole-bundle offsets mislead on cascade errors (unclosed paren in one piece): recheck pieces individually, names only
      for (const p of built.js) { fs.writeFileSync(tmp, p.text); const pr = spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8', timeout: 60000 }); if (pr.status !== 0) badPieces.push(p.name) }
      fs.rmSync(tmp, { force: true })
      errors.push(`Script syntax error${where ? ' → ' + where : ''}${badPieces.length ? ' (failing pieces: ' + badPieces.map((n) => 'src/js/' + n).join(', ') + ')' : ''}\n${text.trim().split('\n').slice(0, 6).join('\n')}`)
    }
  }
}
if (errors.length) die('\n- ' + errors.join('\n- '))

const summary = `Version ${version}, css ${built.css.length}, js ${built.js.length}, ${Buffer.byteLength(built.html)} bytes, sha256 ${sha(built.html)}`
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
  if (existingBuf == null) die(`${rel(opt.out)} does not exist.`)
  if (existingBuf.equals(Buffer.from(built.html))) { console.log(`Match: ${rel(opt.out)} = src (${summary})`); process.exit(0) }
  const existing = existingText()
  if (existing == null || existingAssets.length) die(`${rel(opt.out)} contains a large Document (asset block) so it differs from src. To revert to the distributed build, build with --reset-doc.`)
  if (sameButDoc()) die(`${rel(opt.out)} 's Document (#offidia-doc) differs from src/doc.json (the app part is the same). To revert to the distributed build, build with --reset-doc.`)
  const unversion = (s) => s.replace(VERSION_RE, '')
  if (unversion(existing) === unversion(built.html)) die(`${rel(opt.out)} 's app version only differs (commits increased after building → now ${version}). Rebuild with node tools/build.mjs.`)
  const a = existing.split('\n'), b = built.html.split('\n')
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  die(`${rel(opt.out)} differs from src (first difference: line ${i + 1}). Rebuild with node tools/build.mjs, or if offidia.html is newer, recreate src with node tools/split.mjs.`)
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
    die(`${rel(opt.out)} contains a Document different from src/doc.json, so it was not overwritten.\n` +
      '  To keep the Document as-is and rebundle only the app:  node tools/build.mjs --keep-doc\n' +
      '  To discard the Document and bundle with the starter Document:    node tools/build.mjs --reset-doc', 3)
  }
} else if (existingBuf != null && existingDoc == null && opt.keepDoc) die(`${rel(opt.out)} Document block not found in, so --keep-doc cannot be used.`)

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

// PWA assets next to the output (manifest/SW/icons); fail loud when pwa/ is absent.
{
  const pwaDir = path.join(root, 'pwa')
  if (!fs.existsSync(pwaDir)) die('pwa/ assets missing (manifest.webmanifest, sw.js, icon-*.png).')
  const outDir = path.dirname(opt.out)
  fs.mkdirSync(outDir, { recursive: true })
  if (path.resolve(outDir) === root) { /* desktop single-file in repo root: assets would pollute root, skip */ }
  else {
    const h = crypto.createHash('sha256')
    h.update(built.html)
    for (const f of ['manifest.webmanifest', 'sw.js', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) { const s0 = path.join(pwaDir, f); if (fs.existsSync(s0)) h.update(f).update(fs.readFileSync(s0)) } // Hash app + PWA payload: any JS/CSS/HTML/icon/manifest change bumps VERSION
    const stamp = h.digest('hex').slice(0, 12)
    for (const f of ['manifest.webmanifest', 'sw.js', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) {
      const s = path.join(pwaDir, f)
      if (!fs.existsSync(s)) continue
      const dest = path.join(outDir, f)
      if (f === 'sw.js') fs.writeFileSync(dest, fs.readFileSync(s, 'utf8').replace(/const VERSION = '[^']*'/, `const VERSION = 'offidia-pwa-${stamp}'`))
      else fs.copyFileSync(s, dest)
    }
  }
}

// Mobile + Desktop OTA bundles beside the output: stripped of unused starter doc.json (bootDoc/checkDoc
// handle empty doc safely). Also emit www/web/ota.json and pre-compressed .gz/.br siblings.
if (!opt.noOta) {
  const writeCompressed = (filePath, text) => {
    const buf = Buffer.from(text)
    fs.writeFileSync(filePath + '.gz', zlib.gzipSync(buf, { level: 6 }))
    fs.writeFileSync(filePath + '.br', zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }))
  }
  let otaBaseHtml
  try { otaBaseHtml = assemble(opt.src, '', { version }).html } catch (e) { die(e.message) }
  const vp = path.join(root, 'viewer.js')
  if (!fs.existsSync(vp)) die('viewer.js missing (mobile OTA entry).')
  const mobileDir = path.join(root, 'www', 'mobile')
  fs.mkdirSync(mobileDir, { recursive: true })
  const viewerSrc = fs.readFileSync(vp, 'utf8')
  const build = crypto.createHash('sha256').update(otaBaseHtml).update(viewerSrc).digest('hex').slice(0, 12) // Includes viewer.js: a shell-only change must still read as a new build
  let ota
  try { ota = mobileHtml(otaBaseHtml, viewerSrc, version, build, true) } catch (e) { die(e.message) }
  const mPath = path.join(mobileDir, 'ota.html')
  fs.writeFileSync(mPath, ota)
  writeCompressed(mPath, ota)
  fs.writeFileSync(path.join(mobileDir, 'ota.json'), JSON.stringify(otaManifest(version, build, ota, { minNative: process.env.OFFIDIA_MIN_NATIVE || '1.4.212' })) + '\n')
  console.log(`OTA bundle: www/mobile/ota.html (${Buffer.byteLength(ota)} bytes, build ${build})`)

  const dp = path.join(root, 'desktop.js')
  if (!fs.existsSync(dp)) die('desktop.js missing (desktop OTA entry).')
  const desktopSrc = fs.readFileSync(dp, 'utf8')
  const desktopDir = path.join(root, 'www', 'desktop')
  fs.mkdirSync(desktopDir, { recursive: true })
  const dBuild = crypto.createHash('sha256').update(otaBaseHtml).update(desktopSrc).digest('hex').slice(0, 12)
  let dOta
  try { dOta = desktopHtml(otaBaseHtml, desktopSrc, version, dBuild, true) } catch (e) { die(e.message) }
  const dPath = path.join(desktopDir, 'ota.html')
  fs.writeFileSync(dPath, dOta)
  writeCompressed(dPath, dOta)
  fs.writeFileSync(path.join(desktopDir, 'ota.json'), JSON.stringify(otaManifest(version, dBuild, dOta, { minNative: process.env.OFFIDIA_MIN_NATIVE_DESKTOP || '', minDesktopShell: process.env.OFFIDIA_MIN_DESKTOP_SHELL || '', url: '/api/desktop/bundle' })) + '\n')
  console.log(`Desktop OTA bundle: www/desktop/ota.html (${Buffer.byteLength(dOta)} bytes, build ${dBuild})`)

  const webDir = path.join(root, 'www', 'web')
  fs.mkdirSync(webDir, { recursive: true })
  const webBuild = crypto.createHash('sha256').update(built.html).digest('hex').slice(0, 12)
  fs.writeFileSync(path.join(webDir, 'ota.json'), JSON.stringify(otaManifest(version, webBuild, built.html, { url: '/' })) + '\n')
  writeCompressed(opt.out, out)
  console.log(`Web OTA manifest: www/web/ota.json (build ${webBuild})`)
}
