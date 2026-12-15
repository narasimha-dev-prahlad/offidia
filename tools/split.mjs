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
  else if (args[i].startsWith('--')) fail(`모르는 옵션: ${args[i]}`)
  else opt.input = path.resolve(args[i])
}

const warnings = []
const notes = []
function fail(msg) { console.error('Failed: ' + msg); process.exit(2) }

const input = fs.readFileSync(opt.input, 'utf8')
if (input.includes('\r')) fail('입력에 CR(\\r)이 들어 있습니다. LF 파일만 다룹니다.')
// App version: restore build-stamped 'major.minor.revision' to source template 'major.minor.x'. Round-trip check re-stamps it (tools/assemble.mjs)
const stampedVersion = (() => { const m = VERSION_RE.exec(input); return m && /^\d+\.\d+\.\d+$/.test(m[1]) ? m[1] : null })()
const html = stampedVersion ? input.replace(VERSION_RE, () => `\nconst APP_VERSION = '${stampedVersion.replace(/\.\d+$/, '.x')}'`) : input
for (const m of Object.values(MARK)) if (html.includes(m.trim())) fail(`입력에 자리 표시 ${m.trim()} 가 이미 들어 있습니다.`)

// ---- Split shell into three chunks (document, CSS, JS) ----
const docA = html.indexOf(DOC_OPEN)
if (docA < 0) fail('문서 블록(#offidia-doc)의 여는 태그를 찾지 못했습니다.')
const docS = docA + DOC_OPEN.length
const docE = html.indexOf(DOC_CLOSE, docS)
const STYLE_OPEN = '<style>\n'
const cssA = html.indexOf(STYLE_OPEN, docE)
const cssS = cssA + STYLE_OPEN.length
const cssE = html.indexOf('</style>', cssS)
if (docE < 0 || cssA < 0 || cssE < 0) fail('<style> 구역을 찾지 못했습니다.')
const SCRIPT_OPEN = '\n<script>\n'
const jsA = html.indexOf(SCRIPT_OPEN, cssE)
let jsS = jsA + SCRIPT_OPEN.length
let jsE = html.indexOf('</script>', jsS)
if (jsA < 0 || jsE < 0) fail('앱 <script> 구역을 찾지 못했습니다.')
if (jsE !== html.lastIndexOf('</script>')) fail('앱 스크립트 안에 닫는 script 태그 글자가 들어 있습니다(SCRIPT_CLOSE를 써야 합니다).')
for (const [name, s, e] of [['문서', docS, docE], ['CSS', cssS, cssE], ['JS', jsS, jsE]]) {
  if (e > s && html[e - 1] !== '\n') fail(`${name} 구역이 줄바꿈으로 끝나지 않습니다.`)
}
// Wrapper around script ('use strict' + IIFE) stays in shell. Piece files hold only top-level statements inside it.
const WRAP_HEAD = "'use strict';\n(() => {\n"
const WRAP_TAIL = '})();\n'
const body = html.slice(jsS, jsE)
if (body.startsWith(WRAP_HEAD) && body.endsWith(WRAP_TAIL) && body.length > WRAP_HEAD.length + WRAP_TAIL.length) {
  jsS += WRAP_HEAD.length
  jsE -= WRAP_TAIL.length
} else warnings.push("스크립트가 \"'use strict'; (() => { … })();\" 모양으로 시작·끝나지 않습니다. 껍데기를 뼈대로 옮기지 않고 첫/끝 조각에 그대로 둡니다.")

const shell = html.slice(0, docS) + MARK.doc + html.slice(docE, cssS) + MARK.css + html.slice(cssE, jsS) + MARK.js + html.slice(jsE)
const doc = html.slice(docS, docE)
if (doc.trim()) { try { JSON.parse(doc) } catch (e) { warnings.push('문서 블록이 JSON으로 읽히지 않습니다: ' + e.message) } }
else notes.push('문서 블록이 비어 있습니다(src/doc.json도 빈 파일).')

