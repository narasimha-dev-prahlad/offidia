import { For, Show, createMemo } from 'solid-js'

interface MNode { id: string; label: string; shape: 'rect' | 'diamond' | 'circle' }
interface MEdge { from: string; to: string; label: string; arrow: boolean }

function parse(text: string): { dir: string; nodes: MNode[]; edges: MEdge[] } | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('%%'))
  if (!lines.length) return null
  const header = /^((?:flowchart|graph)\s+(LR|RL|TD|TB|BT))/i.exec(lines[0])
  if (!header) return null
  const dir = header[2].toUpperCase()
  const nodes = new Map<string, MNode>()
  const edges: MEdge[] = []
  const nodeRe = /([A-Za-z0-9_]+)\s*(?:\[\[?([^\]]*)\]?|\{\{?([^}]*)\}?|\(\(([^)]*)\)\))?/g
  const ensure = (id: string, label?: string, shape?: MNode['shape']) => {
    const ex = nodes.get(id)
    if (ex) {
      if (label) ex.label = label
      if (shape) ex.shape = shape
      return ex
    }
    const n: MNode = { id, label: label || id, shape: shape || 'rect' }
    nodes.set(id, n)
    return n
  }
  const edgeRe = /(.+?)\s*(-->|==>|---|\-\.\->)\s*(?:\|([^|]*)\|)?\s*(.+)/
  for (const line of lines.slice(1)) {
    if (/^(subgraph\b|end\s*$|classDef\b|class\s|style\s|linkStyle\b|click\b|direction\b)/i.test(line)) continue
    const em = edgeRe.exec(line)
    if (em) {
      const parseSide = (side: string) => {
        const m = /([A-Za-z0-9_]+)/.exec(side.trim())
        if (!m) return null
        const id = m[1]
        const bracket = /\[([^\]]*)\]/.exec(side)
        const brace = /\{([^}]*)\}/.exec(side)
        const circle = /\(\(([^)]*)\)\)/.exec(side)
        if (circle) ensure(id, circle[1].trim(), 'circle')
        else if (brace) ensure(id, brace[1].trim(), 'diamond')
        else if (bracket) ensure(id, bracket[1].trim(), 'rect')
        else ensure(id)
        return id
      }
      const a = parseSide(em[1])
      const b = parseSide(em[4])
      if (a && b) edges.push({ from: a, to: b, label: (em[3] || '').trim(), arrow: em[2] !== '---' })
      continue
    }
    nodeRe.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = nodeRe.exec(line))) {
      if (m[1]) ensure(m[1], (m[2] || m[3] || m[4] || '').trim() || undefined, m[4] ? 'circle' : m[3] ? 'diamond' : 'rect')
    }
  }
  if (!nodes.size || !edges.length) return null
  return { dir, nodes: Array.from(nodes.values()), edges }
}

interface SeqMsg { from: string; to: string; label: string; dashed: boolean }
interface Seq { participants: string[]; messages: SeqMsg[] }

function parseSeq(text: string): Seq | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('%%'))
  if (!lines.length || !/^sequenceDiagram/i.test(lines[0])) return null
  const participants: string[] = []
  const seen = new Set<string>()
  const add = (name: string) => {
    const n = name.trim()
    if (n && !seen.has(n)) { seen.add(n); participants.push(n) }
  }
  const messages: SeqMsg[] = []
  for (const line of lines.slice(1)) {
    const pm = /^participant\s+(.+)$/i.exec(line)
    if (pm) { add(pm[1].split(/\s+as\s+/i)[0]); continue }
  }
  for (const line of lines.slice(1)) {
    if (/^(participant|autonumber|activate|deactivate|loop|end|note|rect)\b/i.test(line)) continue
    const m = /^(.+?)(-->>|->>|-->|->)\s*(.*)$/.exec(line)
    if (!m) continue
    const from = m[1].trim()
    let rest = m[3]
    const label = rest.startsWith(':') ? rest.slice(1).trim() : rest.split(':')[0].trim() === rest.trim() ? '' : rest.slice(rest.indexOf(':') + 1).trim()
    const to = rest.includes(':') ? rest.slice(0, rest.indexOf(':')).trim() : rest.trim()
    if (!from || !to) continue
    add(from); add(to)
    messages.push({ from, to, label: label || '', dashed: m[2].startsWith('--') })
  }
  if (!participants.length || !messages.length) return null
  return { participants, messages }
}

