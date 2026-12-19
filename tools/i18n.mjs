#!/usr/bin/env node
// i18n dictionary check · tidy. Node built-in modules only.
//
//   node tools/i18n.mjs                 Report: used keys, missing translations per language, unused translations, Korean strings not wrapped in tt()
//   node tools/i18n.mjs --check         Above report + exit 1 on problems (including missing translations, unwrapped Korean)
//   node tools/i18n.mjs --sync          Rewrite dictionary files (src/js/i18n-<lang>.js): group by file where source first appears,
//                                       placeholder missing keys as null, drop keys unused in source
//   node tools/i18n.mjs --merge <lang> <fragment.json>…   Merge { "Source": "Translation" } fragments into dictionary (existing different translation: warn and keep). Use with --sync
//   node tools/i18n.mjs --missing <lang>              Show missing sources as { "Source text": null } JSON (for handing off translation)
//   node tools/i18n.mjs --merge-demo <lang> <fragment.json>…  Merge into starter-document (demo) dictionary (src/js/demo-<lang>.js). Use with --sync
//   node tools/i18n.mjs --missing-demo <lang>         Show missing starter-document sources as JSON
//   --all  Show all unwrapped Korean strings (default: first few)      --src <folder>  Another src folder
//
// Rules (same as src/js/i18n.js header comment)
// - Write screen text as tt('Korean source text', vars?, ctx?); ttParts('Source text', nodes, ctx?) inserting elements mid-sentence uses same key. First arg is string literal (placeholders are {name}). With ctx, dictionary key is 'Context::Source text'.
// - Korean strings that stay untranslated (input patterns, search keywords, etc.) get // i18n-ignore on that line. kw: values and emoji-dictionary keywords are skipped automatically.
// - Using function name tt as local variable · parameter breaks translation inside → error.
// - Write starter document (src/doc.json) in Korean; per-language demo dictionary demo-<lang>.js translates text wholesale (rules in "Starter document" comment in src/js/i18n.js).
//   Dictionary src is fingerprint of doc.json text; after editing doc.json, re-sync with --sync. Text-bearing images · files (svg · csv …) get per-language copies in assets.
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HANGUL = /[\uAC00-\uD7A3\u3130-\u31CE]/
const SKIP_FILES = new Set(['icons-data.js', 'twemoji-data.js', 'icon-pack-data.js'])
const KEYWORDS_BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof'])

