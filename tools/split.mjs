#!/usr/bin/env node
// offidia.html → src/ (splitter). Use to unfold changes received as single file (merge results etc.) back into src layout.
//
//   node tools/split.mjs [offidia.html] [--out src] [--strict]
//
// - Cut points come from anchors in tools/split-map.mjs (leading text of section comments). No line numbers.
// - Missing anchor warns; code there joins immediately preceding file (no code left homeless).
// - Content unchanged, byte for byte. After writing, reassemble and verify bytes match input (fail if not).
// - Overwrites existing pieces in src/css, src/js plus order.txt, src/index.html, src/doc.json.
//   Unbuilt src-side edits would vanish; first check with node tools/build.mjs --check.
// - User document in input becomes src/doc.json (starter document). Run only on distribution builds.
// - --strict: exit nonzero if any warning.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MARK, DOC_OPEN, DOC_CLOSE, VERSION_RE, assemble } from './assemble.mjs'
import * as map from './split-map.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const opt = { input: path.join(root, 'offidia.html'), out: path.join(root, 'src'), strict: false }
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') opt.out = path.resolve(args[++i])
  else if (args[i] === '--strict') opt.strict = true
  else if (args[i].startsWith('--')) fail(`Unknown option: ${args[i]}`)
  else opt.input = path.resolve(args[i])
}

const warnings = []
const notes = []
function fail(msg) { console.error('Failed: ' + msg); process.exit(2) }

const input = fs.readFileSync(opt.input, 'utf8')
if (input.includes('\r')) fail('in the input CR(\\r)is included. Only LF files are handled.')
// App version: restore build-stamped 'major.minor.revision' to source template 'major.minor.x'. Round-trip check re-stamps it (tools/assemble.mjs)
const stampedVersion = (() => { const m = VERSION_RE.exec(input); return m && /^\d+\.\d+\.\d+$/.test(m[1]) ? m[1] : null })()
const html = stampedVersion ? input.replace(VERSION_RE, () => `\nconst APP_VERSION = '${stampedVersion.replace(/\.\d+$/, '.x')}'`) : input
for (const m of Object.values(MARK)) if (html.includes(m.trim())) fail(`Input already contains the placeholder ${m.trim()}.`)

// ---- Split shell into three chunks (document, CSS, JS) ----
const docA = html.indexOf(DOC_OPEN)
if (docA < 0) fail('Opening tag for document block (#offidia-doc) not found.')
const docS = docA + DOC_OPEN.length
const docE = html.indexOf(DOC_CLOSE, docS)
const STYLE_OPEN = '<style>\n'
const cssA = html.indexOf(STYLE_OPEN, docE)
const cssS = cssA + STYLE_OPEN.length
const cssE = html.indexOf('</style>', cssS)
if (docE < 0 || cssA < 0 || cssE < 0) fail('<style> Section not found.')
const SCRIPT_OPEN = '\n<script>\n'
const jsA = html.indexOf(SCRIPT_OPEN, cssE)
let jsS = jsA + SCRIPT_OPEN.length
let jsE = html.indexOf('</script>', jsS)
if (jsA < 0 || jsE < 0) fail('App <script> section not found.')
if (jsE !== html.lastIndexOf('</script>')) fail('App script contains closing script tag text (must use SCRIPT_CLOSE).')
for (const [name, s, e] of [['Document', docS, docE], ['CSS', cssS, cssE], ['JS', jsS, jsE]]) {
  if (e > s && html[e - 1] !== '\n') fail(`${name} Section does not end with a newline.`)
}
// Wrapper around script ('use strict' + IIFE) stays in shell. Piece files hold only top-level statements inside it.
const WRAP_HEAD = "'use strict';\n(() => {\n"
const WRAP_TAIL = '})();\n'
const body = html.slice(jsS, jsE)
if (body.startsWith(WRAP_HEAD) && body.endsWith(WRAP_TAIL) && body.length > WRAP_HEAD.length + WRAP_TAIL.length) {
  jsS += WRAP_HEAD.length
  jsE -= WRAP_TAIL.length
} else warnings.push("Script \"'use strict'; (() => { … })();\"  does not start and end in that form. The shell is not moved into the skeleton; the first/last pieces are left as-is.")

const shell = html.slice(0, docS) + MARK.doc + html.slice(docE, cssS) + MARK.css + html.slice(cssE, jsS) + MARK.js + html.slice(jsE)
const doc = html.slice(docS, docE)
if (doc.trim()) { try { JSON.parse(doc) } catch (e) { warnings.push('Document block could not be parsed as JSON: ' + e.message) } }
else notes.push('Document block is empty (src/doc.json is also an empty file).')