function SeqSvg(props: { seq: Seq }) {
  const pos = (name: string) => 110 + props.seq.participants.indexOf(name) * 190
  const W = 220 + props.seq.participants.length * 190
  const H = 110 + props.seq.messages.length * 46
  const arrowId = 'mm-seq-arrow'
  return (
    <svg class="solid-mermaid" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sequence diagram">
      <defs>
        <marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--muted)" />
        </marker>
      </defs>
      <For each={props.seq.participants}>
        {(name, i) => (
          <g>
            <rect x={pos(name) - 75} y={14} width="150" height="36" rx="8" fill="var(--code-bg)" stroke="var(--muted)" />
            <text x={pos(name)} y={37} text-anchor="middle" font-size="13" fill="var(--fg)">{name}</text>
            <line x1={pos(name)} y1={50} x2={pos(name)} y2={H - 10} stroke="var(--muted)" stroke-dasharray="4 4" />
          </g>
        )}
      </For>
      <For each={props.seq.messages}>
        {(m, j) => {
          const y = 92 + j() * 46
          const x1 = pos(m.from)
          const x2 = pos(m.to)
          const dir = x2 >= x1 ? 1 : -1
          return (
            <g>
              <text x={(x1 + x2) / 2} y={y - 6} text-anchor="middle" font-size="12" fill="var(--muted)">{m.label}</text>
              <line x1={x1} y1={y} x2={x2 - dir * 4} y2={y} stroke="var(--muted)" stroke-width="1.5" stroke-dasharray={m.dashed ? '5 4' : undefined} marker-end={`url(#${arrowId})`} />
            </g>
          )
        }}
      </For>
    </svg>
  )
}

interface PieSlice { label: string; value: number }

function parsePie(text: string): PieSlice[] | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!lines.length || !/^pie\b/i.test(lines[0])) return null
  const slices: PieSlice[] = []
  for (const line of lines.slice(1)) {
    const m = /^"([^"]+)"\s*:\s*([\d.]+)/.exec(line)
    if (m && Number(m[2]) > 0) slices.push({ label: m[1], value: Number(m[2]) })
  }
  return slices.length ? slices : null
}

const PIE_COLORS = ['#2383e2', '#448361', '#cb6c1d', '#d3382c', '#6940a5', '#ad1a72', '#787774', '#9b6b4a']

function PieSvg(props: { slices: PieSlice[] }) {
  const total = props.slices.reduce((a, s) => a + s.value, 0) || 1
  let acc = -Math.PI / 2
  const cx = 120
  const cy = 120
  const r = 95
  const parts = props.slices.map((s, i) => {
    const a0 = acc
    acc += (s.value / total) * Math.PI * 2
    const a1 = acc
    const x0 = cx + r * Math.cos(a0)
    const y0 = cy + r * Math.sin(a0)
    const x1 = cx + r * Math.cos(a1)
    const y1 = cy + r * Math.sin(a1)
    const large = a1 - a0 > Math.PI ? 1 : 0
    return { ...s, d: `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`, color: PIE_COLORS[i % PIE_COLORS.length] }
  })
  return (
    <svg class="solid-mermaid" viewBox="0 0 460 240" role="img" aria-label="Pie chart">
      <For each={parts}>{(p) => <path d={p.d} fill={p.color} stroke="var(--bg)" stroke-width="2" />}</For>
      <For each={parts}>
        {(p, i) => (
          <g>
            <rect x={250} y={30 + i() * 24} width="12" height="12" fill={p.color} />
            <text x={268} y={40 + i() * 24} font-size="13" fill="var(--fg)">{p.label}: {Math.round((p.value / total) * 100)}%</text>
          </g>
        )}
      </For>
    </svg>
  )
}