// ---- Tiny JS lexer: strings · templates · names · symbols. Comments and regexes are skipped ----
function lex(src, from = 0, to = src.length, one = false) {
  const toks = []
  let i = from
  const last = () => toks[toks.length - 1]
  const regexOk = () => {
    const t = last()
    if (!t) return true
    if (t.type === 'punc') return !')]'.includes(t.v)
    if (t.type === 'ident') return KEYWORDS_BEFORE_REGEX.has(t.v)
    return false
  }
  while (i < to) {
    const c = src[i]
    if (c === '/' && src[i + 1] === '/') { while (i < to && src[i] !== '\n') i++; continue }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? to : e + 2; continue }
    if (/\s/.test(c)) { i++; continue }
    if (c === '"' || c === "'") {
      const s = i++
      while (i < to && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1
      i++
      toks.push({ type: 'str', s, e: i, raw: src.slice(s, i) })
      continue
    }
    if (c === '`') {
      const s = i++
      const parts = [], exprs = []
      let ps = i
      while (i < to && src[i] !== '`') {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === '$' && src[i + 1] === '{') {
          parts.push([ps, i])
          const es = i + 2
          let depth = 1
          i += 2
          // Skip strings · templates · comments inside expression to find matching }
          while (i < to && depth) {
            const d = src[i]
            if (d === '"' || d === "'") { i++; while (i < to && src[i] !== d && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1; i++; continue }
            if (d === '`') { const sub = lex(src, i, to, true); const t = sub[0]; i = t ? t.e : to; continue }
            if (d === '/' && src[i + 1] === '/') { while (i < to && src[i] !== '\n') i++; continue }
            if (d === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? to : e + 2; continue }
            if (d === '{') depth++
            else if (d === '}') depth--
            i++
          }
          exprs.push([es, i - 1])
          ps = i
          continue
        }
        i++
      }
      parts.push([ps, i])
      i++
      toks.push({ type: 'tpl', s, e: i, raw: src.slice(s, i), parts, exprs })
      if (one) return toks
      continue
    }
    if (c === '/' && regexOk()) {
      i++
      let cls = false
      while (i < to && src[i] !== '\n') {
        if (src[i] === '\\') { i += 2; continue }
        if (src[i] === '[') cls = true
        else if (src[i] === ']') cls = false
        else if (src[i] === '/' && !cls) break
        i++
      }
      i++
      while (i < to && /[a-z]/i.test(src[i])) i++
      toks.push({ type: 'regex', s: i, e: i })
      continue
    }
    if (/[\w$]/.test(c)) {
      const s = i
      while (i < to && /[\w$]/.test(src[i])) i++
      toks.push({ type: 'ident', v: src.slice(s, i), s, e: i })
      continue
    }
    toks.push({ type: 'punc', v: c, s: i, e: i + 1 })
    i++
  }
  return toks
}
const SIMPLE_ESC = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0', '\\': '\\', "'": "'", '"': '"', '`': '`' }
function evalLit(raw) {
  const q = raw[0]
  if ((q !== '"' && q !== "'" && q !== '`') || raw[raw.length - 1] !== q) return vm.runInNewContext(raw)
  const body = raw.slice(1, -1)
  if (!body.includes('\\')) return q === '`' ? body.replace(/\r\n?/g, '\n') : body
  if (q === '"') { try { return JSON.parse(raw) } catch { /* fall through */ } }
  let out = ''
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch !== '\\') { out += ch; continue }
    const n = body[++i]
    if (n == null) throw new SyntaxError('Unterminated escape')
    if (n === '\n') continue
    if (n === '\r') { if (body[i + 1] === '\n') i++; continue }
    if (n in SIMPLE_ESC) { out += SIMPLE_ESC[n]; continue }
    if (n === 'x') { const h = body.slice(i + 1, i + 3); if (/^[0-9a-fA-F]{2}$/.test(h)) { out += String.fromCharCode(parseInt(h, 16)); i += 2; continue } }
    if (n === 'u') {
      if (body[i + 1] === '{') { const e = body.indexOf('}', i + 2); if (e > i + 2) { out += String.fromCodePoint(parseInt(body.slice(i + 2, e), 16)); i = e; continue } }
      else { const h = body.slice(i + 1, i + 5); if (/^[0-9a-fA-F]{4}$/.test(h)) { out += String.fromCharCode(parseInt(h, 16)); i += 4; continue } }
    }
    return vm.runInNewContext(raw)
  }
  return q === '`' ? out.replace(/\r\n?/g, '\n') : out
}
/** Is toks[k] inside a console.log/warn/error/info/debug( … ) argument? */
function inConsole(toks, k) {
  let depth = 0
  for (let j = k - 1, n = 0; j >= 0 && n < 400; j--, n++) {
    const u = toks[j]
    if (u.type !== 'punc') continue
    if (')]}'.includes(u.v)) depth++
    else if ('([{'.includes(u.v)) {
      if (depth) { depth--; continue }
      if (u.v !== '(') return false
      const m = toks[j - 1], dot = toks[j - 2], obj = toks[j - 3]
      if (m && m.type === 'ident' && /^(log|warn|error|info|debug)$/.test(m.v) && dot && dot.v === '.' && obj && obj.v === 'console') return true
      return false
    }
  }
  return false
}
function makeLineOf(src) {
  const starts = [0]
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) starts.push(i + 1)
  return (pos) => {
    let lo = 0, hi = starts.length - 1
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid - 1 }
    return lo + 1
  }
}

