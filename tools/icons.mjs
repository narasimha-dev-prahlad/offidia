#!/usr/bin/env node
// Icon bundle: pick only Lucide icons used by src/js, build src/js/icons-data.js. Node built-in modules only.
//
//   node tools/icons.mjs <icons.json> [<tags.json>]
//                                       Extract only used icons and rewrite src/js/icons-data.js.
//                                       With tags.json, also rewrite page icon bundle src/js/icon-pack-data.js.
//   node tools/icons.mjs --check        Only check every icon called in source exists in icons-data.js (build does same check).
//
// <icons.json> is Iconify's Lucide collection (data shown by icones).
//   npm pack @iconify-json/lucide  →  when unpacked: package/icons.json
// <tags.json> is Lucide search-term table (icon name → words). Used for page-icon picker search and Notion icon mapping.
//   npm pack lucide-static  →  when unpacked: package/tags.json   (use version from about same time as icons.json)
//
// "Used icons" are found in source:
//   - symbols in icons.js → values in icon tables (GLYPH_ICON · TEXT_ICON)
//   - places passing a name directly, like svgIcon('x') · uiIcon('x') · withIcon('x')
//   - fields with lowercase name, like icon: 'x' · ic: 'x'
// To use a new icon, write its name in source and rerun this tool. Build stops if name is missing from bundle.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const JS = path.join(ROOT, 'src', 'js')
const OUT = path.join(JS, 'icons-data.js')
const NAME = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*'

/** Icon names called in source → list of call sites */
export function iconRefs(jsDir = JS) {
  const refs = new Map()
  const add = (name, where) => { if (!refs.has(name)) refs.set(name, []); refs.get(name).push(where) }
  for (const f of fs.readdirSync(jsDir).filter((f) => f.endsWith('.js') && f !== 'icons-data.js').sort()) {
    const lines = fs.readFileSync(path.join(jsDir, f), 'utf8').split('\n')
    lines.forEach((line, i) => {
      const where = `js/${f}:${i + 1}`
      if (/^\s*\/\//.test(line)) return
      for (const m of line.matchAll(new RegExp(`\\b(?:svgIcon|uiIcon|withIcon|iconBtn)\\(\\s*'(${NAME})'`, 'g'))) add(m[1], where)
      for (const m of line.matchAll(new RegExp(`\\b(?:icon|ic):\\s*'(${NAME})'`, 'g'))) add(m[1], where)
      if (f === 'icons.js') for (const m of line.matchAll(new RegExp(`^\\s*(?:'[^']+'|"[^"]+"|[\\w$]+):\\s*'(${NAME})',?`, 'g'))) add(m[1], where)
      if (f === 'icons.js') for (const m of line.matchAll(new RegExp(`(?:'[^']+'|"[^"]+"): '(${NAME})'`, 'g'))) add(m[1], where)
    })
  }
  return refs
}

/** Icon names in icons-data.js */
export function builtIcons(jsDir = JS) {
  const file = path.join(jsDir, 'icons-data.js')
  if (!fs.existsSync(file)) return new Set()
  return new Set([...fs.readFileSync(file, 'utf8').matchAll(new RegExp(`^  '(${NAME})': `, 'gm'))].map((m) => m[1]))
}

/** Missing icons: [name, call sites] */
export function missingIcons(jsDir = JS) {
  const have = builtIcons(jsDir)
  return [...iconRefs(jsDir)].filter(([name]) => !have.has(name))
}

// Lucide icon stroke attributes are all same: attach once to <svg>, omit from fragments.
const STROKE = ' fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"'
function compact(body) {
  let b = body.split(STROKE).join('')
  const g = /^<g>([\s\S]*)<\/g>$/.exec(b)
  if (g && !/<g[ >]/.test(g[1])) b = g[1]
  return b
}

const LICENSE = `// Lucide (https://lucide.dev) — ISC License
// Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT).
// All other copyright (c) for Lucide are held by Lucide Contributors 2022.
// Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby
// granted, provided that the above copyright notice and this permission notice appear in all copies.
// THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL
// IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
// INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN
// AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
// PERFORMANCE OF THIS SOFTWARE.`

function generate(src) {
  const set = JSON.parse(fs.readFileSync(src, 'utf8'))
  const resolve = (name) => {
    if (set.icons[name]) return set.icons[name]
    const a = set.aliases && set.aliases[name]
    return a ? resolve(a.parent) : null
  }
  const names = [...iconRefs().keys()].sort()
  const missing = names.filter((n) => !resolve(n))
  if (missing.length) { console.error('Names not in Lucide: ' + missing.join(', ')); process.exit(1) }
  const rows = names.map((n) => {
    const icon = resolve(n)
    if ((icon.width || set.width || 24) !== 24 || (icon.height || set.height || 24) !== 24) throw new Error('24×24 Icon that is not: ' + n)
    const body = compact(icon.body)
    if (body.includes("'") || body.includes('\\')) throw new Error('Icon with quotes: ' + n)
    return `  '${n}': '${body}',`
  })
  const version = (() => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(src), 'package.json'), 'utf8')).version } catch { return '' } })()
  const text = `// ---- Icon data (auto-generated: node tools/icons.mjs — Do not edit by hand) ----------------------
// Containing only the used ${names.length}. Each value is 24×24 <svg> 's inside (svgIcon adds stroke attributes to <svg>).
// Source: Iconify @iconify-json/lucide${version ? ' ' + version : ''}
${LICENSE}
const ICONS = {
${rows.join('\n')}
}
`
  fs.writeFileSync(OUT, text)
  console.log(`Icons ${names.length} → ${path.relative(ROOT, OUT)} (${Buffer.byteLength(text)} bytes)`)
}