// ---- Cut one section per map ----
function cut(kind, text, entries) {
  const lines = text.split('\n')
  lines.pop() // empty piece after final newline
  const cuts = [] // { name, at }
  let from = 0
  const seenNames = new Set()
  for (const [name, anchor, o = {}] of entries) {
    if (seenNames.has(name)) fail(`split-map: ${kind} "${name}" appears twice.`)
    seenNames.add(name)
    if (anchor == null) {
      if (cuts.length) fail(`split-map: ${kind} "${name}": Items without an anchor can only be placed at the very beginning.`)
      cuts.push({ name, at: 0 }); from = 1
      continue
    }
    const cands = Array.isArray(anchor) ? anchor : [anchor]
    const find = (start, end) => { for (const a of cands) for (let i = start; i < end; i++) if (lines[i].startsWith(a)) return i; return -1 }
    let at = find(from, lines.length)
    if (at < 0) {
      const before = find(0, from)
      const where = cuts.length ? cuts[cuts.length - 1].name : '(None)'
      if (before >= 0) warnings.push(`${kind}/${name}: Anchor "${cands[0]}" is before its place in the map order (${before + 1}th line). No file is created and that code stays in the earlier file. Fix the map order.`)
      else if (o.optional) notes.push(`${kind}/${name}: Section does not exist yet (anchor "${cands[0]}"). Skipping.`)
      else warnings.push(`${kind}/${name}: Anchor "${cands[0]}" not found. No file is created, and the code at that spot goes to "${where}".`)
      continue
    }
    const more = cands.reduce((n, a) => n + lines.filter((l, i) => i > at && l.startsWith(a)).length, 0)
    if (more) warnings.push(`${kind}/${name}: Anchor "${cands[0]}" also matches ${more} more places later. Used the first (${at + 1}th line). Make the anchor longer.`)
    const anchorLine = at
    if (kind === 'js') while (at > from && lines[at - 1].startsWith('// ====')) at--
    cuts.push({ name, at })
    from = anchorLine + 1
  }
  const parts = []
  cuts.forEach((c, i) => {
    const end = i + 1 < cuts.length ? cuts[i + 1].at : lines.length
    if (end <= c.at) { notes.push(`${kind}/${c.name}: No content, so not creating.`); return }
    const seg = lines.slice(c.at, end)
    parts.push({ name: c.name, text: seg.join('\n') + '\n', lines: seg.length, seg })
  })
  if (!parts.length && lines.length) fail(`${kind}: No pieces were created.`)
  for (const p of parts) {
    if (p.lines <= map.maxLines) continue
    const inner = p.seg.map((l, i) => [i, l]).filter(([i, l]) => i > 0 && /^(\/\/ (----|[A-Z]\d?\. )|\/\* ?----)/.test(l)).map(([, l]) => '      ' + l.slice(0, 60))
    warnings.push(`${kind}/${p.name}: ${p.lines}exceeds ${map.maxLines} lines. Add anchors to the map to split it.` + (inner.length ? ' inner section comment:\n' + inner.join('\n') : ''))
  }
  return parts
}

const cssParts = cut('css', html.slice(cssS, cssE), map.css)
const jsParts = cut('js', html.slice(jsS, jsE), map.js)

// ---- Write ----
function writeDir(dir, ext, parts) {
  fs.mkdirSync(dir, { recursive: true })
  for (const f of fs.readdirSync(dir)) if (f.endsWith(ext) || f === 'order.txt') fs.unlinkSync(path.join(dir, f))
  for (const p of parts) fs.writeFileSync(path.join(dir, p.name), p.text)
  fs.writeFileSync(path.join(dir, 'order.txt'),
    '# Concatenation order (top to bottom). One file per line. Add one line for a new file at the place it belongs.\n' + parts.map((p) => p.name + '\n').join(''))
}
fs.mkdirSync(opt.out, { recursive: true })
fs.writeFileSync(path.join(opt.out, 'index.html'), shell)
fs.writeFileSync(path.join(opt.out, 'doc.json'), doc)
writeDir(path.join(opt.out, 'css'), '.css', cssParts)
writeDir(path.join(opt.out, 'js'), '.js', jsParts)

// ---- Verify: reassembly must equal input ----
const back = assemble(opt.out, undefined, { version: stampedVersion }).html
if (back !== input) fail('Reassembled result differs from input (splitter error). Do not write src.')

const count = (s) => s.split('\n').length - 1
console.log(`Split: ${path.relative(process.cwd(), opt.input) || opt.input} → ${path.relative(process.cwd(), opt.out) || opt.out}`)
console.log(`  index.html ${count(shell)} lines, doc.json ${count(doc)} lines, css ${cssParts.length} files ${count(html.slice(cssS, cssE))} lines, js ${jsParts.length} files ${count(html.slice(jsS, jsE))} lines`)
for (const [kind, parts] of [['css', cssParts], ['js', jsParts]]) for (const p of parts) console.log(`  ${String(p.lines).padStart(5)}  ${kind}/${p.name}`)
for (const n of notes) console.log('Note: ' + n)
for (const w of warnings) console.warn('Warning: ' + w)
console.log(`Round-trip check: identical (${Buffer.byteLength(input)} bytes${stampedVersion ? `, version ${stampedVersion} → restored to template` : ''})` + (warnings.length ? `, ${warnings.length} warnings` : ''))
if (opt.strict && warnings.length) process.exit(1)
