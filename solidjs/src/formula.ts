// Minimal database formula evaluator for the expressions used in Offidia
// documents: prop("Name"), arithmetic, comparisons, logic, string concat,
// if(), round(), format(), floor(), abs(), len(). Returns undefined on any
// unsupported syntax or type error (callers render ƒx).

type Tok =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }

function tokenize(src: string): Tok[] | null {
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (/\s/.test(ch)) { i++; continue }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i
      while (j < src.length && /[0-9.]/.test(src[j])) j++
      out.push({ t: 'num', v: Number(src.slice(i, j)) })
      i = j
      continue
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1
      let s = ''
      while (j < src.length && src[j] !== ch) {
        if (src[j] === '\\') { s += src[j + 1] ?? ''; j += 2 }
        else { s += src[j]; j++ }
      }
      if (j >= src.length) return null
      out.push({ t: 'str', v: s })
      i = j + 1
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i
      while (j < src.length && /[\w]/.test(src[j])) j++
      out.push({ t: 'id', v: src.slice(i, j) })
      i = j
      continue
    }
    const two = src.slice(i, i + 2)
    if (['==', '!=', '>=', '<=', '&&', '||'].includes(two)) { out.push({ t: 'op', v: two }); i += 2; continue }
    if ('+-*/%(),<>!'.includes(ch)) { out.push({ t: 'op', v: ch }); i++; continue }
    return null
  }
  return out
}

type Val = number | string | boolean | undefined

class P {
  pos = 0
  constructor(private toks: Tok[], private ctx: Record<string, Val>) {}
  peek(): Tok | undefined { return this.toks[this.pos] }
  next(): Tok | undefined { return this.toks[this.pos++] }
  expectOp(v: string): boolean {
    const t = this.peek()
    if (t && t.t === 'op' && t.v === v) { this.pos++; return true }
    return false
  }
  parseOr(): Val {
    let l = this.parseAnd()
    while (this.peek()?.t === 'op' && (this.peek() as any).v === '||') {
      this.next()
      const r = this.parseAnd()
      l = l === undefined || r === undefined ? undefined : Boolean(l) || Boolean(r)
    }
    return l
  }
  parseAnd(): Val {
    let l = this.parseCmp()
    while (this.peek()?.t === 'op' && (this.peek() as any).v === '&&') {
      this.next()
      const r = this.parseCmp()
      l = l === undefined || r === undefined ? undefined : Boolean(l) && Boolean(r)
    }
    return l
  }
  parseCmp(): Val {
    let l = this.parseAdd()
    for (;;) {
      const t = this.peek()
      if (!t || t.t !== 'op' || !['==', '!=', '>=', '<=', '>', '<'].includes(t.v)) return l
      this.next()
      const r = this.parseAdd()
      if (l === undefined || r === undefined) { l = undefined; continue }
      switch (t.v) {
        case '==': l = l === r; break
        case '!=': l = l !== r; break
        case '>=': l = Number(l) >= Number(r); break
        case '<=': l = Number(l) <= Number(r); break
        case '>': l = Number(l) > Number(r); break
        case '<': l = Number(l) < Number(r); break
      }
    }
  }
  parseAdd(): Val {
    let l = this.parseMul()
    for (;;) {
      const t = this.peek()
      if (!t || t.t !== 'op' || (t.v !== '+' && t.v !== '-')) return l
      this.next()
      const r = this.parseMul()
      if (l === undefined || r === undefined) { l = undefined; continue }
      if (t.v === '+' && (typeof l === 'string' || typeof r === 'string')) l = String(l) + String(r)
      else l = t.v === '+' ? Number(l) + Number(r) : Number(l) - Number(r)
    }
  }
  parseMul(): Val {
    let l = this.parseUnary()
    for (;;) {
      const t = this.peek()
      if (!t || t.t !== 'op' || !['*', '/', '%'].includes(t.v)) return l
      this.next()
      const r = this.parseUnary()
      if (l === undefined || r === undefined) { l = undefined; continue }
      const a = Number(l), b = Number(r)
      l = t.v === '*' ? a * b : t.v === '/' ? (b === 0 ? undefined : a / b) : (b === 0 ? undefined : a % b)
    }
  }
  parseUnary(): Val {
    const t = this.peek()
    if (t && t.t === 'op' && t.v === '-') { this.next(); const v = this.parseUnary(); return v === undefined ? undefined : -Number(v) }
    if (t && t.t === 'op' && t.v === '!') { this.next(); const v = this.parseUnary(); return v === undefined ? undefined : !v }
    return this.parsePrimary()
  }
  parsePrimary(): Val {
    const t = this.next()
    if (!t) return undefined
    if (t.t === 'num' || t.t === 'str') return t.v
    if (t.t === 'op' && t.v === '(') {
      const v = this.parseOr()
      return this.expectOp(')') ? v : undefined
    }
    if (t.t === 'id') {
      if (t.v === 'true') return true
      if (t.v === 'false') return false
      if (this.expectOp('(')) {
        const args: Val[] = []
        if (!this.expectOp(')')) {
          for (;;) {
            args.push(this.parseOr())
            if (this.expectOp(')')) break
            if (!this.expectOp(',')) return undefined
          }
        }
        switch (t.v) {
          case 'prop': return typeof args[0] === 'string' ? this.ctx[args[0]] : undefined
          case 'if': return args.length >= 2 ? (args[0] ? args[1] : args[2]) : undefined
          case 'round': return args[0] === undefined ? undefined : Math.round(Number(args[0]))
          case 'floor': return args[0] === undefined ? undefined : Math.floor(Number(args[0]))
          case 'abs': return args[0] === undefined ? undefined : Math.abs(Number(args[0]))
          case 'len': return args[0] === undefined ? undefined : String(args[0]).length
          case 'format': return args[0] === undefined ? undefined : String(Math.round(Number(args[0]) * 100) / 100)
          default: return undefined
        }
      }
      return this.ctx[t.v]
    }
    return undefined
  }
}

export function evalFormula(expr: string, ctx: Record<string, Val>): Val {
  try {
    const toks = tokenize(expr)
    if (!toks || !toks.length) return undefined
    const p = new P(toks, ctx)
    const v = p.parseOr()
    return p.pos === toks.length ? v : undefined
  } catch {
    return undefined
  }
}
