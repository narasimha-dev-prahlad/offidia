// ---- Obsidian base (.base) → offidia database ----------------------------------------------------------------------
// Base is not data but query picking vault notes (YAML: filters · formulas · properties · views). Chosen notes become rows, making database
// (2026-12-12 user decision: notes enter only as rows of one database).
//  - Bases picking same notes merge into one database (rows = union of chosen notes). Database created at spot of most-picking base (main base),
//    its views become database views. Other bases become linked views in place (base filter + view filter).
//  - Row-deciding conditions are base filter conditions not depending on time (now · today · file.mtime) or this (inserted note). Dependent conditions go to view filters
//    (e.g. due < today() → "Due date before today", file.mtime → last edited, this → inserted note name · property value).
//  - Bases with only such conditions or no filter picking whole vault move no notes: if all chosen notes already database rows on import, linked view above it,
//    else copy row database (copy property values · modified time · original link — 2026-12-12 user decision).
//  - Filters moved to offidia filters. Conditions true for every database row removed (usually file.inFolder). Folder · link conditions become hidden columns (folder · link),
//    file times become last-edited · created columns (page time = file modified time). Unmovable recorded in skipped items.
//  - Insert spots: .base file → page in its place (database · linked view), ![[X.base]] · ![[X.base#view]] → database block,
//    ```base code block → database in its place (or linked view)
//  - Property types: .obsidian/types.json if present, else guessed from values. groupBy text properties become select.

// ---- YAML (common subset): block maps · lists, flow [..] · {..}, quoted text, numbers · booleans · null, | > block text ----
function obsYaml(text) {
  const L = str(text).replace(/\r/g, '').replace(/\t/g, '  ').split('\n')
  let i = 0
  const ind = (l) => l.length - l.trimStart().length
  const skip = () => { while (i < L.length && /^\s*(#.*)?$/.test(L[i])) i++ }
  const isItem = (l) => /^\s*-(\s|$)/.test(l)
  const KEY = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#'"[\]{}(),][^#'"()]*?)[ \t]*:(?:[ \t]+(.*)|[ \t]*)$/
  const dq = (s) => { try { return JSON.parse('"' + s + '"') } catch { return s } }
  const scalar = (s) => {
    s = str(s).trim()
    let m
    if ((m = s.match(/^"((?:[^"\\]|\\.)*)"/))) return dq(m[1])
    if ((m = s.match(/^'((?:[^']|'')*)'/))) return m[1].replace(/''/g, "'")
    s = s.replace(/\s+#.*$/, '')
    if (/^(~|null|Null|NULL)?$/.test(s)) return null
    if (/^(true|True|TRUE)$/.test(s)) return true
    if (/^(false|False|FALSE)$/.test(s)) return false
    if (/^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(s)) return Number(s)
    return s
  }
  const flow = (s) => {
    let k = 0
    const ws = () => { while (k < s.length && /\s/.test(s[k])) k++ }
    const atom = (key) => {
      ws()
      const q = s[k]
      if (q === '"' || q === "'") {
        let j = k + 1, buf = ''
        while (j < s.length) {
          if (q === "'" && s[j] === "'" && s[j + 1] === "'") { buf += "'"; j += 2; continue }
          if (q === '"' && s[j] === '\\') { buf += s.slice(j, j + 2); j += 2; continue }
          if (s[j] === q) break
          buf += s[j++]
        }
        k = j + 1
        return q === '"' ? dq(buf) : buf
      }
      let j = k
      while (j < s.length && !(key ? /[,:}\]]/ : /[,}\]]/).test(s[j])) j++
      const raw = s.slice(k, j)
      k = j
      return scalar(raw)
    }
    const val = () => {
      ws()
      if (s[k] === '[') {
        k++
        const out = []
        for (;;) { ws(); if (k >= s.length || s[k] === ']') { k++; return out } out.push(val()); ws(); if (s[k] === ',') k++ }
      }
      if (s[k] === '{') {
        k++
        const out = {}
        for (;;) { ws(); if (k >= s.length || s[k] === '}') { k++; return out } const key = String(atom(true)); ws(); if (s[k] === ':') k++; out[key] = val(); ws(); if (s[k] === ',') k++ }
      }
      return atom(false)
    }
    return val()
  }
  const value = (s, n) => {
    const t = s.trim()
    if (/^[|>][+-]?\d*$/.test(t)) {
      const buf = []
      let base = -1
      while (i < L.length && (!L[i].trim() || ind(L[i]) > n)) { if (L[i].trim() && base < 0) base = ind(L[i]); buf.push(L[i]); i++ }
      const out = buf.map((l) => l.slice(Math.max(0, base)))
      while (out.length && !out[out.length - 1].trim()) out.pop()
      return t[0] === '|' ? out.join('\n') : out.join(' ').replace(/\s+/g, ' ').trim()
    }
    return t[0] === '[' || t[0] === '{' ? flow(t) : scalar(t)
  }
  const block = (min) => { skip(); if (i >= L.length || ind(L[i]) < min) return null; return isItem(L[i]) ? seq(ind(L[i])) : map(ind(L[i])) }
  const map = (n) => {
    const out = {}
    for (;;) {
      skip()
      if (i >= L.length || ind(L[i]) !== n || isItem(L[i])) break
      const m = L[i].slice(n).match(KEY)
      if (!m) break
      i++
      const key = String(scalar(m[1]))
      if (m[2] == null || !m[2].trim() || m[2].trim()[0] === '#') {
        skip()
        out[key] = i < L.length && ind(L[i]) === n && isItem(L[i]) ? seq(n) : block(n + 1)
      } else out[key] = value(m[2], n)
    }
    return out
  }
  const seq = (n) => {
    const out = []
    for (;;) {
      skip()
      if (i >= L.length || ind(L[i]) !== n || !isItem(L[i])) break
      const after = L[i].slice(n + 1), body = after.trimStart(), pad = n + 1 + (after.length - body.length)
      if (!body || body[0] === '#') { i++; out.push(block(n + 1)); continue }
      if (KEY.test(body) || isItem(body)) { L[i] = ' '.repeat(pad) + body; out.push(isItem(body) ? seq(pad) : map(pad)); continue }
      i++
      out.push(value(body, n))
    }
    return out
  }
  try { return block(0) } catch { return null }
}

