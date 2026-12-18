// ---- Formula: a hand-written parser and evaluator --------------------------------------------------------
// No eval/Function. Expression -> tokens -> syntax tree (['lit', v] . ['name', n] . ['call', n, args] . ['bin', operator, a, b] . ['neg'|'not', a] . ['if', c, a, b]) -> evaluate.
// Values: number . text . true/false . date (hasTime and end attached to Date) . list (array) . empty (null).
class FxError extends Error {}
class FxCycle extends FxError {}
const fxFail = (msg) => { throw new FxError(msg) }
function fxTokens(src) {
  const out = [], n = src.length
  let i = 0
  while (i < n) {
    const c = src[i]
    if (/\s/.test(c)) { i++; continue }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))
      out.push({ t: 'num', v: parseFloat(m[0]), at: i }); i += m[0].length; continue
    }
    if (c === '"' || c === "'" || c === '“' || c === '”') {
      const close = c === '“' ? '”' : c
      let j = i + 1, s = ''
      for (;;) {
        if (j >= n) fxFail(tt('Unclosed quotation mark'))
        const d = src[j]
        if (d === '\\' && j + 1 < n) { const e = src[j + 1]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e; j += 2; continue }
        if (d === close) break
        s += d; j++
      }
      out.push({ t: 'str', v: s, at: i, end: j + 1 }); i = j + 1; continue
    }
    if (/[\p{L}_$]/u.test(c)) {
      const m = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(src.slice(i))
      out.push({ t: 'id', v: m[0], at: i }); i += m[0].length; continue
    }
    const two = src.slice(i, i + 2)
    if (['==', '!=', '>=', '<=', '&&', '||'].includes(two)) { out.push({ t: 'op', v: two, at: i }); i += 2; continue }
    if ('+-*/%^<>!(),.?:'.includes(c)) { out.push({ t: 'op', v: c, at: i }); i++; continue }
    fxFail(c === '=' ? tt('Use == to test equality') : tt('Invalid character “{ch}” (position {pos})', { ch: c, pos: i + 1 }))
  }
  return out
}
function fxParse(src) {
  const toks = fxTokens(src)
  let k = 0
  const isOp = (v) => !!toks[k] && toks[k].t === 'op' && toks[k].v === v
  const where = () => ' (' + (toks[k] ? tt('near “{tok}” at position {pos}', { pos: toks[k].at + 1, tok: toks[k].v }) : tt('end of formula')) + ')'
  const eat = (v) => { if (!isOp(v)) fxFail(tt('Expected “{tok}”', { tok: v }) + where()); k++ }
  const args = () => {
    const a = []
    eat('(')
    if (!isOp(')')) for (;;) { a.push(cond()); if (isOp(',')) k++; else break }
    eat(')')
    return a
  }
  function primary() {
    const t = toks[k]
    if (!t) fxFail(tt('Unexpected end of formula'))
    k++
    if (t.t === 'num' || t.t === 'str') return ['lit', t.v]
    if (t.t === 'op' && t.v === '(') { const a = cond(); eat(')'); return a }
    if (t.t === 'id') {
      if (isOp('(')) return ['call', t.v, args()]
      const low = t.v.toLowerCase()
      return low === 'true' ? ['lit', true] : low === 'false' ? ['lit', false] : ['name', t.v]
    }
    k--
    fxFail(tt('Unexpected “{tok}”', { tok: t.v }) + where())
  }
  function postfix() { // a.fn(b) = fn(a, b)
    let a = primary()
    while (isOp('.')) {
      k++
      const t = toks[k]
      if (!t || t.t !== 'id') fxFail(tt('Expected a function name after “.”') + where())
      k++
      a = ['call', t.v, [a, ...(isOp('(') ? args() : [])]]
    }
    return a
  }
  function unary() {
    if (isOp('-')) { k++; return ['neg', unary()] }
    if (isOp('+')) { k++; return unary() }
    if (isOp('!') || (toks[k] && toks[k].t === 'id' && toks[k].v.toLowerCase() === 'not')) { k++; return ['not', unary()] }
    const a = postfix()
    if (isOp('^')) { k++; return ['bin', '^', a, unary()] }
    return a
  }
  const level = (next, ops, words = {}) => () => {
    let a = next()
    for (;;) {
      const t = toks[k]
      const op = !t ? null : t.t === 'op' && ops.includes(t.v) ? t.v : t.t === 'id' && Object.hasOwn(words, t.v.toLowerCase()) ? words[t.v.toLowerCase()] : null
      if (!op) return a
      k++
      a = ['bin', op, a, next()]
    }
  }
  const mul = level(unary, ['*', '/', '%'])
  const add = level(mul, ['+', '-'])
  const cmp = level(add, ['<', '>', '<=', '>='])
  const eq = level(cmp, ['==', '!='])
  const and = level(eq, ['&&'], { and: '&&' })
  const or = level(and, ['||'], { or: '||' })
  function cond() {
    const a = or()
    if (!isOp('?')) return a
    k++
    const b = cond()
    eat(':')
    return ['if', a, b, cond()]
  }
  const ast = cond()
  if (k < toks.length) fxFail(tt('Unexpected “{tok}”', { tok: toks[k].v }) + where())
  return ast
}
/** When a property name changes, fix expressions that used it too: prop("old name") -> prop("new name"), and a bare name becomes prop("new name"). Unreadable expressions stay as they are. */
function fxRenameProp(expr, old, name) {
  let toks
  try { toks = fxTokens(str(expr)) } catch { return expr }
  // A let/lets variable (or `current` inside a list operation) shadows a property of the same name, so bare occurrences of that name must not be rewritten to prop("...").
  const shadowed = new Set()
  try {
    const collect = (n) => {
      if (!Array.isArray(n)) return
      if (n[0] === 'call') {
        const low = n[1].toLowerCase()
        if (low === 'let' || low === 'lets') for (let i = 0; i + 1 < n[2].length; i += 2) if (n[2][i][0] === 'name') shadowed.add(n[2][i][1])
        if (['map', 'filter', 'find', 'some', 'every', 'sort'].includes(low)) shadowed.add('current')
      }
      for (const x of n) if (Array.isArray(x)) { if (typeof x[0] === 'string') collect(x); else x.forEach(collect) }
    }
    collect(fxParse(str(expr)))
  } catch { /* unparseable: fall through with token rewriting as before */ }
  const lit = `"${name.replace(/(["\\])/g, '\\$1')}"`, edits = []
  toks.forEach((t, i) => {
    const prev = toks[i - 1], prev2 = toks[i - 2], next = toks[i + 1]
    if (t.t === 'str' && t.v === old && prev && prev.t === 'op' && prev.v === '(' && prev2 && prev2.t === 'id' && prev2.v.toLowerCase() === 'prop') edits.push([t.at, t.end, lit])
    else if (!shadowed.has(old) && t.t === 'id' && t.v === old && !(next && next.t === 'op' && next.v === '(') && !(prev && prev.t === 'op' && prev.v === '.')) edits.push([t.at, t.at + t.v.length, `prop(${lit})`])
  })
  for (const [a, b, text] of edits.reverse()) expr = expr.slice(0, a) + text + expr.slice(b)
  return expr
}
/** Rename a property (property menu). Formulas in the same DB and a button URL's {{name}} follow the new name. */
function renameProp(dbp, p, name) {
  const old = p.name
  p.name = name
  if (old === name || dbp.db.props.some((x) => x !== p && x.name === old)) return // With another property of the same name, the expression points at that property
  for (const x of dbp.db.props) {
    if (x.type === 'formula' && str(x.expr).includes(old)) x.expr = fxRenameProp(x.expr, old, name)
    if (x.type === 'button' && isObj(x.action) && str(x.action.url).includes('{{')) x.action.url = x.action.url.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, n) => (n === old ? `{{${name}}}` : m))
  }
  dbCacheClear()
}
const FX_CACHE = new Map()
/** Expression -> { ast } or { err: error text }. The same expression is parsed only once. */
function fxCompile(expr) {
  expr = str(expr)
  let f = FX_CACHE.get(expr)
  if (f) return f
  try { f = { ast: fxParse(expr) } } catch (e) { f = { err: e instanceof FxError ? e.message : tt('Can’t read this formula') } }
  if (FX_CACHE.size > 400) FX_CACHE.clear()
  FX_CACHE.set(expr, f)
  return f
}
const fxDate = (d, time = false, end = null) => { d.hasTime = !!time; d.end = end; return d }
function fxParseLocal(s) { const m = str(s).match(DATE_RE); return m ? fxDate(new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)), !!m[4]) : null }
function fxFromDateVal(v) { const r = dateRange(v); if (!r) return null; const d = fxParseLocal(r.start); d.end = r.end ? fxParseLocal(r.end) : null; return d }
const fxOkDate = (d) => d instanceof Date && !Number.isNaN(+d)
/** Formula value -> same shape as a stored value (number . text . true/false . date text . null). Lists join with ", ". */
function fxOut(v) {
  if (v == null) return null
  if (v instanceof Date) return fxOkDate(v) ? dateStr(v, v.hasTime) + (fxOkDate(v.end) ? '/' + dateStr(v.end, v.end.hasTime) : '') : null
  if (Array.isArray(v)) return v.map(fxStr).join(', ')
  if (typeof v === 'number') return Number.isFinite(v) ? +v.toPrecision(15) : null
  return v
}
function fxStr(v) {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number') return Number.isFinite(v) ? String(+v.toPrecision(15)) : ''
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (v instanceof Date) return fxOkDate(v) ? fmtDateRange(fxOut(v)) : ''
  if (Array.isArray(v)) return v.map(fxStr).join(', ')
  return ''
}
function fxNum(v) {
  if (typeof v === 'number') return v
  if (v == null || v === '') return 0
  if (typeof v === 'boolean') return v ? 1 : 0
  if (v instanceof Date) return v.getTime()
  if (typeof v === 'string') { const n = Number(v.replace(/,/g, '')); if (!Number.isNaN(n)) return n }
  fxFail(tt('Not a number: {value}', { value: fxStr(v).slice(0, 20) }))
}
const fxBool = (v) => (typeof v === 'boolean' ? v : v == null ? false : typeof v === 'number' ? v !== 0 && !Number.isNaN(v) : typeof v === 'string' ? v !== '' : Array.isArray(v) ? v.length > 0 : true)
const fxEmpty = (v) => v == null || v === '' || v === 0 || v === false || (Array.isArray(v) && !v.length) || (typeof v === 'number' && Number.isNaN(v))
function fxD(v) {
  if (v == null || v === '') return null
  if (v instanceof Date) return fxOkDate(v) ? v : null
  if (typeof v === 'number') return fxDate(new Date(v), true)
  if (typeof v === 'string') { const d = fxFromDateVal(parseDateRangeLoose(v)); if (d) return d }
  fxFail(tt('Not a date: {value}', { value: fxStr(v).slice(0, 20) }))
}
function fxEq(a, b) {
  if (fxEmptyish(a) && fxEmptyish(b)) return true
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  if (Array.isArray(a) || Array.isArray(b)) return fxStr(a) === fxStr(b)
  if (typeof a === 'number' && typeof b === 'string') return String(a) === b
  if (typeof a === 'string' && typeof b === 'number') return a === String(b)
  return a === b
}
const fxEmptyish = (v) => v == null || v === '' || (Array.isArray(v) && !v.length)
function fxCmp(a, b) {
  if (a instanceof Date || b instanceof Date) { const x = fxD(a), y = fxD(b); return (x ? x.getTime() : 0) - (y ? y.getTime() : 0) }
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b, 'ko', { numeric: true }) // Comparison rules are fixed so formula results do not depend on the display language
  return fxNum(a) - fxNum(b)
}
function fxBin(op, x, y, cx) {
  if (op === '&&') return fxBool(fxEval(x, cx)) && fxBool(fxEval(y, cx))
  if (op === '||') return fxBool(fxEval(x, cx)) || fxBool(fxEval(y, cx))
  const a = fxEval(x, cx), b = fxEval(y, cx)
  switch (op) {
    case '+': return typeof a === 'string' || typeof b === 'string' || Array.isArray(a) || Array.isArray(b) ? fxStr(a) + fxStr(b) : fxNum(a) + fxNum(b)
    case '-': return fxNum(a) - fxNum(b)
    case '*': return fxNum(a) * fxNum(b)
    case '/': return fxNum(a) / fxNum(b)
    case '%': return fxNum(a) % fxNum(b)
    case '^': return Math.pow(fxNum(a), fxNum(b))
    case '==': return fxEq(a, b)
    case '!=': return !fxEq(a, b)
    case '<': return fxCmp(a, b) < 0
    case '>': return fxCmp(a, b) > 0
    case '<=': return fxCmp(a, b) <= 0
    case '>=': return fxCmp(a, b) >= 0
  }
  fxFail(tt('Unknown operator “{op}”', { op }))
}
// Unit names: input words used in expressions (English and Korean both accepted), so they are not translated.
const FX_UNITS = { year: ['years', 'year', 'y', 'year'], quarter: ['quarters', 'quarter', 'q', 'quarter'], month: ['months', 'month', 'month', 'month', 'month'], week: ['weeks', 'week', 'w', 'week'], // i18n-ignore
  day: ['days', 'day', 'd', 'day'], hour: ['hours', 'hour', 'h', 'hour'], minute: ['minutes', 'minute', 'min', 'm', 'minute'], second: ['seconds', 'second', 'sec', 's', 'second'], millisecond: ['milliseconds', 'millisecond', 'ms'] } // i18n-ignore
