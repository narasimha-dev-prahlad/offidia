// Settings panel (FR-9..FR-11): gear in sidebar footer opens modal, theme segment,
// double-click-to-edit toggle (default off), voice key local-only, constant app favicon.
const H = require('./lib/harness'), { ok } = H
const DOC = { format: 'offidia/notes', version: 1, docId: 'test-settings', title: 'T', home: 'p1', pages: [
  { id: 'p1', title: 'One', icon: '', parent: null, blocks: [{ id: 'b1', type: 'p', html: 'hello settings' }] },
  { id: 'p2', title: 'Two', icon: '🚀', parent: null, blocks: [{ id: 'b2', type: 'p', html: 'second page' }] },
] }
;(async () => {
  const { browser, page } = await H.open({ kind: 'empty+hook', name: 'settings.html', timeout: 30000 })
  const ev = (f, a) => page.evaluate(f, a)
  const iev = (s) => page.evaluate((s) => window.__ev(s), s)
  const w = (ms) => page.waitForTimeout(ms)
  try {
    await page.evaluate(() => { delete window.showSaveFilePicker })
    ok(await ev((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
    await ev(() => location.hash = '#p/p1'); await w(300)
    ok(await ev(() => !!document.querySelector('.ws-actions button[aria-label="Settings"]')), 'gear button in sidebar footer ws-actions')
    // Constant favicon: app icon (dark #191919 N) on both pages, regardless of page icon
    const fav1 = await ev(() => document.querySelector('link[rel="icon"]').href)
    ok(fav1.includes('191919'), 'tab icon is app N icon', fav1.slice(0, 60))
    await ev(() => location.hash = '#p/p2'); await w(300)
    const fav2 = await ev(() => document.querySelector('link[rel="icon"]').href)
    ok(fav2 === fav1, 'tab icon constant across pages with different page icons')
    await ev(() => location.hash = '#p/p1'); await w(300)
    // Open settings
    await page.click('.ws-actions button[aria-label="Settings"]')
    await page.waitForSelector('.set-form')
    ok(true, 'gear opens settings modal')
    // Theme: Dark segment
    await page.click('.set-seg button[data-theme="dark"]'); await w(200)
    ok(await iev("getTheme()") === 'dark', 'Dark click sets getTheme dark')
    ok(await ev(() => document.documentElement.dataset.theme === 'dark' && document.documentElement.dataset.themeMode === 'dark'), 'Dark click sets dataset theme')
    ok(await ev(() => document.querySelector('.set-seg button[data-theme="dark"]').getAttribute('aria-pressed') === 'true'), 'Dark button aria-pressed')
    // Voice key: local only, excluded from prefs sync
    await page.fill('.set-form input[data-setting="meta-asr-key"]', 'test-voice-key-123')
    await page.evaluate(() => document.querySelector('.set-form input[data-setting="meta-asr-key"]').dispatchEvent(new Event('change', { bubbles: true })))
    ok(await iev("metaAsrKey()") === 'test-voice-key-123', 'voice key held in memory')
    ok(await ev(() => localStorage.getItem('offidia:meta-asr-key') === null), 'voice key NOT in localStorage')
    ok(await iev("prefsSyncable('offidia:meta-asr-key')") === false, 'voice key excluded from prefs sync')
    // Double-click toggle default off: close and dblclick does nothing
    await page.keyboard.press('Escape'); await w(200)
    ok(!(await page.$('.set-form')), 'settings modal closes')
    const modeNow = () => iev("S.mode")
    await page.dblclick('.blk[data-id="b1"]'); await w(400)
    ok(await modeNow() !== 'edit', 'dblclick with toggle off does not enter edit', await modeNow())
    // Turn toggle on, close, dblclick enters edit
    await page.click('.ws-actions button[aria-label="Settings"]')
    await page.waitForSelector('.set-form')
    ok(await ev(() => { const i = document.querySelector('.set-form input[data-setting="meta-asr-key"]'); return i && i.value === '' && i.type === 'password' && metaAsrKey() === 'test-voice-key-123' }), 'reopen: field empty (key cleared from DOM), memo holds key')
    await page.check('.set-form input[data-setting="edit-dblclick"]'); await w(150)
    ok(await ev(() => JSON.parse(localStorage.getItem('offidia:edit-dblclick')) === true), 'toggle on stores true')
    await page.keyboard.press('Escape'); await w(200)
    await page.dblclick('.blk[data-id="b1"]'); await w(600)
    ok(await modeNow() === 'edit', 'dblclick with toggle on enters edit', await modeNow())
  } finally {
    await browser.close()
  }
})()