// ---- Expressions (base filters · formulas): parsing ----
function obsTokens(src) {
  const out = [], re = /\s*(?:(\d+(?:\.\d+)?)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|([\p{L}_$][\p{L}\p{N}_$]*)|(==|!=|>=|<=|&&|\|\||[-+*/%<>!().,[\]]))/uy
  src = str(src)
  let k = 0
  while (k < src.length) {
    re.lastIndex = k
    const m = re.exec(src)
    if (!m) { if (!src.slice(k).trim()) break; throw new Error('expr') }
    k = re.lastIndex
    if (m[1] != null) out.push({ k: 'num', v: Number(m[1]) })
    else if (m[2] != null) { let v = m[2].slice(1, -1); if (m[2][0] === '"') { try { v = JSON.parse(m[2]) } catch { /* As-is */ } } else v = v.replace(/\\(.)/g, '$1'); out.push({ k: 'str', v }) }
    else if (m[3] != null) out.push({ k: 'id', v: m[3] })
    else out.push({ k: 'op', v: m[4] })
  }
  return out
}
/** Expression text → tree: lit · list · id · get(o, k) · call(f, args) · un(op, a) · bin(op, a, b) */
function obsParse(src) {
  const T = obsTokens(src)
  let k = 0
  const eat = (v) => (T[k] && T[k].k === 'op' && T[k].v === v ? (k++, true) : false)
  const need = (v) => { if (!eat(v)) throw new Error('expr') }
  const items = (end) => { const out = []; if (eat(end)) return out; do out.push(or()); while (eat(',')); need(end); return out }
  const primary = () => {
    const t = T[k++]
    if (!t) throw new Error('expr')
    if (t.k === 'num' || t.k === 'str') return { t: 'lit', v: t.v }
    if (t.k === 'id') return t.v === 'true' ? { t: 'lit', v: true } : t.v === 'false' ? { t: 'lit', v: false } : t.v === 'null' ? { t: 'lit', v: null } : { t: 'id', n: t.v }
    if (t.v === '(') { const e = or(); need(')'); return e }
    if (t.v === '[') return { t: 'list', items: items(']') }
    throw new Error('expr')
  }
  const post = () => {
    let e = primary()
    for (;;) {
      if (eat('.')) { const t = T[k++]; if (!t || t.k !== 'id') throw new Error('expr'); e = { t: 'get', o: e, k: t.v } }
      else if (eat('[')) { const key = or(); need(']'); e = { t: 'get', o: e, k: key.t === 'lit' ? key.v : key } }
      else if (eat('(')) e = { t: 'call', f: e, args: items(')') }
      else return e
    }
  }
  const unary = () => (eat('!') ? { t: 'un', op: '!', a: unary() } : eat('-') ? { t: 'un', op: '-', a: unary() } : post())
  const bin = (next, ops) => () => {
    let a = next()
    for (;;) { const t = T[k]; if (t && t.k === 'op' && ops.includes(t.v)) { k++; a = { t: 'bin', op: t.v, a, b: next() } } else return a }
  }
  const mul = bin(unary, ['*', '/', '%']), add = bin(mul, ['+', '-']), cmp = bin(add, ['==', '!=', '>', '<', '>=', '<=']), and = bin(cmp, ['&&']), or = bin(and, ['||'])
  const e = or()
  if (k < T.length) throw new Error('expr')
  return e
}
/** Base filter (one text or and · or · not group) → expression tree (null if none). not is "none of them" */
function obsFilterAst(f) {
  if (f == null) return null
  if (typeof f === 'string') return f.trim() ? obsParse(f) : null
  if (typeof f === 'boolean') return { t: 'lit', v: f }
  if (isObj(f)) {
    const list = (x) => (Array.isArray(x) ? x : [x]).map(obsFilterAst).filter(Boolean)
    const join = (xs, op) => xs.reduce((a, b) => (a ? { t: 'bin', op, a, b } : b), null)
    if (f.and != null) return join(list(f.and), '&&')
    if (f.or != null) return join(list(f.or), '||') || { t: 'lit', v: false }
    if (f.not != null) { const x = join(list(f.not), '||'); return x ? { t: 'un', op: '!', a: x } : null }
  }
  throw new Error('filter')
}
const obsAnd = (list) => list.filter(Boolean).reduce((a, b) => (a ? { t: 'bin', op: '&&', a, b } : b), null)
/** Conditions joined by top-level "and" */
const obsConj = (e) => (!e ? [] : e.t === 'bin' && e.op === '&&' ? [...obsConj(e.a), ...obsConj(e.b)] : [e])
/** Does expression contain node where test true */
function obsUses(e, test) {
  if (!isObj(e) || !e.t) return false
  if (test(e)) return true
  return [e.a, e.b, e.o, e.f, isObj(e.k) ? e.k : null].some((x) => obsUses(x, test)) || (e.args || []).some((x) => obsUses(x, test)) || (e.items || []).some((x) => obsUses(x, test))
}
const obsThis = (e) => e.t === 'id' && e.n === 'this'
const obsFileTime = (e) => e.t === 'get' && (e.k === 'mtime' || e.k === 'ctime')
/** Does result depend on time or this (inserted note) */
const obsDynamic = (e) => obsUses(e, (x) => obsThis(x) || obsFileTime(x) || (x.t === 'call' && x.f.t === 'id' && (x.f.n === 'now' || x.f.n === 'today')))
/** Expression asking folder · path (file.inFolder · file.folder · file.path) */
const obsFolderish = (e) => obsUses(e, (x) => x.t === 'get' && x.o.t === 'id' && x.o.n === 'file' && (x.k === 'inFolder' || x.k === 'folder' || x.k === 'path'))