function fxUnit(u, fallback) {
  const s = fxStr(u).trim().toLowerCase()
  if (!s && fallback) return fallback
  for (const [k, names] of Object.entries(FX_UNITS)) if (names.includes(s)) return k
  fxFail(tt('Unknown unit “{unit}” (years · months · weeks · days · hours · minutes)', { unit: s }))
}
function fxAddMonths(d, n) {
  const r = new Date(d.getTime()), day = r.getDate()
  r.setDate(1)
  r.setMonth(r.getMonth() + n)
  r.setDate(Math.min(day, new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate()))
  return r
}
function fxShift(d, n, unit) {
  if (!d) return null
  const u = fxUnit(unit)
  let r = new Date(d.getTime())
  switch (u) {
    case 'year': r = fxAddMonths(d, Math.trunc(n) * 12); break
    case 'quarter': r = fxAddMonths(d, Math.trunc(n) * 3); break
    case 'month': r = fxAddMonths(d, Math.trunc(n)); break
    case 'week': r.setDate(r.getDate() + Math.trunc(n) * 7); break
    case 'day': r.setDate(r.getDate() + Math.trunc(n)); break
    case 'hour': r.setTime(r.getTime() + n * 36e5); break
    case 'minute': r.setTime(r.getTime() + n * 6e4); break
    case 'second': r.setTime(r.getTime() + n * 1000); break
    default: r.setTime(r.getTime() + n)
  }
  return fxDate(r, d.hasTime || ['hour', 'minute', 'second', 'millisecond'].includes(u))
}
/** a - b as a unit (fraction dropped). Wall-clock based, so daylight saving does not shift it. */
function fxBetween(a, b, unit) {
  if (!a || !b) return null
  const u = fxUnit(unit, 'day')
  const wall = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds())
  const ms = wall(a) - wall(b)
  if (u === 'year' || u === 'quarter' || u === 'month') {
    let m = (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth()
    const anchor = fxAddMonths(b, m)
    if (m > 0 && anchor > a) m--; else if (m < 0 && anchor < a) m++
    return Math.trunc(m / (u === 'year' ? 12 : u === 'quarter' ? 3 : 1)) + 0
  }
  return Math.trunc(ms / { week: 6048e5, day: 864e5, hour: 36e5, minute: 6e4, second: 1000, millisecond: 1 }[u]) + 0
}
/** formatDate's MMMM: long month name (December). MMM is fmtMonth (Dec) */
const fxMonthLong = (m) => (UI_LANG === 'ko' ? fmtMonth(m) : uiFmt({ month: 'long' }, 2000, m))
function fxFormatDate(d, fmt) {
  if (!d) return ''
  const H = d.getHours(), Mo = d.getMonth() + 1, W = d.getDay()
  const T = { YYYY: d.getFullYear(), YY: pad2(d.getFullYear() % 100), MMMM: fxMonthLong(Mo), MMM: fmtMonth(Mo), MM: pad2(Mo), M: Mo,
    DD: pad2(d.getDate()), D: d.getDate(), dddd: fmtDow(W, 'long'), ddd: fmtDow(W, 'short'), dd: fmtDow(W, 'short'), d: W,
    HH: pad2(H), H, hh: pad2(H % 12 || 12), h: H % 12 || 12, mm: pad2(d.getMinutes()), m: d.getMinutes(), ss: pad2(d.getSeconds()), s: d.getSeconds(), A: H < 12 ? 'AM' : 'PM', a: H < 12 ? 'am' : 'pm' }
  return fmt.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|dd|d|HH|H|hh|h|mm|m|ss|s|A|a/g, (t, lit) => (lit != null ? lit : String(T[t])))
}
function fxRe(v, flags = '') { const s = fxStr(v); try { return new RegExp(s, flags) } catch { return new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags) } }
/** Numbers only, from the arguments (lists flattened) */
const fxNums = (a) => a.flat(Infinity).filter((v) => v != null && v !== '' && typeof v !== 'boolean').map(fxNum).filter((n) => !Number.isNaN(n))
const fxList = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v])
const fxRound = (x, d = 0) => { const f = Math.pow(10, Math.max(-10, Math.min(10, Math.trunc(d)))); return Math.round((x + Number.EPSILON) * f) / f }
const fxDatePart = (fn) => (a) => { const d = fxD(a[0]); return d ? fn(d) : null }
// Function table (names are lowercase). if . ifs . and . or evaluate only needed arguments, so fxEval handles them directly.
const FX = Object.assign(Object.create(null), {
  prop: (a, cx) => { const name = fxStr(a[0]), p = cx.dbp.db.props.find((x) => x.name === name); if (!p) fxFail(tt('No property named “{name}”', { name })); return fxProp(cx, p) },
  empty: (a) => fxEmpty(a[0]),
  not: (a) => !fxBool(a[0]),
  concat: (a) => (a.some(Array.isArray) ? a.flatMap(fxList) : a.map(fxStr).join('')),
  join: (a) => (Array.isArray(a[0]) ? a[0].map(fxStr).join(a.length > 1 ? fxStr(a[1]) : ', ') : a.slice(1).flatMap(fxList).map(fxStr).join(fxStr(a[0]))),
  format: (a) => fxStr(a[0]),
  length: (a) => (Array.isArray(a[0]) ? a[0].length : [...fxStr(a[0])].length),
  contains: (a) => (Array.isArray(a[0]) && a[0].some((x) => fxStr(x) === fxStr(a[1]))) || fxStr(a[0]).includes(fxStr(a[1])),
  test: (a) => fxRe(a[1]).test(fxStr(a[0])),
  replace: (a) => fxStr(a[0]).replace(fxRe(a[1]), fxStr(a[2])),
  replaceall: (a) => fxStr(a[0]).replace(fxRe(a[1], 'g'), fxStr(a[2])),
  lower: (a) => fxStr(a[0]).toLowerCase(),
  upper: (a) => fxStr(a[0]).toUpperCase(),
  trim: (a) => fxStr(a[0]).trim(),
  startswith: (a) => fxStr(a[0]).startsWith(fxStr(a[1])),
  endswith: (a) => fxStr(a[0]).endsWith(fxStr(a[1])),
  repeat: (a) => fxStr(a[0]).repeat(Math.max(0, Math.min(1000, Math.trunc(fxNum(a[1]))))).slice(0, 10000),
  slice: (a) => { const s = Array.isArray(a[0]) ? a[0] : [...fxStr(a[0])], r = s.slice(fxNum(a[1]), a[2] == null ? undefined : fxNum(a[2])); return Array.isArray(a[0]) ? r : r.join('') },
  substring: (a) => FX.slice(a),
  first: (a) => { const l = fxList(a[0]); return l.length ? l[0] : null },
  last: (a) => { const l = fxList(a[0]); return l.length ? l[l.length - 1] : null },
  at: (a) => { const l = fxList(a[0]), v = l[Math.trunc(fxNum(a[1]))]; return v === undefined ? null : v },
  unique: (a) => { const seen = new Set(); return fxList(a[0]).filter((x) => { const k = fxStr(x); if (seen.has(k)) return false; seen.add(k); return true }) },
  flat: (a) => fxList(a[0]).flat(a[1] == null ? Infinity : Math.max(0, Math.trunc(fxNum(a[1])))),
  includes: (a) => FX.contains(a),
  tonumber: (a) => { const v = a[0]; return typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : v instanceof Date ? v.getTime() : parseNum(fxStr(v)) },
  abs: (a) => Math.abs(fxNum(a[0])), ceil: (a) => Math.ceil(fxNum(a[0])), floor: (a) => Math.floor(fxNum(a[0])),
  round: (a) => fxRound(fxNum(a[0]), a[1] == null ? 0 : fxNum(a[1])),
  sqrt: (a) => Math.sqrt(fxNum(a[0])), cbrt: (a) => Math.cbrt(fxNum(a[0])), pow: (a) => Math.pow(fxNum(a[0]), fxNum(a[1])),
  exp: (a) => Math.exp(fxNum(a[0])), ln: (a) => Math.log(fxNum(a[0])), log10: (a) => Math.log10(fxNum(a[0])), log2: (a) => Math.log2(fxNum(a[0])),
  sign: (a) => Math.sign(fxNum(a[0])), mod: (a) => fxNum(a[0]) % fxNum(a[1]),
  min: (a) => { const x = fxNums(a); return x.length ? Math.min(...x) : null },
  max: (a) => { const x = fxNums(a); return x.length ? Math.max(...x) : null },
  sum: (a) => fxNums(a).reduce((s, x) => s + x, 0),
  mean: (a) => { const x = fxNums(a); return x.length ? x.reduce((s, v) => s + v, 0) / x.length : null },
  average: (a) => FX.mean(a),
  median: (a) => { const x = fxNums(a).sort((p, q) => p - q); return !x.length ? null : x.length % 2 ? x[(x.length - 1) / 2] : (x[x.length / 2 - 1] + x[x.length / 2]) / 2 },
  pi: () => Math.PI, e: () => Math.E,
  now: () => fxDate(new Date(), true),
  today: () => { const d = new Date(); return fxDate(new Date(d.getFullYear(), d.getMonth(), d.getDate())) },
  dateadd: (a) => fxShift(fxD(a[0]), fxNum(a[1]), a[2]),
  datesubtract: (a) => fxShift(fxD(a[0]), -fxNum(a[1]), a[2]),
  datebetween: (a) => fxBetween(fxD(a[0]), fxD(a[1]), a[2]),
  formatdate: (a) => fxFormatDate(fxD(a[0]), a[1] == null ? 'YYYY-MM-DD' : fxStr(a[1])),
  parsedate: (a) => { try { return fxD(fxStr(a[0])) } catch { return null } },
  datestart: (a) => { const d = fxD(a[0]); return d ? fxDate(new Date(d.getTime()), d.hasTime) : null },
  dateend: (a) => { const d = fxD(a[0]); if (!d) return null; const e = fxOkDate(d.end) ? d.end : d; return fxDate(new Date(e.getTime()), e.hasTime) },
  daterange: (a) => { const s = fxD(a[0]), e = fxD(a[1]); if (!s || !e) return s || e; return fxDate(new Date(s.getTime()), s.hasTime, fxDate(new Date(e.getTime()), e.hasTime)) },
  year: fxDatePart((d) => d.getFullYear()), month: fxDatePart((d) => d.getMonth() + 1), date: fxDatePart((d) => d.getDate()), day: fxDatePart((d) => d.getDay()),
  hour: fxDatePart((d) => d.getHours()), minute: fxDatePart((d) => d.getMinutes()), timestamp: fxDatePart((d) => d.getTime()),
  fromtimestamp: (a) => fxDate(new Date(fxNum(a[0])), true),
  id: (a, cx) => cx.row.id,
})
FX.start = FX.datestart; FX.end = FX.dateend
// Help shown in the formula editor: [displayed shape, description]. Clicking inserts only up to "(" (the function name), so the translation must also start with the function name and "(".
const FX_HELP = [
  [tt('prop("Name")'), tt('Property value')], [tt('if(condition, ifTrue, ifFalse)'), tt('Choose by condition')], [tt('ifs(condition1, value1, …, otherwise)'), tt('Multiple conditions')], ['and(a, b)', tt('All true (a and b)')], ['or(a, b)', tt('Any true (a or b)')], ['not(a)', tt('Negate')], [tt('empty(value)'), tt('Is empty')],
  ['let(name, value, expression)', tt('Name a variable')], ['lets(name1, value1, …, expression)', tt('Name several variables')], ['map(list, expression)', tt('Transform each value (current)')], ['filter(list, expression)', tt('Keep matching values (current)')], ['find(list, expression)', tt('First matching value (current)')], ['sort(list)', tt('Sort a list')], ['flat(list)', tt('Flatten nested lists')],
  ['concat(a, b, …)', tt('Join text')], [tt('format(value)'), tt('Convert to text')], [tt('length(text)'), tt('Character count')], [tt('contains(text, search)'), tt('Contains')], [tt('replace(text, find, replacement)'), tt('Replace first match')], [tt('replaceAll(text, find, replacement)'), tt('Replace all matches')],
  [tt('lower(text)'), tt('Lowercase')], [tt('upper(text)'), tt('Uppercase')], [tt('slice(text, start, end)'), tt('Extract part')], [tt('toNumber(value)'), tt('Convert to number')],
  [tt('round(number, digits)'), tt('Round')], [tt('floor(number)'), tt('Round down')], [tt('ceil(number)'), tt('Round up')], [tt('abs(number)'), tt('Absolute value')], ['min(a, b, …)', tt('Smallest number')], ['max(a, b, …)', tt('Largest number')], ['sum(a, b, …)', tt('Sum')], ['mean(a, b, …)', tt('Average')],
  ['now()', tt('Now')], ['today()', tt('Today')], [tt('dateAdd(date, number, "days")'), tt('Add to date')], [tt('dateSubtract(date, number, "days")'), tt('Subtract from date')], [tt('dateBetween(date1, date2, "days")'), tt('date1 − date2')],
  [tt('formatDate(date, "YYYY-MM-DD")'), tt('Format date as text')], [tt('dateStart(date)'), tt('Start of a date range')], [tt('dateEnd(date)'), tt('End of a date range')], [tt('year(date)'), tt('Year · month · date · day (weekday 0–6) · hour · minute')],
]
const fxWithVar = (cx, name, value) => ({ ...cx, vars: Object.assign(Object.create(null), cx.vars, { [name]: value }) })
function fxEval(n, cx) {
  switch (n[0]) {
    case 'lit': return n[1]
    case 'name': {
      if (cx.vars && Object.hasOwn(cx.vars, n[1])) return cx.vars[n[1]]
      const p = cx.dbp.db.props.find((x) => x.name === n[1])
      if (p) return fxProp(cx, p)
      const low = n[1].toLowerCase()
      if (low in FX && FX[low].length === 0) return FX[low]([], cx)
      return fxFail(tt('Unknown name “{name}”. Refer to properties as prop("Name").', { name: n[1] }))
    }
    case 'neg': return -fxNum(fxEval(n[1], cx))
    case 'not': return !fxBool(fxEval(n[1], cx))
    case 'if': return fxBool(fxEval(n[1], cx)) ? fxEval(n[2], cx) : fxEval(n[3], cx)
    case 'bin': return fxBin(n[1], n[2], n[3], cx)
    case 'call': {
      const low = n[1].toLowerCase(), a = n[2]
      if (low === 'if') { if (a.length < 2) fxFail(tt('Usage: if(condition, valueIfTrue, valueIfFalse)')); return fxBool(fxEval(a[0], cx)) ? fxEval(a[1], cx) : a[2] ? fxEval(a[2], cx) : null }
      if (low === 'ifs') { for (let i = 0; i + 1 < a.length; i += 2) if (fxBool(fxEval(a[i], cx))) return fxEval(a[i + 1], cx); return a.length % 2 ? fxEval(a[a.length - 1], cx) : null }
      if (low === 'and') { for (const x of a) if (!fxBool(fxEval(x, cx))) return false; return true }
      if (low === 'or') { for (const x of a) if (fxBool(fxEval(x, cx))) return true; return false }
      // let(name, value, expression) / lets(name1, value1, …, expression): the name is a bare identifier,
      // later lets values may use earlier names, and the variable shadows a property of the same name.
      if (low === 'let' || low === 'lets') {
        if (a.length < 3 || a.length % 2 === 0) fxFail(tt('Usage: let(name, value, expression)'))
        let scope = cx
        for (let i = 0; i + 1 < a.length; i += 2) {
          if (a[i][0] !== 'name') fxFail(tt('Usage: let(name, value, expression)'))
          scope = fxWithVar(scope, a[i][1], fxEval(a[i + 1], scope))
        }
        return fxEval(a[a.length - 1], scope)
      }
      // map/filter/find/some/every(list, expression) and sort(list[, keyExpression]): `current` binds per item.
      if (['map', 'filter', 'find', 'some', 'every'].includes(low) || (low === 'sort' && a.length > 1)) {
        if (a.length !== 2) fxFail(tt('“{name}” needs a list and an expression', { name: n[1] }))
        const list = fxList(fxEval(a[0], cx)), run = (item) => fxEval(a[1], fxWithVar(cx, 'current', item))
        if (low === 'map') return list.map(run)
        if (low === 'filter') return list.filter((item) => fxBool(run(item)))
        if (low === 'find') { const hit = list.find((item) => fxBool(run(item))); return hit === undefined ? null : hit }
        if (low === 'some') return list.some((item) => fxBool(run(item)))
        if (low === 'every') return list.every((item) => fxBool(run(item)))
        return list.map((item, i) => [run(item), i, item]).sort((x, y) => fxCmp(x[0], y[0]) || x[1] - y[1]).map((x) => x[2])
      }
      if (low === 'sort') { if (a.length !== 1) fxFail(tt('“{name}” needs a list and an expression', { name: n[1] })); return fxList(fxEval(a[0], cx)).slice().sort(fxCmp) }
      if (!(low in FX)) fxFail(tt('Unknown function “{name}”', { name: n[1] }))
      return FX[low](a.map((x) => fxEval(x, cx)), cx)
    }
  }
  return null
}
/** Value returned by prop("..."): property type -> formula value */
function fxProp(cx, p) {
  const row = cx.row, raw = row.props ? row.props[p.id] : undefined
  switch (p.type) {
    case 'title': return row.title || ''
    case 'number': { const n = Number(raw); return raw === '' || raw == null || !Number.isFinite(n) ? null : n }
    case 'checkbox': return !!raw
    case 'select': case 'status': { const o = optOf(p, raw); return o ? o.name : '' }
    case 'multi_select': return (Array.isArray(raw) ? raw : []).map((id) => (optOf(p, id) || {}).name).filter(Boolean)
    case 'date': return fxFromDateVal(raw)
    case 'created_time': case 'last_edited_time': { const v = propVal(row, p), d = v ? new Date(v) : null; return fxOkDate(d) ? fxDate(d, true) : null }
    case 'person': case 'created_by': case 'last_edited_by': return valItems(row, p) // List of person names
    case 'formula': return formulaRaw(row, p, cx.dbp)
    case 'rollup': { const r = rollupRaw(row, p, cx.dbp); return r.kind === 'date' ? fxFromDateVal(r.value) : r.value }
    case 'relation': return relRows(row, p).map((r) => r.title || '')
    case 'files': return fileList(row, p).map((f) => f.name)
    case 'button': return null
    default: return valText(row, p)
  }
}
/** Formula value (dates are Date, lists stay arrays). Errors and cycles are null. */
function formulaRaw(row, p, dbp = dbPageOf(row.parent)) {
  const c = dbCache(), key = row.id + '|' + p.id
  if (c.vals.has(key)) return c.vals.get(key)
  let out = null
  if (c.stack.has(key)) throw new FxCycle(tt('Circular reference: “{name}” refers back to itself', { name: p.name }))
  if (dbp && str(p.expr).trim()) {
    c.stack.add(key)
    try { const f = fxCompile(p.expr); if (f.ast) out = fxEval(f.ast, { row, dbp }) }
    catch (e) { if (e instanceof FxCycle && c.stack.size > 1) throw e; out = null } // A cycle empties the whole loop
    finally { c.stack.delete(key) }
    if (typeof out === 'number' && !Number.isFinite(out)) out = null
    c.vals.set(key, out)
  }
  return out
}
/** Result type of a formula: fixed by the first row that yields a value */
function formulaKind(p) {
  const c = dbCache()
  if (c.kinds.has(p)) return c.kinds.get(p)
  let kind = 'text'
  c.kinds.set(p, kind)
  const dbp = S.doc.pages.find((d) => d.db && d.db.props.includes(p))
  if (dbp) for (const r of dbRows(dbp)) {
    const v = formulaRaw(r, p, dbp)
    if (v == null || v === '') continue
    kind = v instanceof Date ? 'date' : typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'checkbox' : 'text'
    break
  }
  c.kinds.set(p, kind)
  return kind
}
/** Check the expression being edited -> { error } or { sample: first row's result text } */
function formulaCheck(dbp, expr) {
  if (!str(expr).trim()) return { sample: '' }
  const f = fxCompile(expr)
  if (f.err) return { error: f.err }
  const names = new Set(dbp.db.props.map((p) => p.name))
  let bad = null
  const walk = (n, vars = new Set()) => {
    if (!Array.isArray(n) || bad) return
    if (n[0] === 'name') {
      if (!vars.has(n[1]) && !names.has(n[1]) && !(n[1].toLowerCase() in FX)) bad = tt('Unknown name “{name}”. Refer to properties as prop("Name").', { name: n[1] })
      return
    }
    if (n[0] !== 'call') { for (const x of n) if (Array.isArray(x)) walk(x, vars); return }
    const low = n[1].toLowerCase(), a = n[2]
    if (low === 'prop' && a[0] && a[0][0] === 'lit' && !names.has(fxStr(a[0][1]))) { bad = tt('No property named “{name}”', { name: fxStr(a[0][1]) }); return }
    if (low === 'let' || low === 'lets') {
      if (a.length < 3 || a.length % 2 === 0 || a.some((x, i) => i % 2 === 0 && i + 1 < a.length && x[0] !== 'name')) { bad = tt('Usage: let(name, value, expression)'); return }
      const scope = new Set(vars)
      for (let i = 0; i + 1 < a.length; i += 2) { walk(a[i + 1], scope); scope.add(a[i][1]) }
      walk(a[a.length - 1], scope)
      return
    }
    if (['map', 'filter', 'find', 'some', 'every', 'sort'].includes(low)) {
      if (!a.length || a.length > 2) { bad = tt('“{name}” needs a list and an expression', { name: n[1] }); return }
      walk(a[0], vars)
      if (a[1]) walk(a[1], new Set([...vars, 'current']))
      return
    }
    if (!(low in FX) && !['if', 'ifs', 'and', 'or'].includes(low)) { bad = tt('Unknown function “{name}”', { name: n[1] }); return }
    for (const x of a) walk(x, vars)
  }
  walk(f.ast)
  if (bad) return { error: bad }
  const row = dbRows(dbp)[0]
  if (!row) return { sample: tt('No rows to preview') }
  try {
    const v = fxEval(f.ast, { row, dbp })
    return { sample: tt('First row: {value}', { value: v == null || v === '' ? tt('(empty)') : typeof v === 'boolean' ? (v ? tt('✓ true') : tt('false')) : typeof v === 'string' ? `"${v}"` : fxStr(v) }) }
  } catch (e) { return { error: e instanceof FxError ? e.message : tt('Can’t calculate') } }
}