// ---- Page icon bundle: compress all Lucide icons (except hidden) into icon-pack-data.js ----
const PACK_OUT = path.join(JS, 'icon-pack-data.js')
const wrap = (s, n) => s.match(new RegExp(`.{1,${n}}`, 'g')).join('\n')
/** Wrap to within n chars per line without splitting words */
function wrapWords(words, n) {
  const lines = []
  let cur = ''
  for (const w of words) {
    if (cur && cur.length + 1 + w.length > n) { lines.push(cur); cur = w } else cur = cur ? cur + ' ' + w : w
  }
  if (cur) lines.push(cur)
  return lines.join('\n')
}
function generatePack(src, tagsFile) {
  const set = JSON.parse(fs.readFileSync(src, 'utf8'))
  const tags = JSON.parse(fs.readFileSync(tagsFile, 'utf8'))
  const ok = (n) => { const i = set.icons[n]; return !!i && !i.hidden && (i.width || set.width || 24) === 24 && (i.height || set.height || 24) === 24 }
  const names = Object.keys(set.icons).filter(ok).sort()
  const canon = (n, seen = 0) => (ok(n) ? n : set.aliases && set.aliases[n] && seen < 9 ? canon(set.aliases[n].parent, seen + 1) : null)
  const aliases = Object.keys(set.aliases || {}).sort().map((a) => [a, canon(a)]).filter(([a, c]) => c && a !== c)
  const word = (w) => String(w).toLowerCase().trim().replace(/[\s,=\t\n]+/g, ' ').trim()
  let tagged = 0
  const lines = names.map((n) => {
    const body = compact(set.icons[n].body)
    if (/[\t\n`\\]/.test(body) || body.includes('${')) throw new Error('Icon containing unbundlable characters: ' + n)
    const t = [...new Set((Array.isArray(tags[n]) ? tags[n] : []).map(word).filter(Boolean))]
    if (t.length) tagged++
    return body + '\t' + t.join(',')
  })
  const plain = lines.join('\n')
  const packed = zlib.deflateRawSync(Buffer.from(plain), { level: 9 }).toString('base64')
  const ver = (f) => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(f), 'package.json'), 'utf8')).version } catch { return '' } }
  const text = `// ---- Page icon data (auto-generated: node tools/icons.mjs <icons.json> <tags.json> — Do not edit by hand) ------
// All ${names.length} Lucide icons selectable as Page, callout, or Document icons (${tagged} with search terms). The drawing side is page-icons.js.
//  - PAGE_ICON_NAMES    Icon names (separated by blanks and newlines). Order of the bundle below
//  - PAGE_ICON_ALIASES  Old name=Current name (separated by blanks). Values saved under old names are also drawn
//  - PAGE_ICON_PACK     In Name order "24×24 <svg> Inside\\tSearch term,search term…" compressed with deflate-raw by joining with newlines base64
//                       (Plaintext ${Buffer.byteLength(plain)} bytes → Compressed ${Math.ceil(packed.length * 3 / 4)} bytes. atob ignores line breaks)
// Source: Iconify @iconify-json/lucide${ver(src) ? ' ' + ver(src) : ''} · Search terms lucide-static${ver(tagsFile) ? ' ' + ver(tagsFile) : ''} tags.json
${LICENSE}
const PAGE_ICON_NAMES = \`
${wrapWords(names, 118)}
\`
const PAGE_ICON_ALIASES = \`
${wrapWords(aliases.map(([a, c]) => a + '=' + c), 118)}
\`
const PAGE_ICON_PACK = \`
${wrap(packed, 120)}
\`
`
  fs.writeFileSync(PACK_OUT, text)
  console.log(`Page icons ${names.length} (aliases ${aliases.length}) → ${path.relative(ROOT, PACK_OUT)} (${Buffer.byteLength(text)} bytes)`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2]
  if (!arg || arg === '--help') { console.log('node tools/icons.mjs <icons.json> [<tags.json>] | --check'); process.exit(arg ? 0 : 1) }
  if (arg === '--check') {
    const miss = missingIcons()
    if (miss.length) { for (const [n, w] of miss) console.error(`Missing icon: ${n} (${w.join(', ')})`); process.exit(1) }
    console.log(`Icon check: ${builtIcons().size}, none missing`)
  } else {
    generate(arg)
    if (process.argv[3]) generatePack(arg, process.argv[3])
  }
}