export default function MermaidView(props: { text: string }) {
  const seq = parseSeq(props.text)
  if (seq) return <SeqSvg seq={seq} />
  const pie = parsePie(props.text)
  if (pie) return <PieSvg slices={pie} />
  const parsed = createMemo(() => parse(props.text))
  const layout = createMemo(() => {
    const p = parsed()
    if (!p) return null
    const depth = new Map<string, number>()
    const indeg = new Map<string, number>(p.nodes.map((n) => [n.id, 0]))
    const adj = new Map<string, string[]>()
    for (const e of p.edges) {
      indeg.set(e.to, (indeg.get(e.to) || 0) + 1)
      if (!adj.has(e.from)) adj.set(e.from, [])
      adj.get(e.from)!.push(e.to)
    }
    const queue = p.nodes.filter((n) => !indeg.get(n.id)).map((n) => n.id)
    for (const n of p.nodes) depth.set(n.id, 0)
    while (queue.length) {
      const id = queue.shift()!
      for (const nx of adj.get(id) ?? []) {
        depth.set(nx, Math.max(depth.get(nx) || 0, (depth.get(id) || 0) + 1))
        indeg.set(nx, (indeg.get(nx) || 0) - 1)
        if (indeg.get(nx) === 0) queue.push(nx)
      }
    }
    // cycles / leftovers: give remaining nodes depth by BFS order fallback
    const byDepth = new Map<number, MNode[]>()
    for (const n of p.nodes) {
      const d = depth.get(n.id) || 0
      if (!byDepth.has(d)) byDepth.set(d, [])
      byDepth.get(d)!.push(n)
    }
    const horizontal = p.dir === 'LR' || p.dir === 'RL'
    const pos = new Map<string, { x: number; y: number }>()
    const layers = Array.from(byDepth.entries()).sort((a, b) => a[0] - b[0])
    const maxRows = Math.max(...layers.map(([, ns]) => ns.length), 1)
    for (const [d, ns] of layers) {
      ns.forEach((n, i) => {
        if (horizontal) pos.set(n.id, { x: 90 + d * 200, y: 50 + i * 80 })
        else pos.set(n.id, { x: 110 + i * 200, y: 50 + d * 90 })
      })
    }
    const W = horizontal ? 180 + layers.length * 200 : 220 + maxRows * 200
    const H = horizontal ? 100 + maxRows * 80 : 100 + layers.length * 90
    return { ...p, pos, W, H }
  })
  return (
    <Show when={layout()} fallback={<pre><code>{props.text}</code></pre>}>
      {(L) => (
        <svg class="solid-mermaid" viewBox={`0 0 ${L().W} ${L().H}`} role="img" aria-label="Diagram">
          <defs>
            <marker id="mm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="var(--muted)" />
            </marker>
          </defs>
          <For each={L().edges}>
            {(e) => {
              const a = L().pos.get(e.from)!
              const b = L().pos.get(e.to)!
              const horiz = L().dir === 'LR' || L().dir === 'RL'
              const x1 = horiz ? a.x + 70 : a.x
              const y1 = horiz ? a.y : a.y + 22
              const x2 = horiz ? b.x - 70 : b.x
              const y2 = horiz ? b.y : b.y - 22
              return (
                <g>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--muted)" stroke-width="1.5" stroke-dasharray={e.arrow ? undefined : '5 4'} marker-end={e.arrow ? 'url(#mm-arrow)' : undefined} />
                  <Show when={e.label}>
                    <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 4} text-anchor="middle" font-size="12" fill="var(--muted)">{e.label}</text>
                  </Show>
                </g>
              )
            }}
          </For>
          <For each={L().nodes}>
            {(n) => {
              const { x, y } = L().pos.get(n.id)!
              return (
                <g>
                  <Show when={n.shape === 'diamond'} fallback={
                    <Show when={n.shape === 'circle'} fallback={<rect x={x - 70} y={y - 22} width="140" height="44" rx="8" fill="var(--code-bg)" stroke="var(--muted)" />}>
                      <circle cx={x} cy={y} r="26" fill="var(--code-bg)" stroke="var(--muted)" />
                    </Show>
                  }>
                    <polygon points={`${x},${y - 26} ${x + 80},${y} ${x},${y + 26} ${x - 80},${y}`} fill="var(--code-bg)" stroke="var(--muted)" />
                  </Show>
                  <text x={x} y={y + 4} text-anchor="middle" font-size="13" fill="var(--fg)">{n.label}</text>
                </g>
              )
            }}
          </For>
        </svg>
      )}
    </Show>
  )
}
