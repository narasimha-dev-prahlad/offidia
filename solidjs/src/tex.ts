// TeX subset -> HTML: fractions, roots, sub/superscripts, common symbols.
// Unknown commands render as their name; everything is escaped first.

const SYMBOLS: Record<string, string> = {
  infty: '∞', pi: 'π', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', theta: 'θ', lambda: 'λ',
  mu: 'μ', sigma: 'σ', phi: 'φ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', int: '∫', sum: 'Σ', prod: '∏',
  in: '∈', le: '≤', ge: '≥', ne: '≠', approx: '≈', times: '×', cdot: '·', div: '÷',
  to: '→', rightarrow: '→', leftarrow: '←', pm: '±', sqrt: '√', log: 'log', ln: 'ln',
  sin: 'sin', cos: 'cos', tan: 'tan', lim: 'lim', det: 'det', exp: 'exp',
  left: '', right: '', big: '', Big: '', text: '', mathrm: '', mathbf: '', small: '',
  limits: '', nolimits: '', displaystyle: '', quad: '  ', qquad: '    ', vert: '|', mid: '|', parallel: '∥', perp: '⊥', angle: '∠', triangle: '△', circ: '○', bullet: '•', star: '★', colon: ':', ast: '*', prime: '′', emptyset: '∅', partial: '∂', nabla: '∇', therefore: '∴', because: '∵', forall: '∀', exists: '∃', neg: '¬', land: '∧', lor: '∨', subset: '⊂', supset: '⊃', cup: '∪', cap: '∩', oplus: '⊕', otimes: '⊗', sim: '∼', cong: '≅', equiv: '≡', propto: '∝', degree: '°', ell: 'ℓ', hbar: 'ℏ',
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function braced(s: string, i: number): [string, number] {
  // s[i] === '{': return inner content (nesting-aware) and index past '}'
  let depth = 0
  let j = i
  for (; j < s.length; j++) {
    if (s[j] === '{') depth++
    else if (s[j] === '}') {
      depth--
      if (depth === 0) return [s.slice(i + 1, j), j + 1]
    }
  }
  return [s.slice(i + 1), s.length]
}

function convert(s: string): string {
  let out = ''
  let i = 0
  while (i < s.length) {
    const ch = s[i]
    if (ch === '\\') {
      const m = /^\\([A-Za-z]+)/.exec(s.slice(i))
      if (!m) { out += esc(s[i + 1] ?? ''); i += 2; continue }
      const cmd = m[1]
      i += m[0].length
      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        let a = ''
        let b = ''
        if (s[i] === '{') { const r = braced(s, i); a = r[0]; i = r[1] }
        if (s[i] === '{') { const r = braced(s, i); b = r[0]; i = r[1] }
        out += `<span class="tex-frac"><span>${convert(a)}</span><span>${convert(b)}</span></span>`
        continue
      }
      if (cmd === 'sqrt') {
        let inner = ''
        if (s[i] === '[') {
          const j = s.indexOf(']', i)
          if (j >= 0) i = j + 1
        }
        if (s[i] === '{') { const r = braced(s, i); inner = r[0]; i = r[1] }
        out += `<span class="tex-sqrt">√<span class="tex-root">${convert(inner)}</span></span>`
        continue
      }
      if (cmd === 'begin') {
        let env = ''
        if (s[i] === '{') { const r = braced(s, i); env = r[0].trim(); i = r[1] }
        const endMark = `\\end{${env}}`
        const endIdx = s.indexOf(endMark, i)
        const body = endIdx >= 0 ? s.slice(i, endIdx) : s.slice(i)
        i = endIdx >= 0 ? endIdx + endMark.length : s.length
        const rows = body.split('\\\\').map((row) =>
          '<span class="tex-mrow">' + row.split('&').map((cell) => `<span class="tex-mcell">${convert(cell.trim())}</span>`).join('') + '</span>',
        ).join('')
        out += `<span class="tex-matrix tex-m-${env}">${rows}</span>`
        continue
      }
      if (cmd === 'end') {
        if (s[i] === '{') { const r = braced(s, i); i = r[1] }
        continue
      }
      if (['hat', 'vec', 'bar', 'dot', 'ddot', 'tilde', 'check', 'breve', 'acute', 'grave', 'mathring'].includes(cmd)) {
        let inner = ''
        if (s[i] === '{') { const r = braced(s, i); inner = r[0]; i = r[1] }
        else if (i < s.length) { inner = s[i]; i++ }
        const comb: Record<string, string> = { hat: '\u0302', vec: '\u20D7', bar: '\u0304', dot: '\u0307', ddot: '\u0308', tilde: '\u0303', check: '\u030C', breve: '\u0306', acute: '\u0301', grave: '\u0300', mathring: '\u030A' }
        const html = convert(inner)
        const idx = html.search(/[\p{L}\p{N}]/u)
        out += idx >= 0 ? html.slice(0, idx + 1) + (comb[cmd] || '') + html.slice(idx + 1) : html + (comb[cmd] || '')
        continue
      }
      if (cmd === 'overline') {
        let inner = ''
        if (s[i] === '{') { const r = braced(s, i); inner = r[0]; i = r[1] }
        out += `<span class="tex-over">${convert(inner)}</span>`
        continue
      }
      if (cmd === 'binom') {
        let a = ''
        let b = ''
        if (s[i] === '{') { const r = braced(s, i); a = r[0]; i = r[1] }
        if (s[i] === '{') { const r = braced(s, i); b = r[0]; i = r[1] }
        out += `(<span class="tex-frac tex-binom"><span>${convert(a)}</span><span>${convert(b)}</span></span>)`
        continue
      }
      if (cmd === 'text' || cmd === 'mathrm' || cmd === 'mathbf' || cmd === 'mathit') {
        if (s[i] === '{') { const r = braced(s, i); out += convert(r[0]); i = r[1] }
        continue
      }
      const sym = SYMBOLS[cmd]
      out += sym !== undefined ? esc(sym) : esc(cmd)
      continue
    }
    if (ch === '{') {
      const r = braced(s, i)
      out += convert(r[0])
      i = r[1]
      continue
    }
    if (ch === '}' || ch === '$') { i++; continue }
    if (ch === '_' || ch === '^') {
      const tag = ch === '_' ? 'sub' : 'sup'
      i++
      if (s[i] === '{') {
        const r = braced(s, i)
        out += `<${tag}>${convert(r[0])}</${tag}>`
        i = r[1]
      } else if (s[i] === '\\') {
        const m2 = /^\\([A-Za-z]+)/.exec(s.slice(i))
        if (m2) {
          out += `<${tag}>${convert(m2[0])}</${tag}>`
          i += m2[0].length
        } else {
          out += `<${tag}>${esc(s[i])}</${tag}>`
          i++
        }
      } else if (i < s.length) {
        out += `<${tag}>${esc(s[i])}</${tag}>`
        i++
      }
      continue
    }
    out += esc(ch)
    i++
  }
  return out
}

export function texToHtml(tex: string): string {
  return convert(tex || '')
}