// ---- Expressions: evaluating (for one note) ----
// cx: { me: note info, self: this info (null if none), base: { formulas }, depth }. Note info: { name, basename, path, folder, ext, props, tags(lowercase), links(lowercase names) }
// Dates are { $d: ms }. Impossible things (file times · unknown functions) thrown via obsNo() — caller receives as "cannot interpret"
function obsNo() { const e = new Error('unsupported'); e.obs = true; throw e }
const obsIsDate = (v) => isObj(v) && typeof v.$d === 'number'
function obsDateOf(v) {
  if (obsIsDate(v)) return v.$d
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v)) return null
  const t = new Date(v.length === 10 ? v + 'T00:00:00' : v.replace(' ', 'T')).getTime()
  return Number.isNaN(t) ? null : t
}
/** "[[note|alias]]" → note name (as-is if not link) */
function obsLinkText(v) {
  const m = typeof v === 'string' && v.match(/^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/)
  return m ? m[1].trim().split('/').pop().replace(/\.md$/i, '') : v
}
/** Link · path · name → note name (strip folder · .md · #heading · alias) */
const obsLinkName = (s) => str(obsLinkText(str(s))).split('#')[0].split('/').pop().replace(/\.md$/i, '').trim()
/** "1 week" · "7d" · "1M" → { n, unit: y M w d h m s } */
function obsDur(s) {
  const m = str(s).trim().match(/^([-+]?\d+(?:\.\d+)?)\s*(y|years?|M|months?|w|weeks?|d|days?|h|hours?|m|minutes?|s|seconds?)$/)
  if (!m) return null
  const u = m[2]
  return { n: Number(m[1]), unit: u === 'M' || /^month/.test(u) ? 'M' : u === 'm' || /^minute/.test(u) ? 'm' : u[0] }
}
function obsShift(ms, d, sign) {
  const x = new Date(ms), n = d.n * sign
  if (d.unit === 'y') x.setFullYear(x.getFullYear() + n)
  else if (d.unit === 'M') x.setMonth(x.getMonth() + n)
  else x.setTime(x.getTime() + n * { w: 6048e5, d: 864e5, h: 36e5, m: 6e4, s: 1e3 }[d.unit])
  return x.getTime()
}
const obsTruthy = (v) => (Array.isArray(v) ? v.length > 0 : !!v)
const obsProp = (me, k) => (me && Object.hasOwn(me.props, k) ? me.props[k] : null)
function obsEq(a, b) {
  const nm = (x) => (isObj(x) && (x.$this || x.$file) ? (x.$this || x.$file).basename : obsLinkText(x)) // this · file = that note name (compared with link)
  a = nm(a); b = nm(b)
  if (obsIsDate(a) || obsIsDate(b)) { const x = obsDateOf(a), y = obsDateOf(b); return x != null && x === y }
  if (typeof a === 'number' && typeof b === 'string' && b.trim() && !Number.isNaN(Number(b))) return a === Number(b)
  if (typeof b === 'number' && typeof a === 'string' && a.trim() && !Number.isNaN(Number(a))) return b === Number(a)
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => obsEq(x, b[i]))
  return a === b
}
function obsBin(op, a, b) {
  if (op === '==') return obsEq(a, b)
  if (op === '!=') return !obsEq(a, b)
  if (op === '+' || op === '-') {
    if (!obsIsDate(a) && typeof a === 'string' && OBS_DATE_RE.test(a.trim()) && typeof b === 'string' && obsDur(b)) a = { $d: obsDateOf(a.trim()) } // Date property (read as text) ± duration
    if (obsIsDate(a)) {
      const d = typeof b === 'string' ? obsDur(b) : null
      if (d) return { $d: obsShift(a.$d, d, op === '+' ? 1 : -1) }
      if (op === '-' && obsIsDate(b)) return a.$d - b.$d
      obsNo()
    }
    if (typeof a === 'number' && typeof b === 'number') return op === '+' ? a + b : a - b
    if (op === '+' && (typeof a === 'string' || typeof b === 'string')) return str(a) + str(b)
    obsNo()
  }
  if (op === '*' || op === '/' || op === '%') { if (typeof a === 'number' && typeof b === 'number') return op === '*' ? a * b : op === '/' ? a / b : a % b; obsNo() }
  let x = a, y = b
  if (obsIsDate(a) || obsIsDate(b)) { x = obsDateOf(a); y = obsDateOf(b) }
  else if (typeof a === 'number' && typeof b === 'string') y = b.trim() ? Number(b) : null
  else if (typeof b === 'number' && typeof a === 'string') x = a.trim() ? Number(a) : null
  if (x == null || y == null || Number.isNaN(x) || Number.isNaN(y)) return false
  return op === '>' ? x > y : op === '<' ? x < y : op === '>=' ? x >= y : x <= y
}
function obsGet(o, k, cx) {
  if (o == null) return null
  if (o.$file) {
    const f = o.$file
    if (['name', 'basename', 'path', 'folder', 'ext', 'tags', 'links'].includes(k)) return f[k]
    if (k === 'properties') return f.props
    if ((k === 'mtime' || k === 'ctime') && f.mtime) return { $d: f.mtime } // Creation time unknown to browser, so modified time
    obsNo()
  }
  if (o.$note) return obsProp(o.$note, k)
  if (o.$this) return k === 'file' ? { $file: o.$this } : obsProp(o.$this, k)
  if (o.$formula) {
    const src = cx.base && cx.base.formulas && cx.base.formulas[k]
    if (typeof src !== 'string' || (cx.depth || 0) > 8) obsNo()
    return obsEval(obsParse(src), { ...cx, depth: (cx.depth || 0) + 1 })
  }
  if (obsIsDate(o)) { const d = new Date(o.$d); if (k === 'year') return d.getFullYear(); if (k === 'month') return d.getMonth() + 1; if (k === 'day') return d.getDate(); obsNo() }
  if ((typeof o === 'string' || Array.isArray(o)) && k === 'length') return o.length
  if (Array.isArray(o) && typeof k === 'number') return o[k] == null ? null : o[k]
  if (isObj(o)) return Object.hasOwn(o, k) ? o[k] : null
  obsNo()
}
function obsCall(e, cx) {
  const args = () => e.args.map((a) => obsEval(a, cx))
  if (e.f.t === 'id') {
    const a = args()
    switch (e.f.n) {
      case 'now': return { $d: Date.now() }
      case 'today': { const d = new Date(); d.setHours(0, 0, 0, 0); return { $d: d.getTime() } }
      case 'date': { const t = obsDateOf(a[0]); return t == null ? null : { $d: t } }
      case 'if': return obsTruthy(a[0]) ? a[1] : a.length > 2 ? a[2] : null
      case 'list': return Array.isArray(a[0]) ? a[0] : [a[0]]
      case 'number': { const n = obsIsDate(a[0]) ? a[0].$d : typeof a[0] === 'boolean' ? +a[0] : Number(a[0]); return Number.isFinite(n) ? n : null }
      case 'min': return Math.min(...a)
      case 'max': return Math.max(...a)
      case 'link': return obsLinkText(str(a[0]))
    }
    obsNo()
  }
  if (e.f.t !== 'get' || typeof e.f.k !== 'string') obsNo()
  const o = obsEval(e.f.o, cx), m = e.f.k, a = args()
  if (o && o.$file) {
    const f = o.$file
    if (m === 'inFolder') { const d = str(a[0]).replace(/^\/+|\/+$/g, ''); return !d || f.folder === d || f.folder.startsWith(d + '/') }
    if (m === 'hasTag') return a.some((t) => { t = str(t).replace(/^#/, '').toLowerCase(); return f.tags.some((x) => x === t || x.startsWith(t + '/')) })
    if (m === 'hasLink') { const t = a[0] && a[0].$file ? a[0].$file.basename : str(obsLinkText(str(a[0]))).split('/').pop().replace(/\.md$/i, ''); return f.links.includes(t.toLowerCase()) }
    if (m === 'hasProperty') return Object.hasOwn(f.props, str(a[0]))
    if (m === 'asLink') return f.basename
    obsNo()
  }
  if (m === 'toString') return o == null ? '' : String(obsIsDate(o) ? new Date(o.$d).toISOString() : o)
  if (o == null) { if (m === 'isEmpty') return true; if (/^(contains|startsWith|endsWith)/.test(m)) return false; obsNo() }
  if (m === 'isEmpty') return typeof o === 'string' || Array.isArray(o) ? !o.length : false
  if (Array.isArray(o)) {
    const has = (x) => o.some((y) => obsEq(y, x))
    if (m === 'contains') return has(a[0])
    if (m === 'containsAll') return a.every(has)
    if (m === 'containsAny') return a.some(has)
    if (m === 'join') return o.map((x) => str(obsLinkText(x))).join(a.length ? str(a[0]) : ', ')
    obsNo()
  }
  if (typeof o === 'string') {
    const x = str(a[0])
    switch (m) {
      case 'contains': return o.includes(x)
      case 'containsAll': return a.every((y) => o.includes(str(y)))
      case 'containsAny': return a.some((y) => o.includes(str(y)))
      case 'startsWith': return o.startsWith(x)
      case 'endsWith': return o.endsWith(x)
      case 'lower': return o.toLowerCase()
      case 'upper': return o.toUpperCase()
      case 'trim': return o.trim()
    }
    obsNo()
  }
  if (obsIsDate(o) && m === 'date') { const d = new Date(o.$d); d.setHours(0, 0, 0, 0); return { $d: d.getTime() } }
  obsNo()
}
function obsEval(e, cx) {
  switch (e.t) {
    case 'lit': return e.v
    case 'list': return e.items.map((x) => obsEval(x, cx))
    case 'id':
      if (e.n === 'file') return { $file: cx.me }
      if (e.n === 'note') return { $note: cx.me }
      if (e.n === 'formula') return { $formula: true }
      if (e.n === 'this') { if (!cx.self) obsNo(); return { $this: cx.self } }
      return obsProp(cx.me, e.n)
    case 'get': return obsGet(obsEval(e.o, cx), isObj(e.k) ? obsEval(e.k, cx) : e.k, cx)
    case 'call': return obsCall(e, cx)
    case 'un': { const a = obsEval(e.a, cx); if (e.op === '!') return !obsTruthy(a); if (typeof a === 'number') return -a; obsNo() }
    // eslint-disable-next-line no-fallthrough
    case 'bin':
      if (e.op === '&&') return obsTruthy(obsEval(e.a, cx)) && obsTruthy(obsEval(e.b, cx))
      if (e.op === '||') return obsTruthy(obsEval(e.a, cx)) || obsTruthy(obsEval(e.b, cx))
      return obsBin(e.op, obsEval(e.a, cx), obsEval(e.b, cx))
  }
  obsNo()
}

// ---- Expressions → offidia filters ----
const OBS_NEG = { is: 'is_not', is_not: 'is', contains: 'not_contains', not_contains: 'contains', has: 'has_not', has_not: 'has', empty: 'not_empty', not_empty: 'empty',
  checked: 'unchecked', unchecked: 'checked', eq: 'ne', ne: 'eq', gt: 'le', le: 'gt', lt: 'ge', ge: 'lt', before: 'on_after', on_after: 'before', after: 'on_before', on_before: 'after' }
const OBS_REL = { '-1d': 'yesterday', '1d': 'tomorrow', '-1w': 'one_week_ago', '1w': 'one_week_from_now', '-7d': 'one_week_ago', '7d': 'one_week_from_now',
  '-1M': 'one_month_ago', '1M': 'one_month_from_now', '-1y': 'one_year_ago', '1y': 'one_year_from_now', '-12M': 'one_year_ago', '12M': 'one_year_from_now' }
/** Is expression constant: value (text · number · boolean · null · list) or date { rel | date }. Else undefined. lost: relative date re today frozen to one date */
function obsConst(e, T) {
  if (!e) return undefined
  if (e.t === 'lit') return e.v
  const self = T && T.self
  if (self) { // this (inserted note · base file): that note name · property value
    const isThis = (x) => x && x.t === 'id' && x.n === 'this'
    if (isThis(e)) return self.basename
    if (e.t === 'get' && isThis(e.o) && typeof e.k === 'string') {
      if (e.k === 'file') return self.basename
      const v = obsProp(self, e.k)
      return v == null || typeof v !== 'object' || (Array.isArray(v) && v.every((x) => x == null || typeof x !== 'object')) ? v : undefined
    }
    if (e.t === 'get' && e.o.t === 'get' && isObj(e.o.o) && isThis(e.o.o) && e.o.k === 'file' && typeof e.k === 'string') return e.k === 'name' ? self.basename : ['basename', 'path', 'folder', 'ext'].includes(e.k) ? self[e.k] : undefined
    if (e.t === 'call' && e.f.t === 'get' && e.f.k === 'asLink' && !e.args.length) return obsConst(e.f.o, T)
  }
  if (e.t === 'list') { const xs = e.items.map((x) => obsConst(x, T)); return xs.every((x) => x !== undefined && !isObj(x)) ? xs : undefined }
  if (e.t === 'un' && e.op === '-' && e.a.t === 'lit' && typeof e.a.v === 'number') return -e.a.v
  if (e.t === 'call' && e.f.t === 'id') {
    if ((e.f.n === 'today' || e.f.n === 'now') && !e.args.length) return { rel: 'today' }
    if (e.f.n === 'date' && e.args.length === 1 && e.args[0].t === 'lit') { const d = normDatePart(str(e.args[0].v).replace(' ', 'T')); return d ? { date: d } : undefined }
    if (e.f.n === 'link' && e.args[0] && e.args[0].t === 'lit') return obsLinkText(str(e.args[0].v))
  }
  if (e.t === 'bin' && (e.op === '+' || e.op === '-')) {
    const base = obsConst(e.a, T), d = e.b.t === 'lit' ? obsDur(e.b.v) : null
    if (!isObj(base) || !d) return undefined
    if (base.rel === 'today') {
      const key = (e.op === '-' ? '-' : '') + d.n + d.unit
      if (OBS_REL[key]) return { rel: OBS_REL[key] }
      if (T) T.frozen = true
      const t = new Date(); t.setHours(0, 0, 0, 0)
      return { date: ymd(new Date(obsShift(t.getTime(), d, e.op === '-' ? -1 : 1))) }
    }
    if (base.date) return { date: ymd(new Date(obsShift(obsDateOf(base.date), d, e.op === '-' ? -1 : 1))) }
  }
  return undefined
}
/** Expression → offidia filter node. T: { prop(name) → property, opt(property, name) → option id, typeOf(id) → type, frozen }. Null if unmovable */
function obsToFilter(e, T) {
  if (!e) return null
  if (e.t === 'bin' && (e.op === '&&' || e.op === '||')) {
    const a = obsToFilter(e.a, T), b = obsToFilter(e.b, T)
    if (e.op === '&&') { if (!a || !b) T.lost = true; if (!a || !b) return a || b }
    else if (!a || !b) return null
    const g = e.op === '&&' ? 'and' : 'or', items = []
    for (const x of [a, b]) if (x.group === g) items.push(...x.items); else items.push(x)
    return { group: g, items }
  }
  if (e.t === 'un' && e.op === '!') { const x = obsToFilter(e.a, T); return x ? obsNegate(x, T) : null }
  if (e.t === 'lit' && e.v === true) return null
  const ref = (x) => {
    if (!x) return null
    if (x.t === 'id' && !['file', 'note', 'this', 'formula'].includes(x.n)) return T.prop(x.n)
    if (x.t === 'get' && x.o.t === 'id' && typeof x.k === 'string') {
      if (x.o.n === 'note') return T.prop(x.k)
      if (x.o.n === 'file') return T.prop('file.' + x.k)
    }
    return null
  }
  if (e.t === 'bin' && ['==', '!=', '>', '<', '>=', '<='].includes(e.op)) {
    let p = ref(e.a), v = obsConst(e.b, T), op = e.op
    if (!p) { p = ref(e.b); v = obsConst(e.a, T); op = { '>': '<', '<': '>', '>=': '<=', '<=': '>=' }[op] || op }
    return p && v !== undefined ? obsCond(p, op, v, T) : null
  }
  if (e.t === 'call' && e.f.t === 'get' && typeof e.f.k === 'string') {
    const m = e.f.k, vals = e.args.map((x) => obsConst(x, T))
    if (e.f.o.t === 'id' && e.f.o.n === 'file') {
      if (m === 'inFolder') { // Folder property (made when database rows came from several folders): that folder or below
        const p = T.prop('file.folder'), d = typeof vals[0] === 'string' ? vals[0].replace(/^\/+|\/+$/g, '') : null
        return p && d ? { group: 'or', items: [{ prop: p.id, op: 'is', value: d }, { prop: p.id, op: 'starts', value: d + '/' }] } : null
      }
      if (m === 'hasTag') { const p = T.prop('file.tags'); if (!p || !vals.length || vals.some((x) => typeof x !== 'string')) return null; return obsAny(vals.map((x) => obsCond(p, 'contains', x.replace(/^#/, ''), T)), 'or') }
      if (m === 'hasProperty') { const p = typeof vals[0] === 'string' && T.prop(vals[0]); return p ? { prop: p.id, op: 'not_empty', value: '' } : null }
      if (m === 'hasLink') { const p = T.prop('file.links'); return p && typeof vals[0] === 'string' && vals[0].trim() ? obsCond(p, 'contains', obsLinkName(vals[0]), T) : null } // Hidden link property
      return null
    }
    const p = ref(e.f.o)
    if (!p) return null
    if (m === 'isEmpty') return { prop: p.id, op: 'empty', value: '' }
    if ((m === 'contains' || m === 'containsAny' || m === 'containsAll') && vals.length && vals.every((x) => typeof x === 'string' || typeof x === 'number'))
      return obsAny(vals.map((x) => obsCond(p, 'contains', String(x), T)), m === 'containsAll' ? 'and' : 'or')
    if (m === 'startsWith' && typeof vals[0] === 'string' && (p.type === 'text' || p.type === 'title')) return { prop: p.id, op: 'starts', value: vals[0] }
    return null
  }
  const p = ref(e) // Single checkbox: done · !done
  return p && p.type === 'checkbox' ? { prop: p.id, op: 'checked', value: '' } : null
}
const obsAny = (xs, g) => (xs.some((x) => !x) ? null : xs.length === 1 ? xs[0] : { group: g, items: xs })
function obsNegate(x, T) {
  if (x.group) { const items = x.items.map((y) => obsNegate(y, T)); return items.every(Boolean) ? { group: x.group === 'and' ? 'or' : 'and', items } : null }
  if (x.op === 'is' && /^(date|created_time|last_edited_time)$/.test(T.typeOf(x.prop))) return { group: 'or', items: [{ ...x, op: 'before' }, { ...x, op: 'after' }] }
  return OBS_NEG[x.op] ? { ...x, op: OBS_NEG[x.op] } : null
}
/** Property p · compare op (== != > < >= <= contains) · value v → one condition */
function obsCond(p, op, v, T) {
  const one = (o, value = '') => ({ prop: p.id, op: o, value })
  if (v === null || (v === '' && (op === '==' || op === '!='))) return op === '==' ? one('empty') : op === '!=' ? one('not_empty') : null
  switch (p.type) {
    case 'checkbox': return typeof v === 'boolean' && (op === '==' || op === '!=') ? one(v === (op === '==') ? 'checked' : 'unchecked') : null
    case 'number': {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
      const o = { '==': 'eq', '!=': 'ne', '>': 'gt', '<': 'lt', '>=': 'ge', '<=': 'le' }[op]
      return o && Number.isFinite(n) ? one(o, n) : null
    }
    case 'date': case 'created_time': case 'last_edited_time': {
      const d = isObj(v) ? v.rel || v.date : typeof v === 'string' ? normDatePart(v) : ''
      const o = { '==': 'is', '>': 'after', '<': 'before', '>=': 'on_after', '<=': 'on_before' }[op]
      if (op === '!=' && d) return { group: 'or', items: [one('before', d), one('after', d)] }
      return o && d ? one(o, d) : null
    }
    case 'select': case 'status': {
      if (op !== '==' && op !== '!=' || typeof v !== 'string' && typeof v !== 'number') return null
      return one(op === '==' ? 'is' : 'is_not', T.opt(p, obsCellText(v)))
    }
    case 'multi_select': {
      if (op === 'contains' && (typeof v === 'string' || typeof v === 'number')) return one('has', T.opt(p, obsCellText(v)))
      return null
    }
    default: {
      if (typeof v !== 'string' && typeof v !== 'number') return null
      const o = { '==': 'is', '!=': 'is_not', contains: 'contains' }[op]
      return o ? one(o, p.type === 'title' ? obsCellText(v).replace(/\.md$/i, '') : obsCellText(v)) : null
    }
  }
}

// ---- Property values ----
/** Property value → text (links alias or note name, lists comma-joined) */
function obsCellText(v) {
  if (v == null) return ''
  if (Array.isArray(v)) return v.map(obsCellText).filter(Boolean).join(', ')
  if (isObj(v)) return JSON.stringify(v)
  return String(v).replace(/\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g, (m0, t, alias) => alias || t.split('/').pop().replace(/\.md$/i, '').replace(/#.*$/, '')).trim()
}
const OBS_DATE_RE = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?$/
/** Property type: types.json (Obsidian-set) → else guessed from values. grouped: property grouped in view (text → select) */
function obsPropType(type, vals, grouped) {
  if (type === 'number') return 'number'
  if (type === 'checkbox') return 'checkbox'
  if (type === 'date' || type === 'datetime') return 'date'
  if (type === 'multitext' || type === 'tags' || type === 'aliases') return 'multi_select'
  const xs = vals.filter((v) => v != null && v !== '')
  if (!type && xs.length) {
    if (xs.every((v) => typeof v === 'number')) return 'number'
    if (xs.every((v) => typeof v === 'boolean')) return 'checkbox'
    if (xs.every((v) => typeof v === 'string' && OBS_DATE_RE.test(v.trim()))) return 'date'
    if (xs.some(Array.isArray)) return 'multi_select'
  }
  const ss = xs.map(obsCellText)
  const few = ss.length >= 3 && new Set(ss).size <= Math.min(10, ss.length / 2) && ss.every((s) => s.length <= 40 && !s.includes('\n'))
  return grouped || few ? 'select' : 'text'
}
function obsCellVal(p, v, T) {
  if (v == null || v === '') return undefined
  switch (p.type) {
    case 'number': { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) && String(v).trim() !== '' ? n : undefined }
    case 'checkbox': return v === true || v === 'true' ? true : undefined
    case 'date': { const m = str(Array.isArray(v) ? v[0] : v).trim().replace(' ', 'T').match(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?/); return m ? m[0] : undefined }
    case 'select': { const s = obsCellText(v); return s ? T.opt(p, s) : undefined }
    case 'multi_select': { const ids = [...new Set((Array.isArray(v) ? v : [v]).map((x) => obsCellText(x).replace(/^#/, '')).filter(Boolean).map((x) => T.opt(p, x)))]; return ids.length ? ids : undefined }
    default: return obsCellText(v) || undefined
  }
}

// ---- Note info (collected on read): frontmatter properties · tags · links ----
function obsNoteInfo(yaml, body) {
  const y = yaml ? obsYaml(yaml) : null, props = isObj(y) ? y : {}
  const tags = new Map() // Lowercase → first-seen form
  const add = (t) => { t = str(t).replace(/^#/, '').trim(); if (t && !tags.has(t.toLowerCase())) tags.set(t.toLowerCase(), t) }
  const fm = props.tags != null ? props.tags : props.tag
  for (const t of Array.isArray(fm) ? fm : typeof fm === 'string' ? fm.split(/[,\s]+/) : []) add(t)
  const text = str(body).replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`/g, ' ')
  for (const m of text.matchAll(/(?:^|[\s(])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu)) add(m[1])
  const links = new Map() // Lowercase → first-seen form (body and frontmatter value [[links]])
  const link = (x) => { x = obsLinkName(x); if (x && !links.has(x.toLowerCase())) links.set(x.toLowerCase(), x) }
  for (const m of text.matchAll(/\[\[([^\]|#^\n]+)/g)) link(m[1])
  for (const m of text.matchAll(/\]\(([^)\s]+?\.md)\)/gi)) { try { link(decodeURIComponent(m[1])) } catch { /* Skip */ } }
  for (const v of Object.values(props)) for (const x of Array.isArray(v) ? v : [v]) if (typeof x === 'string') for (const m of x.matchAll(/\[\[([^\]|#^\n]+)/g)) link(m[1])
  return { props, tags: [...tags.values()], links: [...links.values()] }
}

// ---- Plan: resolve bases from read tree into databases · rows · views (document still untouched) ----
// Base occurrence spots: .base file, note ![[X.base#view]], note ```base block. Decide show per spot:
//   { own: D } — spot is database D itself (.base file → database page, in note → inline database)
//   { link: [D…] } — linked views above Ds (this base filter · view)
// Databases are two kinds. Owning bases (with row-deciding conditions) move chosen notes as rows (bases picking same notes as one).
// Non-owning bases (this · time only or whole vault): all chosen notes database rows → linked view above, else copy row database
// (2026-12-12 user decision: notes stay in place, chosen notes copied as rows on import — property values · modified time · original link). With this, made separately per spot.
/** nodes: read tree, root: vault top path (in bundle), types: types.json types. Returned plan is o.obsPlan (obsBasesApply on insert) */
function obsBasesPlan(nodes, o, R, root, types) {
  const rel = (p) => (root && p.startsWith(root + '/') ? p.slice(root.length + 1) : p)
  const up = (nd) => (nd.upKey != null ? nd.upKey : dirOf(nd.key))
  const notes = [...nodes.values()].filter((nd) => nd.kind === 'md' && nd.obs)
  const infoOf = (nd) => {
    if (nd.src) return infoOf(nd.src) // Copy row: original note
    if (nd.info) return nd.info
    const path = rel(nd.path), name = path.split('/').pop(), ext = extOf(name), ob = nd.obs
    nd.info = { name, basename: ext ? name.slice(0, -ext.length - 1) : name, path, folder: dirOf(path), ext, mtime: nd.mtime || 0,
      props: ob ? ob.props : {}, tags: ob ? ob.tags.map((t) => t.toLowerCase()) : [], tagNames: ob ? ob.tags : [],
      links: ob ? ob.links.map((t) => t.toLowerCase()) : [], linkNames: ob ? ob.links : [] }
    return nd.info
  }
  // 1) Bases and their spots
  const bases = [], occs = []
  const make = (spec, title, extra) => {
    const B = { title, spec, ...extra, err: '' }
    try {
      if (!isObj(spec)) throw new Error(tt('Could not read the YAML'))
      B.global = obsFilterAst(spec.filters)
      B.views = (Array.isArray(spec.views) ? spec.views : []).filter(isObj).map((v) => ({ raw: v, name: str(v.name).trim(), filter: obsFilterAst(v.filters) }))
      if (!B.views.length) B.views.push({ raw: { type: 'table' }, name: '', filter: null })
      B.formulas = isObj(spec.formulas) ? spec.formulas : {}
      B.display = isObj(spec.properties) ? spec.properties : {}
    } catch (e) { B.err = e && e.message === 'expr' ? tt('Could not read a filter expression') : (e && e.message) || String(e) }
    bases.push(B)
    return B
  }
  for (const nd of nodes.values()) {
    if (nd.kind !== 'base') continue
    nd.base = make(nd.spec, nd.title, { node: nd, self: infoOf(nd) })
    occs.push({ B: nd.base, self: nd.base.self, node: nd, first: '' })
  }
  const baseNodes = [...nodes.values()].filter((nd) => nd.kind === 'base')
  const findBase = (nd, path) => {
    const exact = nodes.get(importPath(nd.dir, path)) || nodes.get(importPath(root, path))
    if (exact && exact.kind === 'base') return exact.base
    const name = path.split('/').pop().toLowerCase()
    const hit = baseNodes.filter((x) => x.path.split('/').pop().toLowerCase() === name)
    return hit.length ? hit[0].base : null
  }
  for (const nd of notes) {
    for (const b of nd.blocks) {
      if (b.type === 'code' && /^base$/i.test(str(b.lang))) {
        const y = obsYaml(b.text), spec = y == null && !b.text.replace(/#.*$/gm, '').trim() ? {} : y
        const v0 = isObj(spec) && Array.isArray(spec.views) && isObj(spec.views[0]) ? str(spec.views[0].name).trim() : ''
        const B = make(spec, v0 || nd.title, { host: nd, self: infoOf(nd) })
        b._obsOcc = { B, self: infoOf(nd), host: nd, inline: true, first: '' }
        occs.push(b._obsOcc)
      } else if (b._obsEmbed) {
        const B = findBase(nd, b._obsEmbed.path)
        b._obsOcc = B ? { B, self: infoOf(nd), host: nd, first: b._obsEmbed.view } : { missing: b._obsEmbed.path }
        if (B) occs.push(b._obsOcc)
      }
    }
  }
  const ctxOf = (B, nd, self = B.self) => ({ me: infoOf(nd), self, base: B, depth: 0 })
  const dbs = []
  let seq = 0
  const dbNode = (occ, title) => { // Database node at spot: .base file is that node, in note is its child
    if (occ.node) { occ.node.kind = 'obsdb'; occ.node.title = title; return occ.node }
    const key = occ.host.key + '/\u0000base' + ++seq
    const node = { key, kind: 'obsdb', title, upKey: occ.host.key, dir: occ.host.dir, blocks: [], order: [], read: true }
    nodes.set(key, node)
    return node
  }
  // 2) Owning bases: row-deciding conditions (not depending on time · this) and chosen notes
  for (const B of bases) {
    if (B.err) continue
    let member = null
    if (B.global) { const s = obsConj(B.global).filter((c) => !obsDynamic(c)); member = s.length ? obsAnd(s) : null }
    else if (B.views.every((v) => v.filter)) {
      const parts = B.views.map((v) => obsConj(v.filter).filter((c) => !obsDynamic(c)))
      if (parts.every((p) => p.length)) member = parts.map(obsAnd).reduce((a, b) => ({ t: 'bin', op: '||', a, b }))
    }
    B.M = []
    if (member) {
      try { B.M = notes.filter((nd) => obsTruthy(obsEval(member, ctxOf(B, nd)))) } catch (e) { if (!e.obs) throw e; member = null; B.M = [] }
    }
    B.anchor = !!member && B.M.length > 0 && !(B.M.length === notes.length && notes.length > 3)
  }
  // 3) Bases picking same notes → one database (rows = union). Main base = most-picking (tie: .base file, path order)
  const anchors = bases.filter((B) => B.anchor)
  const parent = new Map(anchors.map((B) => [B, B]))
  const find = (B) => { while (parent.get(B) !== B) B = parent.get(B); return B }
  const owner = new Map()
  for (const B of anchors) for (const nd of B.M) { if (owner.has(nd)) parent.set(find(B), find(owner.get(nd))); else owner.set(nd, B) }
  const groups = new Map()
  for (const B of anchors) { const r = find(B); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(B) }
  for (const list of groups.values()) {
    list.sort((a, b) => b.M.length - a.M.length || (a.node ? 0 : 1) - (b.node ? 0 : 1) || cmpText(a.title, b.title))
    const main = list[0], home = occs.find((x) => x.B === main && (main.node ? x.node === main.node : x.inline))
    const D = { main, bases: list, viewers: [], self: main.self, first: '', rows: [], node: dbNode(home, main.title) }
    home.show = { own: D }
    for (const B of list) B.D = D
    // Note ancestral to database spot cannot become row (row of database inside it would cycle)
    const anc = new Set()
    for (let k = up(D.node); k; k = nodes.get(k) ? up(nodes.get(k)) : '') { if (anc.has(k)) break; anc.add(k) }
    const seen = new Set()
    for (const B of list) for (const nd of B.M) {
      if (seen.has(nd)) continue
      seen.add(nd)
      if (anc.has(nd.key)) { R.skipped.push(tt('{note} — Not moved into a row: it contains the database of base “{base}”', { note: nd.title, base: main.title })); continue }
      D.rows.push(nd)
    }
    for (const nd of D.rows) { nd.upKey = D.node.key; nd.obsRow = D }
    dbs.push(D)
  }
  for (const x of occs) if (!x.show && x.B.D) x.show = { link: [x.B.D] }
  // Folders emptied by moving rows removed
  for (let changed = true; changed;) {
    changed = false
    const used = new Set([...nodes.values()].map(up))
    for (const [k, nd] of nodes) if (nd.kind === 'folder' && !used.has(k)) { nodes.delete(k); changed = true }
  }
  // 4) Non-owning bases: notes chosen on import → all database rows linked view, else copy row database
  const selOf = (B) => obsAnd([B.global, B.views.every((v) => v.filter) ? B.views.map((v) => v.filter).reduce((a, b) => ({ t: 'bin', op: '||', a, b })) : null])
  const pick = (B, self) => { // Unevaluable conditions (unknown functions · formulas) excluded when picking (picks more)
    const keep = []
    for (const c of obsConj(selOf(B))) {
      try { for (const nd of notes) obsEval(c, ctxOf(B, nd, self)); keep.push(c) } catch (e) { if (!e.obs) throw e; B.loose = true }
    }
    const e = obsAnd(keep)
    return e ? notes.filter((nd) => obsTruthy(obsEval(e, ctxOf(B, nd, self)))) : notes.slice()
  }
  const snapshot = (B, M, occ) => {
    const node = dbNode(occ, B.title)
    const S = { main: B, bases: [B], viewers: [], self: occ.self, first: occ.first || '', snap: true, node, rows: [] }
    M.forEach((nd, i) => {
      const c = { key: node.key + '/\u0000copy' + i, kind: 'obscopy', title: nd.title, icon: nd.icon || '', upKey: node.key, dir: nd.dir, blocks: [], order: [], read: true, src: nd, mtime: nd.mtime }
      nodes.set(c.key, c)
      S.rows.push(c)
    })
    dbs.push(S)
    return S
  }
  const linkTo = (M) => { const Ds = [...new Set(M.map((nd) => nd.obsRow))]; return M.length && Ds.every(Boolean) ? Ds : null }
  for (const B of bases) {
    if (B.err || B.anchor) continue
    const mine = occs.filter((x) => x.B === B)
    if (!mine.length) continue
    const byThis = obsUses(B.global, obsThis) || B.views.some((v) => obsUses(v.filter, obsThis))
    if (!byThis) { // Same result wherever inserted: one database, other spots linked views above
      const M = pick(B, B.self), Ds = linkTo(M)
      if (Ds) { for (const x of mine) x.show = { link: Ds }; for (const D of Ds) D.viewers.push(B); continue }
      const home = mine.find((x) => x.node) || mine.find((x) => x.inline) || mine[0], S = snapshot(B, M, home)
      for (const x of mine) x.show = x === home ? { own: S } : { link: [S] }
    } else for (const x of mine) { // Result differs per inserted note
      const M = pick(B, x.self), Ds = linkTo(M)
      if (Ds) { x.show = { link: Ds }; for (const D of Ds) D.viewers.push(B) } else x.show = { own: snapshot(B, M, x) }
    }
    if (B.loose) R.skipped.push(tt('Base “{base}” — Notes were picked without the conditions that could not be imported', { base: B.title }))
  }
  // 5) Per database properties · row values
  for (const D of dbs) obsPlanProps(D, types, infoOf)
  for (const nd of baseNodes) if (nd.kind === 'base') nd.kind = 'obsbase' // Non-database .base file → page holding linked views
  o.obsPlan = { bases, occs, dbs, ctxOf, notes, infoOf }
}
/** Database D properties (row frontmatter + file columns views show + hidden filter columns) and row values */
function obsPlanProps(D, types, infoOf) {
  const viewers = [...new Set([...D.bases, ...D.viewers])]
  const keys = new Map() // Frontmatter name → values
  for (const nd of D.rows) for (const [k, v] of Object.entries(infoOf(nd).props)) {
    if (/^(aliases|alias|cssclasses|cssclass|tags|tag|position)$/.test(k) || (isObj(v) && !Array.isArray(v))) continue
    if (!keys.has(k)) keys.set(k, [])
    keys.get(k).push(v)
  }
  const norm = (x) => str(x).replace(/^note\./, '')
  const grouped = new Set(), shown = []
  for (const B of viewers) for (const v of B.views) {
    const g = isObj(v.raw.groupBy) ? norm(v.raw.groupBy.property) : ''
    if (g) grouped.add(g)
    for (const x of Array.isArray(v.raw.order) ? v.raw.order : []) shown.push(norm(x))
  }
  const disp = (k) => { for (const B of viewers) { const d = B.display[k] || B.display['note.' + k]; if (isObj(d) && str(d.displayName).trim()) return str(d.displayName).trim() } return '' }
  const props = [{ id: 'title', name: disp('file.name') || disp('file.basename') || tt('Name'), type: 'title' }], byKey = new Map([['file.name', props[0]], ['file.basename', props[0]]])
  const names = new Set([props[0].name])
  D.aux = [] // Columns made to move filters: hidden in views
  const addProp = (key, name, type, aux = false) => {
    let nm = name, n = 2
    while (names.has(nm)) nm = name + ' ' + n++
    names.add(nm)
    const p = { id: uid('c'), name: nm, type, ...(OPTION_TYPES.has(type) ? { options: [] } : {}) }
    props.push(p)
    byKey.set(key, p)
    if (aux && !shown.includes(key)) D.aux.push(p.id)
    return p
  }
  // In view display order (valueless columns too), then rest
  const order = [...new Set([...shown.filter((k) => keys.has(k) || !/^(file|formula|this)\./.test(k)), ...keys.keys()])]
  for (const k of order) addProp(k, disp(k) || k, obsPropType(types[k], keys.get(k) || [], grouped.has(k)))
  const asks = (test) => viewers.some((B) => obsUses(B.global, test) || B.views.some((v) => obsUses(v.filter, test)))
  const fileGet = (...ks) => (x) => x.t === 'get' && x.o.t === 'id' && x.o.n === 'file' && ks.includes(x.k)
  if (D.rows.some((nd) => infoOf(nd).tags.length) || shown.includes('file.tags') || asks(fileGet('hasTag', 'tags'))) addProp('file.tags', disp('file.tags') || disp('tags') || 'tags', 'multi_select')
  const folderAsk = asks(fileGet('inFolder', 'folder', 'path')) && new Set(D.rows.map((nd) => infoOf(nd).folder)).size > 1
  if (shown.includes('file.folder') || folderAsk) D.folder = addProp('file.folder', disp('file.folder') || tt('Folder'), 'text', true)
  if (shown.includes('file.path')) addProp('file.path', disp('file.path') || tt('Path'), 'text')
  if (shown.includes('file.links') || asks(fileGet('hasLink', 'links'))) addProp('file.links', disp('file.links') || tt('Link'), 'multi_select', true)
  if (shown.includes('file.mtime') || asks(fileGet('mtime'))) addProp('file.mtime', disp('file.mtime') || tt('Modified'), 'last_edited_time', true)
  if (shown.includes('file.ctime') || asks(fileGet('ctime'))) addProp('file.ctime', disp('file.ctime') || tt('Created'), 'created_time', true)
  const T = {
    prop: (k) => byKey.get(k === 'tags' || k === 'file.tags' ? 'file.tags' : norm(k)) || null,
    opt: (p, name) => {
      name = str(name).trim()
      let x = p.options.find((q) => q.name === name) || p.options.find((q) => q.name.toLowerCase() === name.toLowerCase())
      if (!x) { x = { id: uid('o'), name, color: COLOR_NAMES[p.options.length % COLOR_NAMES.length] }; p.options.push(x) }
      return x.id
    },
    typeOf: (id) => (props.find((p) => p.id === id) || {}).type,
  }
  D.props = props; D.T = T
  D.values = new Map()
  for (const nd of D.rows) {
    const info = infoOf(nd), vals = {}
    for (const [k, p] of byKey) {
      if (p.type === 'title' || READONLY_TYPES.has(p.type)) continue // Time columns are page created · modified times
      const v = k === 'file.tags' ? info.tagNames : k === 'file.links' ? info.linkNames : k === 'file.folder' ? info.folder : k === 'file.path' ? info.path : info.props[k]
      const c = obsCellVal(p, v, T)
      if (c !== undefined) vals[p.id] = c
    }
    D.values.set(nd, vals)
  }
}
const OBS_VIEW = { table: 'table', cards: 'gallery', list: 'list', kanban: 'board', board: 'board' }
/** Expression depending on time (now · today · file times): result changes after import too, stays as view filter */
const obsTimely = (e) => obsUses(e, (x) => obsFileTime(x) || (x.t === 'call' && x.f.t === 'id' && (x.f.n === 'now' || x.f.n === 'today')))
/** One base B view → offidia view (above database D). self: this (inserted spot note). Unmovable in lost */
function obsViewOf(B, bv, D, ctxOf, lost, self) {
  const raw = bv.raw, T = D.T, P = (x) => T.prop(str(x))
  let type = OBS_VIEW[str(raw.type)] || 'table'
  if (!OBS_VIEW[str(raw.type)] && raw.type) lost.push(tt('{type} view as a table', { type: str(raw.type) }))
  const v = makeView(type, D.props)
  v.name = bv.name || VIEW_TYPES[type].label
  const order = (Array.isArray(raw.order) ? raw.order : []).map((x) => ({ key: str(x), p: P(x) }))
  const miss = order.filter((x) => !x.p).map((x) => x.key)
  if (miss.length) lost.push(tt('columns {cols}', { cols: miss.join(', ') }))
  if (order.some((x) => x.p)) {
    const ids = ['title', ...order.filter((x) => x.p).map((x) => x.p.id)]
    v.order = [...new Set(ids)]
    v.hidden = D.props.filter((p) => p.type !== 'title' && !ids.includes(p.id)).map((p) => p.id)
  } else if (D.aux.length) v.hidden = D.aux.slice() // Columns made for filters kept hidden
  for (const s of Array.isArray(raw.sort) ? raw.sort : []) {
    const p = isObj(s) && P(s.property)
    if (p) v.sorts.push({ prop: p.id, desc: /^desc/i.test(str(s.direction)) }); else lost.push(tt('Sort'))
  }
  if (isObj(raw.groupBy)) {
    const p = P(raw.groupBy.property)
    if (p) { v.group = p.id; v.groupCfg = { sort: /^desc/i.test(str(raw.groupBy.direction)) ? 'desc' : 'asc' } } else lost.push(tt('Group'))
  } else if (type !== 'board') delete v.group
  if (type === 'board' && !(v.group && OPTION_TYPES.has(T.typeOf(v.group)))) {
    const g = D.props.find((p) => p.type === 'select' || p.type === 'status')
    if (g) v.group = g.id; else { v.type = type = 'table'; delete v.group; lost.push(tt('board as a table (no select property to group by)')) }
  }
  if (isObj(raw.columnSize)) for (const [k, w] of Object.entries(raw.columnSize)) { const p = P(k); if (p && Number.isFinite(Number(w))) v.widths[p.id] = Math.round(Number(w)) }
  if (raw.image) lost.push(tt('card image'))
  // Filters: base filter + view filter. Conditions true for all rows of this database (not time-dependent) removed
  const all = obsConj(obsAnd([B.global, bv.filter])).filter((c) => {
    if (obsTimely(c)) return true
    try { return !D.rows.every((nd) => obsTruthy(obsEval(c, ctxOf(B, nd, self)))) } catch { return true }
  })
  if (all.length) {
    const TT = { ...T, self, lost: false, frozen: false }
    const f = obsToFilter(obsAnd(all), TT)
    if (!f) lost.push(tt('Filter'))
    else {
      if (TT.lost) lost.push(tt('part of the filter'))
      if (TT.frozen) lost.push(tt('dates relative to today fixed to the import date'))
      if (f.group) { v.filters = f.items; if (f.group === 'or') v.filterOp = 'or' } else v.filters = [f]
    }
  }
  return v
}
/** Base B views (above database D). first: view name first (embed #view), self: this */
function obsViewsOf(B, D, ctxOf, R, first = '', self = B.self) {
  const list = first ? [...B.views.filter((v) => v.name === first), ...B.views.filter((v) => v.name !== first)] : B.views
  return list.map((bv) => {
    const lost = [], v = obsViewOf(B, bv, D, ctxOf, lost, self)
    if (lost.length && !B.reported) R.skipped.push(tt('Base “{base}” › view “{view}” — not carried over: {what}', { base: B.title, view: v.name, what: [...new Set(lost)].join(' · ') }))
    return v
  })
}
/** Insert: fill database properties · row values · views per plan, replace base spots (page · embed · ```base block) with database blocks.
 *  Called after importApply makes pages and sets parents, before fixing bodies */
function obsBasesApply(plan, R) {
  const { occs, dbs, ctxOf, notes } = plan
  const propsOf = (id) => { const D = dbs.find((x) => x.node.page.id === id); return D ? D.node.page.db.props : [] }
  const mention = (nd) => `<a href="#p/${nd.page.id}" data-page="${nd.page.id}">${escapeHtml(nd.page.title || tt('Untitled'))}</a>`
  for (const D of dbs) {
    for (const nd of D.rows) { nd.page.props = D.values.get(nd) || {}; nd.isRow = true }
    if (D.snap) for (const c of D.rows) c.blocks = [newBlock('p', { html: escapeHtml(tt('Original:')) + ' ' + mention(c.src) })] // Copy row: to original note
    const views = obsViewsOf(D.main, D, ctxOf, R, D.first, D.self)
    D.main.reported = true
    D.node.page.blocks = []
    D.node.page.db = normalizeDb({ props: D.props, views })
    R.dbs++
    R.rows += D.rows.length
  }
  const fail = (msg) => [newBlock('p', { html: escapeHtml(msg) })]
  /** One base spot → blocks */
  const blocksFor = (occ) => {
    if (occ.missing) return fail(tt('Obsidian base “{base}” was not found', { base: occ.missing }))
    const B = occ.B
    if (B.err) return fail(tt('Could not import Obsidian base “{base}”: {error}', { base: B.title, error: B.err }))
    if (occ.show.own) return [{ id: uid('b'), type: 'database', db: occ.show.own.node.page.id }] // Inline database in note
    const Ds = occ.show.link, views = []
    for (const D of Ds) for (const v of obsViewsOf(B, D, ctxOf, R, occ.first, occ.self)) { if (Ds.length > 1) v.name += ' · ' + (D.node.page.title || tt('Database')); v.db = D.node.page.id; views.push(v) }
    B.reported = true
    return [{ id: uid('b'), type: 'database', db: views[0].db, views: normLinkedViews({ db: views[0].db, views }, propsOf) }]
  }
  for (const x of occs) {
    if (!x.node || x.node.kind !== 'obsbase') continue
    if (x.B.err) R.skipped.push(tt('{path} — Could not import the Obsidian base: {error}', { path: x.node.path, error: x.B.err }))
    x.node.blocks = blocksFor(x)
  }
  for (const nd of notes) {
    if (!nd.blocks.some((b) => b._obsOcc)) continue
    nd.blocks = nd.blocks.flatMap((b) => (b._obsOcc ? blocksFor(b._obsOcc).map((x) => (b.indent ? { ...x, indent: b.indent } : x)) : [b]))
  }
}
