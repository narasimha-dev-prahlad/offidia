#!/usr/bin/env node
// Emoji image bundle: pick Twemoji SVG of emoji used in src, compress into src/js/twemoji-data.js. Node built-in modules only.
//
//   node tools/twemoji.mjs <svg folder>   Extract only used emoji and rewrite src/js/twemoji-data.js.
//   node tools/twemoji.mjs --check      Check every source emoji is in bundle (build warns on missing)
//
// <svg folder> is Twemoji SVG collection (file name = codepoints, e.g. 1f600.svg).
//   npm pack @twemoji/svg  →  when unpacked: package/
//
// "Used emoji" found in source: all RGI emoji written in src/js/*.js and src/doc.json.
//   Emoji-picker dictionary (EMOJI_DATA in emoji.js), default icons ('📄' · '💡' etc.), and starter-document icons are caught here.
// New emoji in source: rerun this tool. Emoji missing from bundle are drawn with OS font on screen.
//
// Bundle format: in key order (codepoints hex joined by '-', FE0F omitted), join only inside of SVG <svg> with newlines,
// compress with deflate-raw, encode base64. Every image has viewBox 0 0 36 36, so twemoji.js re-applies shell.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src')
const OUT_NAME = 'twemoji-data.js'
const RGI = /\p{RGI_Emoji}/gv

/** Emoji → bundle key. Must match screen side (emojiKey in twemoji.js) */
export const emojiKey = (s) => [...s.replace(/️/g, '')].map((c) => c.codePointAt(0).toString(16)).join('-')

/** Emoji used in source → list of places written */
export function emojiRefs(srcDir = SRC) {
  const refs = new Map()
  const add = (em, where) => { if (!refs.has(em)) refs.set(em, []); refs.get(em).push(where) }
  const jsDir = path.join(srcDir, 'js')
  for (const f of fs.readdirSync(jsDir).filter((f) => f.endsWith('.js') && f !== OUT_NAME).sort()) {
    fs.readFileSync(path.join(jsDir, f), 'utf8').split('\n').forEach((line, i) => {
      for (const m of line.matchAll(RGI)) add(m[0], `js/${f}:${i + 1}`)
    })
  }
  const docFile = path.join(srcDir, 'doc.json')
  if (fs.existsSync(docFile)) {
    let text = fs.readFileSync(docFile, 'utf8')
    try { text = JSON.stringify(JSON.parse(text)) } catch { /* unreadable: use as written */ }
    for (const m of text.matchAll(RGI)) add(m[0], 'doc.json')
  }
  return refs
}

/** Keys in twemoji-data.js */
export function builtEmoji(srcDir = SRC) {
  const file = path.join(srcDir, 'js', OUT_NAME)
  if (!fs.existsSync(file)) return new Set()
  const m = /const EMOJI_KEYS = `([^`]*)`/.exec(fs.readFileSync(file, 'utf8'))
  return new Set(m ? m[1].split(/\s+/).filter(Boolean) : [])
}

/** Missing emoji: [emoji, places written] */
export function missingEmoji(srcDir = SRC) {
  const have = builtEmoji(srcDir)
  return [...emojiRefs(srcDir)].filter(([em]) => !have.has(emojiKey(em)))
}

const LICENSE = `// Illustration: Twemoji (https://github.com/jdecked/twemoji) — Copyright 2019 Twitter, Inc and other contributors.
//   CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
// SVG Optimized build: @twemoji/svg — MIT License, Copyright (c) 2023 Samuel Kopp
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation
// files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy,
// modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
// Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice
// shall be included in all copies or substantial portions of the Software.
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
// WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
// COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`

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

function generate(svgDir) {
  const has = (name) => fs.existsSync(path.join(svgDir, name + '.svg'))
  const hex = (s) => [...s].map((c) => c.codePointAt(0).toString(16)).join('-')
  /** Emoji → SVG file name: as written → Twemoji rule (drop FE0F without ZWJ) → drop all FE0F */
  const fileOf = (em) => [hex(em), hex(em.includes('‍') ? em : em.replace(/️/g, '')), hex(em.replace(/️/g, ''))].find(has)
  const byKey = new Map(), missing = []
  for (const [em, where] of emojiRefs()) {
    const file = fileOf(em), key = emojiKey(em)
    if (!file) { missing.push(`${em} (${where[0]})`); continue }
    if (byKey.has(key) && byKey.get(key) !== file) throw new Error(`Keys overlap: ${key} → ${byKey.get(key)}.svg, ${file}.svg`)
    byKey.set(key, file)
  }
  const keys = [...byKey.keys()].sort()
  const inner = keys.map((k) => {
    const svg = fs.readFileSync(path.join(svgDir, byKey.get(k) + '.svg'), 'utf8').trim()
    const m = /^<svg\b([^>]*)>([\s\S]*)<\/svg>$/.exec(svg)
    if (!m || !/\bviewBox="0 0 36 36"/.test(m[1])) throw new Error(`viewBox 0 0 36 36  is not an <svg>: ${byKey.get(k)}.svg`)
    if (/<(?:text|script|foreignObject|image)\b/i.test(m[2])) throw new Error(`Contains elements that are not included: ${byKey.get(k)}.svg`)
    return m[2].replace(/\s*\n\s*/g, ' ')
  })
  const plain = inner.join('\n')
  const packed = zlib.deflateRawSync(Buffer.from(plain), { level: 9 }).toString('base64')
  const version = (() => { try { return JSON.parse(fs.readFileSync(path.join(svgDir, 'package.json'), 'utf8')).version } catch { return '' } })()
  const text = `// ---- Emoji illustration data (auto-generated: node tools/twemoji.mjs — Do not edit by hand) ----------------
// Twemoji SVGs for the ${keys.length} emoji listed in source (src/js, src/doc.json). The drawing side twemoji.js.
//  - EMOJI_KEYS  Emoji keys (codepoint hex joined by '-', FE0F omitted). Separated by spaces and newlines
//  - EMOJI_PACK  In key order, the inner contents of each SVG's <svg viewBox="0 0 36 36"> joined by newlines and compressed with deflate-raw base64
//                (Plaintext ${plain.length} bytes → Compressed ${Math.ceil(packed.length * 3 / 4)} bytes. atob ignores line breaks)
// Source: @twemoji/svg${version ? ' ' + version : ''}
${LICENSE}
const EMOJI_KEYS = \`
${wrapWords(keys, 118)}
\`
const EMOJI_PACK = \`
${wrap(packed, 120)}
\`
`
  fs.writeFileSync(path.join(SRC, 'js', OUT_NAME), text)
  console.log(`Emoji ${keys.length} → src/js/${OUT_NAME} (${Buffer.byteLength(text)} bytes)`)
  if (missing.length) console.warn(`Emoji missing from Twemoji, drawn with font (${missing.length}): ${missing.join(', ')}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2]
  if (!arg || arg === '--help') { console.log('node tools/twemoji.mjs <svg folder> | --check'); process.exit(arg ? 0 : 1) }
  if (arg === '--check') {
    const miss = missingEmoji()
    if (miss.length) { for (const [em, w] of miss) console.error(`Emoji missing from bundle: ${em} (${w.slice(0, 3).join(', ')}${w.length > 3 ? ' …' : ''})`); process.exit(1) }
    console.log(`Emoji check: ${builtEmoji().size}, none missing`)
  } else generate(path.resolve(arg))
}
