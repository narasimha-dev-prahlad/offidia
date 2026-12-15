// Shared by editor core tests: helpers that open a copy of the empty document + app-scope hook (window.__ev) in edit mode and load a one-page document from a block list.
'use strict'
const H = require('./harness')
async function open({ kind = 'empty+hook', edit = true } = {}) {
  const { browser, ctx, page, errs: errors } = await H.open({ kind, name: 'core.html', edit })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
  // Load the document. blocks: blocks of the first page (p1), extra: additional pages, more: fields added to the document (assets etc.)
  const load = async (blocks, extra = [], more = {}) => {
    const r = await page.evaluate(([bl, ex, more]) => window.offidia.loadDoc({ format: 'offidia/notes', version: 1, title: 'T', home: 'p1', pages: [{ id: 'p1', title: 'Test', icon: '', parent: null, blocks: bl }, ...ex], ...more }), [blocks, extra, more])
    if (!r) throw new Error('loadDoc failed')
    await page.evaluate(() => { location.hash = '#p/p1' }); await page.waitForTimeout(80)
  }
  const blocks = (pid = 'p1') => page.evaluate((pid) => window.offidia.doc().pages.find((p) => p.id === pid).blocks, pid)
  const ev = (s) => page.evaluate((s) => window.__ev(s), s) // evaluate an expression in app scope
  // Send a paste event where focus currently is. data: { 'text/plain': …, 'text/html': … }
  const paste = (data) => page.evaluate((data) => {
    const dt = new DataTransfer(); for (const k in data) dt.setData(k, data[k])
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, data)
  const done = async () => { H.ok(!errors.length, 'no console errors', errors.slice(0, 10)); await H.closeAll(); process.exit(H.fails() ? 1 : 0) }
  return { browser, page, errors, ok: H.ok, load, blocks, ev, paste, done }
}
module.exports = { H, open }