// ---- Cut one section per map ----
function cut(kind, text, entries) {
  const lines = text.split('\n')
  lines.pop() // empty piece after final newline
  const cuts = [] // { name, at }
  let from = 0
  const seenNames = new Set()
  for (const [name, anchor, o = {}] of entries) {
    if (seenNames.has(name)) fail(`split-map: ${kind} "${name}"이(가) 두 번 나옵니다.`)
    seenNames.add(name)
    if (anchor == null) {
      if (cuts.length) fail(`split-map: ${kind} "${name}": 앵커 없는 항목은 맨 처음에만 둘 수 있습니다.`)
      cuts.push({ name, at: 0 }); from = 1
      continue
    }
    const cands = Array.isArray(anchor) ? anchor : [anchor]
    const find = (start, end) => { for (const a of cands) for (let i = start; i < end; i++) if (lines[i].startsWith(a)) return i; return -1 }
    let at = find(from, lines.length)
    if (at < 0) {
      const before = find(0, from)
      const where = cuts.length ? cuts[cuts.length - 1].name : '(없음)'
      if (before >= 0) warnings.push(`${kind}/${name}: 앵커 "${cands[0]}" 가 지도의 순서보다 앞(${before + 1}번째 줄)에 있습니다. 파일을 만들지 않고 그 코드는 앞쪽 파일에 남깁니다. 지도의 순서를 고치세요.`)
      else if (o.optional) notes.push(`${kind}/${name}: 아직 없는 구역(앵커 "${cands[0]}"). 건너뜁니다.`)
      else warnings.push(`${kind}/${name}: 앵커 "${cands[0]}" 를 찾지 못했습니다. 파일을 만들지 않고, 그 자리의 코드는 "${where}" 쪽에 붙습니다.`)
      continue
    }
    const more = cands.reduce((n, a) => n + lines.filter((l, i) => i > at && l.startsWith(a)).length, 0)
    if (more) warnings.push(`${kind}/${name}: 앵커 "${cands[0]}" 가 뒤에 ${more}곳 더 맞습니다. 첫 번째(${at + 1}번째 줄)를 썼습니다. 앵커를 더 길게 적으세요.`)
    const anchorLine = at
    if (kind === 'js') while (at > from && lines[at - 1].startsWith('// ====')) at--
    cuts.push({ name, at })
    from = anchorLine + 1
  }
  const parts = []
  cuts.forEach((c, i) => {
    const end = i + 1 < cuts.length ? cuts[i + 1].at : lines.length
    if (end <= c.at) { notes.push(`${kind}/${c.name}: 내용이 없어 만들지 않습니다.`); return }
    const seg = lines.slice(c.at, end)
    parts.push({ name: c.name, text: seg.join('\n') + '\n', lines: seg.length, seg })
  })
  if (!parts.length && lines.length) fail(`${kind}: 조각이 하나도 만들어지지 않았습니다.`)
  for (const p of parts) {
    if (p.lines <= map.maxLines) continue
    const inner = p.seg.map((l, i) => [i, l]).filter(([i, l]) => i > 0 && /^(\/\/ (----|[A-Z]\d?\. )|\/\* ?----)/.test(l)).map(([, l]) => '      ' + l.slice(0, 60))
    warnings.push(`${kind}/${p.name}: ${p.lines}줄로 ${map.maxLines}줄을 넘습니다. 지도에 앵커를 더해 나누세요.` + (inner.length ? ' 안쪽 구역 주석:\n' + inner.join('\n') : ''))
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
    '# 이어 붙이는 순서(위에서 아래로). 한 줄에 파일 하나. 새 파일은 들어갈 자리에 한 줄 더한다.\n' + parts.map((p) => p.name + '\n').join(''))
}
fs.mkdirSync(opt.out, { recursive: true })
fs.writeFileSync(path.join(opt.out, 'index.html'), shell)
fs.writeFileSync(path.join(opt.out, 'doc.json'), doc)
writeDir(path.join(opt.out, 'css'), '.css', cssParts)
writeDir(path.join(opt.out, 'js'), '.js', jsParts)

// ---- Verify: reassembly must equal input ----
const back = assemble(opt.out, undefined, { version: stampedVersion }).html
if (back !== input) fail('다시 이어 붙인 결과가 입력과 다릅니다(분할기 오류). src를 쓰지 마세요.')

const count = (s) => s.split('\n').length - 1
console.log(`Split: ${path.relative(process.cwd(), opt.input) || opt.input} → ${path.relative(process.cwd(), opt.out) || opt.out}`)
console.log(`  index.html ${count(shell)} lines, doc.json ${count(doc)} lines, css ${cssParts.length} files ${count(html.slice(cssS, cssE))} lines, js ${jsParts.length} files ${count(html.slice(jsS, jsE))} lines`)
for (const [kind, parts] of [['css', cssParts], ['js', jsParts]]) for (const p of parts) console.log(`  ${String(p.lines).padStart(5)}  ${kind}/${p.name}`)
for (const n of notes) console.log('Note: ' + n)
for (const w of warnings) console.warn('Warning: ' + w)
console.log(`Round-trip check: identical (${Buffer.byteLength(input)} bytes${stampedVersion ? `, version ${stampedVersion} → restored to template` : ''})` + (warnings.length ? `, ${warnings.length} warnings` : ''))
if (opt.strict && warnings.length) process.exit(1)
