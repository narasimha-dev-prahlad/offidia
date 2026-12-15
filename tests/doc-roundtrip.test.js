// Round-trip of the start document (the real document in the file): doc() → loadDoc → doc(), serialize() → document block → loadDoc. Content must not change.
const H = require('./lib/harness'), { ok } = H
;(async () => {
  const { browser, page, errs } = await H.open({ hash: '#p/p-demo' })
  await page.waitForSelector('.blk')
  // Shows only the differing places
  const walkSrc = `(a, b) => { const out = []; const walk = (x, y, p) => { if (JSON.stringify(x) === JSON.stringify(y)) return; if (x && y && typeof x === 'object' && typeof y === 'object') { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], p + '.' + k) } else out.push(p + ': ' + JSON.stringify(x) + ' → ' + JSON.stringify(y)) }; walk(a, b, ''); return out }`
  let r = await page.evaluate((walkSrc) => {
    const walk = eval(walkSrc)
    const a = window.offidia.doc()
    const loaded = window.offidia.loadDoc(JSON.stringify(a))
    const b = window.offidia.doc()
    // loadDoc counts as a change: modified · the current page's updated are refreshed and an automatic revision piles up in version history. Everything else must match.
    const meta = /^(\.modified|\.pages\.\d+\.updated|\.history(\.[^:]*)?):/
    const content = walk(a, b).filter((l) => !meta.test(l))
    const loaded2 = window.offidia.loadDoc(JSON.stringify(b))
    const again = walk(b, window.offidia.doc()).filter((l) => !meta.test(l))
    return { loaded, loaded2, content: content.slice(0, 12), again: again.slice(0, 12) }
  }, walkSrc)
  ok(r.loaded, 'loadDoc(doc()) accepted')
  ok(r.content.length === 0, 'doc() → loadDoc → doc(): content identical (timestamps · history aside)', r.content)
  ok(r.loaded2 && r.again.length === 0, 'second loadDoc: content still identical (normalize is idempotent)', r.again)

  r = await page.evaluate((walkSrc) => {
    const walk = eval(walkSrc)
    const strip = (d) => JSON.parse(JSON.stringify(d.pages, (k, v) => (k === 'updated' ? undefined : v)))
    const a = strip(window.offidia.doc())
    const html = window.offidia.serialize()
    const m = html.indexOf(' id="offidia-doc"'), s = html.indexOf('>', m) + 1, e = html.indexOf('</scr' + 'ipt>', s)
    const loaded = window.offidia.loadDoc(html.slice(s, e))
    const b = strip(window.offidia.doc())
    return { head: html.startsWith('<!DOCTYPE html>'), loaded, diff: walk(a, b).slice(0, 12), pages: a.length }
  }, walkSrc)
  ok(r.head && r.loaded, 'serialize() gives an html file whose doc block loads', r)
  ok(r.pages > 0 && r.diff.length === 0, 'serialize → loadDoc: pages identical (updated aside)', r.diff)

  // Once more in edit mode (edit-mode rendering does not change the document)
  await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
  r = await page.evaluate((walkSrc) => {
    const walk = eval(walkSrc)
    const strip = (d) => JSON.parse(JSON.stringify(d.pages, (k, v) => (k === 'updated' ? undefined : v)))
    const a = strip(window.offidia.doc()); window.offidia.loadDoc(JSON.stringify(window.offidia.doc())); return walk(a, strip(window.offidia.doc())).slice(0, 12)
  }, walkSrc)
  ok(r.length === 0, 'edit mode: doc() → loadDoc → doc() pages identical (updated aside)', r)
  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await browser.close(); process.exit(H.fails() ? 1 : 0)
})()
