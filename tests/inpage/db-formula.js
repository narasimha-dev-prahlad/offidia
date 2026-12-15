(() => {
  const E = window.__ev
  const out = []
  const ok = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); out.push((g === w ? 'ok   ' : 'FAIL ') + name + (g === w ? '' : ` got ${g} want ${w}`)) }
  // Test document
  const today = new Date(), ymd = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
  const doc = { format: 'offidia/notes', version: 1, title: 't', home: 'h', pages: [
    { id: 'h', title: 'home', blocks: [{ id: 'b1', type: 'database', db: 'T' }, { id: 'b2', type: 'database', db: 'P' }] },
    { id: 'P', title: 'Project', parent: 'h', blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }], views: [{ id: 'v1', type: 'table' }] } },
    { id: 'p1', title: 'Alpha', parent: 'P', blocks: [], props: {} },
    { id: 'p2', title: 'Beta', parent: 'P', blocks: [], props: {} },
    { id: 'T', title: 'Task', parent: 'h', blocks: [], db: { props: [
      { id: 'title', name: 'Name', type: 'title' },
      { id: 'st', name: 'Status', type: 'status', options: [{ id: 'o1', name: 'Not started', color: 'default' }, { id: 'o2', name: 'In progress', color: 'blue' }, { id: 'o3', name: 'In review', color: 'yellow' }, { id: 'o4', name: 'Done', color: 'green' }] },
      { id: 'n', name: 'Price', type: 'number' }, { id: 'q', name: 'Quantity', type: 'number' },
      { id: 'd', name: 'Period', type: 'date' }, { id: 'ck', name: 'End', type: 'checkbox' },
      { id: 'tg', name: 'Tag', type: 'multi_select', options: [{ id: 't1', name: 'A', color: 'red' }, { id: 't2', name: 'B', color: 'blue' }] },
      { id: 'f1', name: 'Total', type: 'formula', expr: 'prop("Price") * prop("Quantity")' },
      { id: 'f2', name: 'Text', type: 'formula', expr: 'if(prop("End"), "Done!", concat(prop("Name"), " / ", format(prop("Total"))))' },
      { id: 'f3', name: 'Due date', type: 'formula', expr: 'dateAdd(dateEnd(prop("Period")), 7, "days")' },
      { id: 'f4', name: 'Big', type: 'formula', expr: 'prop("Total") >= 100 and not empty(prop("Name"))' },
      { id: 'f5', name: 'Cycle', type: 'formula', expr: 'prop("Cycle") + 1' },
    ], views: [{ id: 'v1', type: 'table' }, { id: 'v2', type: 'board', group: 'st' }, { id: 'v3', type: 'calendar', date: 'd' }] } },
    { id: 'r1', title: 'One', parent: 'T', blocks: [], props: { st: 'o1', n: 10, q: 5, d: '2026-12-01/2026-12-05', tg: ['t1', 't2'] } },
    { id: 'r2', title: 'Two', parent: 'T', blocks: [], props: { st: 'o4', n: 100, q: 2, d: '2026-12-10', ck: true } },
    { id: 'r3', title: 'Three', parent: 'T', blocks: [], props: { st: 'o3', n: 1.5, q: 2, d: '2026-12-03T09:00/2026-12-03T10:30' } },
  ] }
  ok('loadDoc', window.offidia.loadDoc(doc), true)
  E('setMode("edit")')
  const fx = (expr, row = 'r1') => E(`(() => { const dbp = dbPageOf('T'); const f = fxCompile(${JSON.stringify(expr)}); if (f.err) return 'ERR ' + f.err; try { return fxOut(fxEval(f.ast, { row: pageById('${row}'), dbp })) } catch (e) { return 'ERR ' + e.message } })()`)
  ok('arith', fx('1 + 2 * 3 - 4 / 2'), 5)
  ok('pow/unary', fx('-2 ^ 2 + 2 ^ -1'), -3.5)
  ok('float', fx('0.1 + 0.2'), 0.3)
  ok('paren mod', fx('(7 + 3) % 4'), 2)
  ok('prop mult', fx('prop("Price") * prop("Quantity")'), 50)
  ok('bare name', fx('Price + 1'), 11)
  ok('concat', fx('"a" + 1 + true'), 'a1true')
  ok('if', fx('if(prop("Price") > 5, "big", "small")'), 'big')
  ok('ternary', fx('prop("Price") > 50 ? "big" : "small"'), 'small')
  ok('ifs', fx('ifs(false, 1, 2 > 1, 2, 3)'), 2)
  ok('and or not', fx('and(true, 1 == 1) && !(false or false) and not false'), true)
  ok('cmp str', fx('"abc" < "abd"'), true)
  ok('length', fx('length("Koreanabc")'), 9)
  ok('contains', fx('contains(prop("Tag"), "B")'), true)
  ok('multi str', fx('prop("Tag")'), 'A, B')
  ok('replace', fx('replaceAll("a-b-c", "-", "+")'), 'a+b+c')
  ok('replace1', fx('replace("a-b-c", "-", "+")'), 'a+b-c')
  ok('lower upper', fx('lower("AbC") + upper("x")'), 'abcX')
  ok('round', fx('round(3.14159, 2) + floor(2.9) + ceil(2.1) + abs(-1)'), 9.14)
  ok('min max sum', fx('min(3, 1, 2) + max(3, 1, 2) * 10 + sum(1, 2, 3) * 100'), 631)
  ok('toNumber', fx('toNumber("1,234") + 1'), 1235)
  ok('empty', fx('empty(prop("End")) and empty("") and not empty("x")'), true)
  ok('status name', fx('prop("Status")'), 'Not started')
  ok('date prop', fx('prop("Period")'), '2026-12-01/2026-12-05')
  ok('dateEnd', fx('dateEnd(prop("Period"))'), '2026-12-05')
  ok('dateAdd', fx('dateAdd(dateStart(prop("Period")), 1, "months")'), '2027-01-01')
  ok('dateAdd clamp', fx('dateAdd(parseDate("2026-01-31"), 1, "months")'), '2026-02-28')
  ok('dateBetween', fx('dateBetween(dateEnd(prop("Period")), dateStart(prop("Period")), "days")'), 4)
  ok('dateBetween months', fx('dateBetween(parseDate("2026-03-15"), parseDate("2026-01-20"), "months")'), 1)
  ok('formatDate', fx('formatDate(prop("Period"), "YYYY/MM/DD dddd")'), '2026/12/01 Tuesday')
  ok('time date', fx('formatDate(dateEnd(prop("Period")), "HH:mm")', 'r3'), '10:30')
  ok('hours between', fx('dateBetween(dateEnd(prop("Period")), prop("Period"), "minutes")', 'r3'), 90)
  ok('today', fx('formatDate(today())'), ymd(today))
  ok('now >', fx('now() > today() or hour(now()) == 0'), true)
  ok('year', fx('year(prop("Period")) + month(prop("Period")) + date(prop("Period"))'), 2039)
  ok('method', fx('"abc".length() + "ab".upper().length()'), 5)
  ok('err paren', String(fx('(1 + 2')).startsWith('ERR'), true)
  ok('err unknown fn', String(fx('nope(1)')).startsWith('ERR'), true)
  ok('err unknown prop', String(fx('prop("None")')).startsWith('ERR'), true)
  ok('no proto', String(fx('constructor')).startsWith('ERR'), true)
  ok('no proto call', String(fx('toString()')).startsWith('ERR'), true)
  ok('no proto call2', String(fx('__proto__(1)')).startsWith('ERR'), true)
  ok('div0', fx('1/0'), null)
  // Value tiers
  const V = (rid, pid, fn = 'valText') => E(`${fn}(pageById('${rid}'), propById(dbPageOf('T'), '${pid}'))`)
  ok('f1', V('r1', 'f1'), '50')
  ok('f1 kind', E(`effType(propById(dbPageOf('T'), 'f1'))`), 'number')
  ok('f2', V('r1', 'f2'), 'One / 50')
  ok('f2 r2', V('r2', 'f2'), 'Done!')
  ok('f3 kind', E(`effType(propById(dbPageOf('T'), 'f3'))`), 'date')
  ok('f3', V('r1', 'f3'), 'Dec 12, 2026')
  ok('f4 kind', E(`effType(propById(dbPageOf('T'), 'f4'))`), 'checkbox')
  ok('f4 r2', V('r2', 'f4', 'propVal'), true)
  ok('cycle', V('r1', 'f5', 'propVal'), null)
  ok('date range text', V('r1', 'd'), 'Dec 1, 2026 → Dec 5, 2026')
  ok('date range same day', V('r3', 'd'), 'Dec 3, 2026 09:00 → 10:30')
  ok('valDate', V('r1', 'd', 'valDate'), { start: '2026-12-01', end: '2026-12-05' })
  ok('valNum', V('r1', 'f1', 'valNum'), 50)
  ok('valItems', V('r1', 'tg', 'valItems'), ['A', 'B'])
  // Status groups (a 1.3.0 document → inferred into place)
  ok('groups', E(`propById(dbPageOf('T'), 'st').options.map((o) => o.group)`), ['todo', 'doing', 'doing', 'done'])
  // Filters · sorts
  const rowsOf = (filters, sorts = []) => E(`viewRows(dbPageOf('T'), { filters: ${JSON.stringify(filters)}, sorts: ${JSON.stringify(sorts)}, hidden: [] }).map((r) => r.id)`)
  ok('filter group', rowsOf([{ prop: 'st', op: 'is', value: 'g:doing' }]), ['r3'])
  ok('filter group not', rowsOf([{ prop: 'st', op: 'is_not', value: 'g:done' }]), ['r1', 'r3'])
  ok('filter formula num', rowsOf([{ prop: 'f1', op: 'gt', value: 40 }]), ['r1', 'r2'])
  ok('filter formula check', rowsOf([{ prop: 'f4', op: 'checked', value: '' }]), ['r2'])
  ok('filter date in range', rowsOf([{ prop: 'd', op: 'is', value: '2026-12-03' }]), ['r1', 'r3'])
  ok('filter date after', rowsOf([{ prop: 'd', op: 'after', value: '2026-12-04' }]), ['r1', 'r2'])
  ok('filter formula date', rowsOf([{ prop: 'f3', op: 'before', value: '2026-12-11' }]), ['r3'])
  ok('sort formula', rowsOf([], [{ prop: 'f1', desc: true }]), ['r2', 'r1', 'r3'])
  ok('sort status', rowsOf([], [{ prop: 'st', desc: true }]), ['r2', 'r3', 'r1'])
  ok('formulaCheck err', !!E(`formulaCheck(dbPageOf('T'), 'prop("None") + 1').error`), true)
  ok('formulaCheck ok', E(`formulaCheck(dbPageOf('T'), 'prop("Price") + 1').sample`), 'First row: 11')
  return out.join('\n')
})()
