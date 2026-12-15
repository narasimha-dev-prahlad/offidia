// Agent-native build: CSV formula guard + assistant bridge (view_screen, ui_action, list_reminders)
const { ok, mkDoc, boot } = require('./lib/db-env')
;(async () => {
  const T = await boot(), { ev } = T
  await T.load(mkDoc())
  // CSV guard: formula text prefixed, negative number untouched
  await ev(() => commit(() => { pageById('r1').title = '=SUM(1+1)'; pageById('r1').props.num = -5 }))
  const csv = await ev(() => csvOf('pD', 'v1'))
  ok(csv.includes("'=SUM(1+1)"), 'csv formula cell prefixed', csv.slice(0, 200))
  ok(/(^|,)-5(,|$)/m.test(csv), 'csv negative number unprefixed', csv.slice(0, 200))
  await ev(() => commit(() => { pageById('r1').title = 'A'; pageById('r1').props.num = 1 }))
  // Snapshot shape
  const snap = await ev(() => assistantSnapshot())
  ok(snap.page_id === 'pD' && !!snap.tab_id && Array.isArray(snap.controls), 'snapshot page+tab+controls', snap)
  // ui_action: theme switch works, destructive click refused
  ok(await ev(() => { assistantUiAction({ action: 'set_theme', theme: 'dark' }); return isDark() }) === true, 'ui_action set_theme dark')
  await ev(() => assistantUiAction({ action: 'set_theme', theme: 'system' }))
  ok(await ev(() => { try { assistantUiAction({ action: 'click_label', label: 'Delete' }); return false } catch { return true } }) === true, 'destructive click refused')
  // Reminders: page remind flows into snapshot count and tool result
  const due = await ev(() => {
    const d = new Date(Date.now() - 864e5).toISOString().slice(0, 10)
    commit(() => { pageById('r2').remind = { date: d, rm: '0' } })
    return assistantSnapshot().reminders_due
  })
  ok(due >= 1, 'snapshot counts page remind', due)
  const rems = await ev(() => AI_TOOL.list_reminders.run({}))
  ok(rems.total >= 1 && rems.reminders[0].page_id === 'r2', 'list_reminders tool', rems)
  ok(await ev(() => { try { assistantUiAction({ action: 'click_label', label: 'Allow' }); return false } catch { return true } }) === true, 'approval label refused')
  ok(await ev(async () => { const r = await AI_TOOL.ui_action.run({ action: 'set_theme', theme: 'dark' }); return r.snapshot.theme === 'dark' }) === true, 'ui_action tool settles then snapshots')
  await ev(() => assistantUiAction({ action: 'set_theme', theme: 'system' }))
  await T.done()
})()
