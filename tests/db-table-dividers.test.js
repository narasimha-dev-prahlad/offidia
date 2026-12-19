// DB table dividers: every row ::after spacer spans full width, gutter + calc footer bottom borders present.
'use strict'
const { ok, boot, full } = require('./lib/db-full-env')
;(async () => {
  const t = await boot({ w: 1500, h: 900 })
  await t.load(full(), '#p/D')
  await t.page.waitForSelector('.db-table .db-thead')
  const s = await t.page.evaluate(() => {
    const head = document.querySelector('.db-table .db-thead')
    const gut = head && head.querySelector('.db-gut')
    const rowGut = document.querySelector('.db-tr[data-row] .db-gut')
    const tf = document.querySelector('.db-calc .db-tf')
    const th = head && head.querySelector('.db-th')
    const after = head ? getComputedStyle(head, '::after') : null
    const rowEl = document.querySelector('.db-tr[data-row]')
    const rowAfter = rowEl ? getComputedStyle(rowEl, '::after') : null
    return {
      afterContent: after ? after.content : null,
      afterBorder: after ? after.borderBottomWidth : null,
      rowAfterBorder: rowAfter ? rowAfter.borderBottomWidth : null,
      gutBorder: gut ? getComputedStyle(gut).borderBottomWidth : null,
      rowGutBorder: rowGut ? getComputedStyle(rowGut).borderBottomWidth : null,
      thBorder: th ? getComputedStyle(th).borderBottomWidth : null,
      tfBorder: tf ? getComputedStyle(tf).borderBottomWidth : null,
    }
  })
  ok(s.afterContent === '""' && s.afterBorder === '1px', 'thead row spacer full-width border', s)
  ok(s.rowAfterBorder === '1px', 'data row spacer full-width border', s)
  ok(s.gutBorder === '1px', 'header gutter bottom border', s)
  ok(s.rowGutBorder === '1px', 'row gutter bottom border', s)
  ok(s.thBorder === '1px', 'header cell bottom border kept', s)
  ok(s.tfBorder === '1px', 'calc footer bottom border', s)
  const frame = await t.page.evaluate(() => {
    const row = document.querySelector('.db-tr[data-row]'), head = document.querySelector('.db-table .db-thead')
    const cs = (el, p) => el ? getComputedStyle(el)[p] : null
    const tds = row ? [...row.querySelectorAll('.db-td')] : []
    return { rowLeft: cs(row, 'borderLeftWidth'), rowRight: cs(row, 'borderRightWidth'), headTop: cs(head, 'borderTopWidth'), tfRight: cs(document.querySelector('.db-calc .db-tf[data-prop]'), 'borderRightWidth'), lastRight: tds.length ? cs(tds[tds.length - 1], 'borderRightWidth') : null }
  })
  ok(frame.rowLeft === '1px' && frame.headTop === '1px', 'outer frame: row left, head top (right frame = last cell + filler shadow)', frame)
  ok(frame.tfRight === '1px', 'calc cell right divider', frame)
  ok(frame.lastRight === '1px', 'last data cell right divider (row case)', frame)
  const bare = full(); const bv = bare.pages.find((p) => p.id === 'D').db.views.find((v) => v.id === 'v1'); delete bv.calc; delete bv.rowChecks
  await t.load(bare, '#p/D')
  await t.page.waitForSelector('.db-table .db-thead')
  ok((await t.page.locator('.db-table .db-calc').count()) === 0, 'no calc set: no Calculate footer row')
  ok((await t.page.locator('.db-table .db-ck').count()) === 0, 'rowChecks absent: no checkbox column')
  await t.done()
})().catch((e) => { console.error(e); process.exit(2) })