/** Scan one file → { calls: [{key, line}], errors: [...], loose: [{line, text}] } */
function scanFile(name, src) {
  const calls = [], errors = [], loose = []
  const lines = src.split('\n')
  const lineOf = makeLineOf(src)
  const ignored = (pos) => /i18n-ignore/.test(lines[lineOf(pos) - 1] || '')
  const isCatalog = /^(i18n|demo)-[\w-]+\.js$/.test(name)
  if (isCatalog) return { calls, errors, loose }
  const walk = (toks) => {
    const used = new Set()
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k]
      if (t.type === 'ident' && (t.v === 'tt' || t.v === 'ttParts') && toks[k + 1] && toks[k + 1].v === '(') {
        const prev = toks[k - 1]
        if (prev && (prev.v === '.' || (prev.type === 'ident' && prev.v === 'function'))) continue
        const a = toks[k + 2]
        const where = `${name}:${lineOf(t.s)}`
        if (ignored(t.s)) continue // Wrapper passing through received source (tt inside ttParts, etc.)
        if (!a || !(a.type === 'str' || (a.type === 'tpl' && !a.exprs.length))) { errors.push(`${where}: ${t.v}()'s first argument is not a string literal`); continue }
        let key
        try { key = evalLit(a.raw) } catch { errors.push(`${where}: ${t.v}()'s first argument could not be read`); continue }
        used.add(a)
        // Third arg (ctx): count commas at paren depth 0
        let depth = 0, commas = 0, ctx = null
        for (let j = k + 3; j < toks.length; j++) {
          const u = toks[j]
          if (u.type === 'punc') {
            if ('([{'.includes(u.v)) depth++
            else if (')]}'.includes(u.v)) { if (depth === 0) break; depth-- }
            else if (u.v === ',' && depth === 0) {
              commas++
              if (commas === 2) { const c = toks[j + 1]; if (c && c.type === 'str') { try { ctx = evalLit(c.raw); used.add(c) } catch { /* keep as-is */ } } }
            }
          }
        }
        calls.push({ key: ctx ? ctx + '::' + key : key, line: lineOf(t.s) })
        continue
      }
      // Is tt used as a local name?
      if (t.type === 'ident' && t.v === 'tt') {
        const prev = toks[k - 1], next = toks[k + 1]
        const decl = prev && prev.type === 'ident' && ['const', 'let', 'var'].includes(prev.v)
        const arrow = next && next.v === '=' && toks[k + 2] && toks[k + 2].v === '>'
        const param = prev && (prev.v === '(' || prev.v === ',') && next && (next.v === ',' || next.v === ')' || next.v === '=') && (() => {
          // Is this paren a parameter list: followed by => after close, or preceded by function name
          let depth = 0, j = k
          for (; j < toks.length; j++) { const u = toks[j]; if (u.v === '(') depth++; else if (u.v === ')') { if (depth === 0) break; depth-- } }
          const after = toks[j + 1], after2 = toks[j + 2]
          if (after && after.v === '=' && after2 && after2.v === '>') return true
          if (after && after.v === '{') { // function f(a, tt) { … } form
            let d = 0, o = k
            for (; o >= 0; o--) { const u = toks[o]; if (u.v === ')') d++; else if (u.v === '(') { if (d === 0) break; d-- } }
            const b1 = toks[o - 1], b2 = toks[o - 2]
            return !!(b1 && ((b1.type === 'ident' && b2 && b2.v === 'function') || b1.v === 'function'))
          }
          return false
        })()
        if (decl || arrow || param) errors.push(`${name}:${lineOf(t.s)}: Name tt is used as a local name (the translation function tt is shadowed)`)
      }
    }
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k]
      if (t.type === 'tpl') for (const [s, e] of t.exprs) walk(lex(src, s, e))
      if (isCatalog || used.has(t)) continue
      const texts = t.type === 'str' ? [[t.s, t.e]] : t.type === 'tpl' ? t.parts : []
      if (!texts.some(([s, e]) => HANGUL.test(src.slice(s, e)))) continue
      if (ignored(t.s)) continue
      const p1 = toks[k - 1], p2 = toks[k - 2], p3 = toks[k - 3]
      if (p1 && p1.v === ':' && p2 && p2.type === 'ident' && p2.v === 'kw') continue // search keyword
      if (name === 'emoji.js' && p1 && p1.v === ',' && p2 && p2.type === 'str' && p3 && p3.v === '[') continue // [emoji, 'keyword', category]
      if (inConsole(toks, k)) continue // developer console text
      loose.push({ line: lineOf(t.s), text: t.raw.length > 90 ? t.raw.slice(0, 87) + '…' : t.raw })
    }
  }
  walk(lex(src))
  return { calls, errors, loose }
}

