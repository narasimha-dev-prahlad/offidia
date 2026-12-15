// Shared by blocks-*.test.js: helpers that open a copy of the empty document in edit mode and load a one-page document from a block list.
'use strict'
const H = require('./harness')
async function open({ dark = false } = {}) {
  const { browser, ctx, page, errs: errors } = await H.open({ kind: 'empty', name: 'test.html', colorScheme: dark ? 'dark' : 'light', timeout: 30000, ignore: null })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
  await page.addInitScript(() => { delete window.showSaveFilePicker })
  await page.waitForSelector('.page-title')
  await page.evaluate(() => window.offidia.setMode('edit'))
  await page.waitForSelector('body.editing')
  const doc = () => page.evaluate(() => window.offidia.doc())
  const blocks = async () => { const d = await doc(); const id = await page.evaluate(() => location.hash.slice(3)); return d.pages.find((p) => p.id === decodeURIComponent(id)).blocks }
  const load = async (blocksList, extraPages = []) => {
    const ok = await page.evaluate(([bl, extra]) => window.offidia.loadDoc({ format: 'offidia/notes', version: 1, title: 'T', home: 'p1', pages: [{ id: 'p1', title: 'Test', icon: '', parent: null, blocks: bl }, ...extra] }), [blocksList, extraPages])
    if (!ok) throw new Error('loadDoc failed')
    await page.evaluate(() => { location.hash = '#p/p1' })
    await page.waitForTimeout(80)
    // With motion on (OFFIDIA_MOTION=full), a redrawn block may still be animating in. Wait for it to finish before measuring positions.
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))))
  }
  return { browser, page, errors, doc, blocks, load }
}
module.exports = { H, open, check: H.check, fails: H.fails }