function loadCatalogs(jsDir) {
  const out = {}
  for (const f of fs.readdirSync(jsDir)) {
    const m = /^i18n-([\w-]+)\.js$/.exec(f)
    if (!m) continue
    const text = fs.readFileSync(path.join(jsDir, f), 'utf8')
    const ctx = { I18N: {} }
    try { vm.runInNewContext(text, ctx, { filename: f }) } catch (e) { throw new Error(`${f}: Could not read: ${e.message}`) }
    out[m[1]] = { file: path.join(jsDir, f), text, dict: ctx.I18N[m[1]] || {} }
  }
  return out
}
const slots = (s) => new Set((String(s).match(/\{\w+\}/g) || []))
const sameSlots = (a, b) => { const x = slots(a), y = slots(b); return x.size === y.size && [...x].every((v) => y.has(v)) }

// ---- Starter document (demo) dictionary ----
// Fingerprint made with same function as app (read core-base.js cyrb53 as-is)
function loadCyrb53(jsDir) {
  const m = /^function cyrb53[\s\S]*?^}/m.exec(fs.readFileSync(path.join(jsDir, 'core-base.js'), 'utf8'))
  if (!m) throw new Error('core-base.js could not find cyrb53 in')
  return vm.runInNewContext(m[0] + '\ncyrb53')
}
/** data URL holding text (svg · csv …) → that text, else null */
function dataText(src) {
  const m = /^data:([^;,]+)((?:;[^,]*)?),(.*)$/s.exec(String(src))
  if (!m || !/^(image\/svg\+xml|text\/|application\/(json|xml))/.test(m[1])) return null
  try { return /;base64/.test(m[2]) ? Buffer.from(m[3], 'base64').toString('utf8') : decodeURIComponent(m[3]) } catch { return null }
}
/** doc.json → { print, strings: Map(source → group name), textAssets: [id…] (text assets containing Hangul) } */
function demoSource(srcDir) {
  const jsDir = path.join(srcDir, 'js')
  const file = path.join(srcDir, 'doc.json')
  const text = fs.readFileSync(file, 'utf8').trim()
  const cyrb53 = loadCyrb53(jsDir)
  const doc = JSON.parse(text)
  const strings = new Map()
  const walk = (v, group) => {
    if (typeof v === 'string') { if (HANGUL.test(v) && !strings.has(v)) strings.set(v, group); return }
    if (Array.isArray(v)) { for (const x of v) walk(x, group); return }
    if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x, group)
  }
  const GROUP = { trash: 'Trash', templates: 'Template', history: 'Version history' }
  for (const [k, v] of Object.entries(doc)) {
    if (k === 'assets') continue
    if (k === 'pages' && Array.isArray(v)) { for (const p of v) walk(p, `${p.id} ${p.title || ''}`.trim()); continue }
    walk(v, GROUP[k] || 'Document')
  }
  const textAssets = Object.entries(doc.assets || {}).filter(([, s]) => { const t = dataText(s); return t != null && HANGUL.test(t) }).map(([k]) => k)
  return { print: text.length + ':' + cyrb53(text).toString(36), strings, textAssets, assetIds: new Set(Object.keys(doc.assets || {})) }
}
function loadDemoCatalogs(jsDir) {
  const out = {}
  for (const f of fs.readdirSync(jsDir)) {
    const m = /^demo-([\w-]+)\.js$/.exec(f)
    if (!m) continue
    const text = fs.readFileSync(path.join(jsDir, f), 'utf8')
    const ctx = { DEMO_I18N: {} }
    try { vm.runInNewContext(text, ctx, { filename: f }) } catch (e) { throw new Error(`${f}: Could not read: ${e.message}`) }
    const L = ctx.DEMO_I18N[m[1]] || {}
    out[m[1]] = { file: path.join(jsDir, f), text, src: String(L.src || ''), t: L.t || {}, assets: L.assets || {} }
  }
  return out
}
/** Per language: missing translations, unused translations, fingerprint mismatch, untranslated text assets */
export function demoReport(srcDir) {
  const D = demoSource(srcDir)
  const catalogs = loadDemoCatalogs(path.join(srcDir, 'js'))
  const langs = {}
  for (const [lang, cat] of Object.entries(catalogs)) {
    const missing = [...D.strings.keys()].filter((k) => typeof cat.t[k] !== 'string' || cat.t[k] === '')
    const unused = Object.keys(cat.t).filter((k) => !D.strings.has(k) && !D.strings.has(k.replace(/^[\w-]+::/, '')))
    const bad = Object.entries(cat.t).filter(([, v]) => v != null && typeof v !== 'string').map(([k]) => `demo-${lang}: "${k}": Translation value is not a string`)
    const missingAssets = D.textAssets.filter((k) => typeof cat.assets[k] !== 'string')
    const unusedAssets = Object.keys(cat.assets).filter((k) => !D.assetIds.has(k))
    langs[lang] = { missing, unused, bad, stale: cat.src !== D.print, missingAssets, unusedAssets }
  }
  return { ...D, catalogs, langs }
}
const demoProblems = (L) => L.missing.length || L.stale || L.missingAssets.length
function writeDemoCatalog(lang, cat, D) {
  const head = cat.text.slice(0, cat.text.indexOf(`DEMO_I18N.${lang} = {`))
  let body = '', group = null
  const ctxKeys = Object.keys(cat.t).filter((k) => /^[\w-]+::/.test(k) && D.strings.has(k.replace(/^[\w-]+::/, '')))
  for (const [k, g] of D.strings) {
    if (g !== group) { body += `${body ? '\n' : ''}    // ${g}\n`; group = g }
    body += `    ${q(k)}: ${val(cat.t[k])},\n`
    for (const c of ctxKeys) if (c.replace(/^[\w-]+::/, '') === k) body += `    ${q(c)}: ${val(cat.t[c])},\n`
  }
  const assets = Object.keys(cat.assets).filter((k) => D.assetIds.has(k)).map((k) => `    ${q(k)}: ${q(cat.assets[k])},\n`).join('')
  fs.writeFileSync(cat.file, `${head}DEMO_I18N.${lang} = {\n  src: ${q(D.print)},\n  t: {\n${body}  },\n  assets: {\n${assets}  },\n}\n`)
}

/** Whole src folder report */
export function i18nReport(srcDir) {
  const jsDir = path.join(srcDir, 'js')
  const order = fs.readFileSync(path.join(jsDir, 'order.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  const keys = new Map() // key → [file:line…] (first-seen order)
  const errors = [], loose = []
  for (const f of order) {
    if (SKIP_FILES.has(f)) continue
    const r = scanFile(f, fs.readFileSync(path.join(jsDir, f), 'utf8'))
    errors.push(...r.errors)
    for (const c of r.calls) { if (!keys.has(c.key)) keys.set(c.key, []); keys.get(c.key).push(`${f}:${c.line}`) }
    for (const l of r.loose) loose.push({ file: f, ...l })
  }
  const catalogs = loadCatalogs(jsDir)
  const langs = {}
  for (const [lang, cat] of Object.entries(catalogs)) {
    const missing = [], bad = []
    for (const k of keys.keys()) {
      const v = cat.dict[k]
      if (v == null || v === '') { missing.push(k); continue }
      const forms = typeof v === 'object' ? Object.values(v) : [v]
      if (typeof v === 'object' && v.other == null) bad.push(`${lang}: "${k}": Plural has no other`)
      for (const s of forms) if (typeof s !== 'string') bad.push(`${lang}: "${k}": Translation value is not a string`)
      // Placeholders: translation must not use {name} absent from source (plural may drop number)
      const src = slots(k.replace(/^[\w-]+::/, ''))
      for (const s of forms) for (const x of slots(s)) if (!src.has(x)) bad.push(`${lang}: "${k}": Placeholder not in source text ${x}`)
      if (typeof v === 'string' && !sameSlots(k.replace(/^[\w-]+::/, ''), v)) bad.push(`${lang}: "${k}": Placeholder differs from source text → "${v}"`)
    }
    const unused = Object.keys(cat.dict).filter((k) => !keys.has(k))
    langs[lang] = { missing, unused, bad }
    errors.push(...bad)
  }
  let demo = null
  if (fs.existsSync(path.join(srcDir, 'doc.json'))) { demo = demoReport(srcDir); for (const L of Object.values(demo.langs)) errors.push(...L.bad) }
  return { keys, errors, loose, langs, catalogs, order, demo }
}

// ---- Rewrite dictionary files ----
const q = (s) => (String(s).includes("'") && !/["\\\n\r\t\u2028\u2029]/.test(s) ? JSON.stringify(String(s)) : qs(s))
const qs = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') + "'"
const val = (v) => (v == null ? 'null' : typeof v === 'string' ? q(v) : '{ ' + Object.entries(v).map(([k, s]) => `${k}: ${q(s)}`).join(', ') + ' }')
function writeCatalog(lang, cat, keys) {
  const head = cat.text.slice(0, cat.text.indexOf(`I18N.${lang} = {`))
  let body = '', file = ''
  for (const [k, where] of keys) {
    const f = where[0].split(':')[0]
    if (f !== file) { body += `${body ? '\n' : ''}  // ${f}\n`; file = f }
    body += `  ${q(k)}: ${val(cat.dict[k])},\n`
  }
  fs.writeFileSync(cat.file, `${head}I18N.${lang} = {\n${body}}\n`)
}

// ---- Commands ----
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const args = process.argv.slice(2)
  const opt = { src: path.join(root, 'src'), check: false, sync: false, all: false, merge: null, missing: null, mergeDemo: null, missingDemo: null }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--check') opt.check = true
    else if (a === '--sync') opt.sync = true
    else if (a === '--all') opt.all = true
    else if (a === '--src') opt.src = path.resolve(args[++i])
    else if (a === '--missing') opt.missing = args[++i]
    else if (a === '--merge') { opt.merge = { lang: args[++i], files: [] }; while (args[i + 1] && !args[i + 1].startsWith('--')) opt.merge.files.push(args[++i]) }
    else if (a === '--missing-demo') opt.missingDemo = args[++i]
    else if (a === '--merge-demo') { opt.mergeDemo = { lang: args[++i], files: [] }; while (args[i + 1] && !args[i + 1].startsWith('--')) opt.mergeDemo.files.push(args[++i]) }
    else { console.error(`Unknown option: ${a}`); process.exit(2) }
  }
  let r
  try { r = i18nReport(opt.src) } catch (e) { console.error(e.message); process.exit(2) }

  if (opt.missing) {
    const L = r.langs[opt.missing]
    if (!L) { console.error(`No dictionary: i18n-${opt.missing}.js`); process.exit(2) }
    console.log(JSON.stringify(Object.fromEntries(L.missing.map((k) => [k, null])), null, 2))
    process.exit(0)
  }
  if (opt.missingDemo) {
    const L = r.demo && r.demo.langs[opt.missingDemo]
    if (!L) { console.error(`No demo dictionary: demo-${opt.missingDemo}.js`); process.exit(2) }
    console.log(JSON.stringify(Object.fromEntries(L.missing.map((k) => [k, null])), null, 2))
    process.exit(0)
  }
  if (opt.mergeDemo) {
    const cat = r.demo && r.demo.catalogs[opt.mergeDemo.lang]
    if (!cat) { console.error(`No demo dictionary: demo-${opt.mergeDemo.lang}.js`); process.exit(2) }
    let added = 0
    for (const f of opt.mergeDemo.files) {
      const frag = JSON.parse(fs.readFileSync(f, 'utf8'))
      for (const [k, v] of Object.entries(frag)) {
        if (v == null || v === '') continue
        const cur = cat.t[k]
        if (cur != null && cur !== '' && cur !== v) { console.log(`Overlap (kept as-is): ${JSON.stringify(k)}: ${JSON.stringify(cur)} ↔ ${JSON.stringify(v)} (${path.basename(f)})`); continue }
        if (cur == null || cur === '') { cat.t[k] = v; added++ }
      }
    }
    console.log(`demo-${opt.mergeDemo.lang}: merged ${added}`)
    if (!opt.sync) { writeDemoCatalog(opt.mergeDemo.lang, cat, { ...r.demo, print: cat.src, strings: new Map([...r.demo.strings, ...Object.keys(cat.t).filter((k) => !r.demo.strings.has(k) && !/^[\w-]+::/.test(k)).map((k) => [k, '(Not used in starter Document)'])]) }); console.log('(merged without --sync: fingerprint and unused keys kept as-is)'); r = i18nReport(opt.src) }
  }
  if (opt.merge) {
    const cat = r.catalogs[opt.merge.lang]
    if (!cat) { console.error(`No dictionary: i18n-${opt.merge.lang}.js`); process.exit(2) }
    let added = 0
    for (const f of opt.merge.files) {
      const frag = JSON.parse(fs.readFileSync(f, 'utf8'))
      for (const [k, v] of Object.entries(frag)) {
        if (v == null || v === '') continue
        const cur = cat.dict[k]
        if (cur != null && JSON.stringify(cur) !== JSON.stringify(v)) { console.log(`Overlap (kept as-is): ${JSON.stringify(k)}: ${JSON.stringify(cur)} ↔ ${JSON.stringify(v)} (${path.basename(f)})`); continue }
        if (cur == null) { cat.dict[k] = v; added++ }
      }
    }
    console.log(`${opt.merge.lang}: merged ${added}`)
    if (!opt.sync) { writeCatalog(opt.merge.lang, cat, new Map([...r.keys, ...Object.keys(cat.dict).filter((k) => !r.keys.has(k)).map((k) => [k, ['(Not used in source):0']])])); console.log('(merged without --sync: unused keys kept too)') }
  }
  if (opt.sync) {
    for (const [lang, cat] of Object.entries(r.catalogs)) {
      writeCatalog(lang, cat, r.keys)
      const L = r.langs[lang]
      const miss = [...r.keys.keys()].filter((k) => cat.dict[k] == null || cat.dict[k] === '').length
      console.log(`${path.relative(process.cwd(), cat.file)}: tidied to ${r.keys.size} keys (missing translations ${miss}, removed keys ${L.unused.length})`)
      if (L.unused.length) console.log('  Removed keys: ' + L.unused.slice(0, 20).map((k) => JSON.stringify(k)).join(', ') + (L.unused.length > 20 ? ' …' : ''))
    }
    if (r.demo) for (const [lang, cat] of Object.entries(r.demo.catalogs)) {
      writeDemoCatalog(lang, cat, r.demo)
      const L = r.demo.langs[lang]
      const miss = [...r.demo.strings.keys()].filter((k) => typeof cat.t[k] !== 'string' || cat.t[k] === '').length
      console.log(`${path.relative(process.cwd(), cat.file)}: starter-document texts tidied to ${r.demo.strings.size} (missing translations ${miss}, removed keys ${L.unused.length}${L.stale ? ', fingerprint re-synced' : ''})`)
      if (L.unused.length) console.log('  Removed keys: ' + L.unused.slice(0, 20).map((k) => JSON.stringify(k.length > 60 ? k.slice(0, 57) + '…' : k)).join(', ') + (L.unused.length > 20 ? ' …' : ''))
    }
    if (opt.merge || opt.mergeDemo || r.demo) r = i18nReport(opt.src)
  }

  console.log(`Sources used: ${r.keys.size}`)
  for (const [lang, L] of Object.entries(r.langs)) {
    console.log(`${lang}: missing translations ${L.missing.length} · unused translations ${L.unused.length}`)
    if (L.missing.length) console.log('  Missing: ' + L.missing.slice(0, opt.all ? 1e9 : 15).map((k) => `${JSON.stringify(k)} (${r.keys.get(k)[0]})`).join('\n         '))
  }
  if (r.loose.length) {
    console.log(`Korean strings not wrapped in tt(): ${r.loose.length}${opt.all ? '' : ' (--all for all)'}`)
    for (const l of r.loose.slice(0, opt.all ? 1e9 : 20)) console.log(`  ${l.file}:${l.line}  ${l.text}`)
  }
  if (r.demo) for (const [lang, L] of Object.entries(r.demo.langs)) {
    console.log(`Starter document demo-${lang}: texts ${r.demo.strings.size} · missing translations ${L.missing.length} · unused translations ${L.unused.length}` + (L.missingAssets.length ? ` · untranslated text assets ${L.missingAssets.join(', ')}` : '') + (L.unusedAssets.length ? ` · missing assets ${L.unusedAssets.join(', ')}` : ''))
    if (L.stale) console.log('  src/doc.json changed after dictionary was made (demo stays untranslated as-is) — re-sync fingerprint and fill missing translations with --sync')
    if (L.missing.length) console.log('  Missing: ' + L.missing.slice(0, opt.all ? 1e9 : 10).map((k) => JSON.stringify(k.length > 80 ? k.slice(0, 77) + '…' : k)).join('\n         '))
  }
  for (const e of r.errors) console.log('Error: ' + e)
  const fail = r.errors.length || (opt.check && (r.loose.length || Object.values(r.langs).some((L) => L.missing.length) || (r.demo && Object.values(r.demo.langs).some(demoProblems))))
  process.exit(fail ? 1 : 0)
}
