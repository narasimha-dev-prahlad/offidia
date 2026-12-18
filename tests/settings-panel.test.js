// Settings panel (FR-9..FR-11): gear in sidebar footer opens modal, theme segment,
// double-click-to-edit toggle (default off), voice key local-only, constant app favicon.
const H = require('./lib/harness'), { ok, eq } = H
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
    ok(await ev(() => document.querySelector('.set-form input[data-setting="meta-asr-key"]').value === ''), 'voice key field cleared after paste (never held in page)')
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
    ok(await ev(() => { const i = document.querySelector('.set-form input[data-setting="meta-asr-key"]'); return i && i.value === '' && i.type === 'password' }), 'reopen: field empty (key never written back to DOM)')
    // Transcription model select: values/labels, Gemini options disabled without key, persist + syncable
    const modelOpts = await ev(() => [...document.querySelectorAll('.set-form select[data-setting="transcription-model"] option')].map((o) => ({ v: o.value, t: o.textContent, d: o.disabled })))
    eq('transcription model values', modelOpts.map((o) => o.v), ['meta', 'gemini-transcribe-1', 'gemini-3.5-transcribe', 'gemini-transcribe-live-1', 'gemini-3.5-transcribe-live'])
    eq('transcription meta label', modelOpts[0].t, await iev("tt('Meta Muse (default)')"))
    ok(modelOpts.slice(1).every((o) => o.d), 'Gemini options disabled without saved key', modelOpts)
    ok(!modelOpts[0].d, 'meta option always enabled')
    eq('transcription select aria-label', await ev(() => document.querySelector('.set-form select[data-setting="transcription-model"]').getAttribute('aria-label')), await iev("tt('Transcription model')"))
    await iev('MONGO.on = true')
    await ev(() => { const orig = window.fetch.bind(window); window.fetch = (u, o) => { const url = String(u); if (url.includes('/api/settings/gemini-keys/add')) return Promise.resolve(new Response(JSON.stringify({ ok: true, count: 1 }), { headers: { 'content-type': 'application/json' } })); if (url.includes('/api/settings/gemini-keys')) return Promise.resolve(new Response(JSON.stringify({ enabled: true, count: 0 }), { headers: { 'content-type': 'application/json' } })); return orig(u, o) } })
    await ev(() => { const i = document.querySelector('.set-form input[data-setting="gemini-key-0"]'); i.value = 'test-gemini-key-1'; i.dispatchEvent(new Event('change', { bubbles: true })) })
    await w(400)
    ok(await ev(() => [...document.querySelectorAll('.set-form select[data-setting="transcription-model"] option')].every((o) => !o.disabled)), 'key saved enables Gemini options')
    eq('gemini key field cleared after save', await ev(() => document.querySelector('.set-form input[data-setting="gemini-key-0"]').value), '')
    ok(await iev("prefsSyncable('offidia:gemini-key')") === false, 'gemini local key excluded from prefs sync')
    ok(await ev(() => localStorage.getItem('offidia:gemini-key') === null), 'gemini key NOT in localStorage (server only)')
    await page.selectOption('.set-form select[data-setting="transcription-model"]', 'gemini-3.5-transcribe'); await w(150)
    ok(await iev("lsGet('offidia:transcribe-model', 'meta')") === 'gemini-3.5-transcribe', 'transcription model persisted')
    ok(JSON.parse(await ev(() => localStorage.getItem('offidia:transcribe-model'))) === 'gemini-3.5-transcribe', 'transcription model in localStorage')
    ok(await iev("prefsSyncable('offidia:transcribe-model')") === true, 'transcription model syncable (not excluded)')
    // Invalid stored value behaves as meta on reopen
    await page.keyboard.press('Escape'); await w(200)
    await iev("lsSet('offidia:transcribe-model', 'bogus-value')")
    await page.click('.ws-actions button[aria-label="Settings"]')
    await page.waitForSelector('.set-form select[data-setting="transcription-model"]')
    eq('invalid stored model shows meta', await ev(() => document.querySelector('.set-form select[data-setting="transcription-model"]').value), 'meta')
    ok(await iev("geminiTranscribePref()") === 'meta', 'allowlist getter defaults invalid to meta')
    await page.selectOption('.set-form select[data-setting="transcription-model"]', 'meta'); await w(150)
    eq('meta choice clears pref', await ev(() => localStorage.getItem('offidia:transcribe-model')), null)
    // Gemini mode toggle: server default (cleared), browser persists + syncable, bogus falls back to server
    const modeBtns = () => ev(() => [...document.querySelectorAll('.set-form button[data-setting="gemini-mode"]')].map((b) => ({ m: b.dataset.mode, p: b.getAttribute('aria-pressed') })))
    eq('gemini mode defaults to server pressed', await modeBtns(), [{ m: 'server', p: 'true' }, { m: 'browser', p: 'false' }])
    await ev(() => document.querySelector('.set-form button[data-setting="gemini-mode"][data-mode="browser"]').click()); await w(150)
    ok(await iev("lsGet('offidia:gemini-mode', 'server')") === 'browser', 'browser mode persisted')
    ok(await iev("geminiModePref()") === 'browser', 'mode getter reads browser')
    ok(await iev("prefsSyncable('offidia:gemini-mode')") === true, 'gemini mode syncable (not excluded)')
    eq('browser pressed after toggle', await modeBtns(), [{ m: 'server', p: 'false' }, { m: 'browser', p: 'true' }])
    await page.keyboard.press('Escape'); await w(200)
    await iev("lsSet('offidia:gemini-mode', 'bogus-value')")
    await page.click('.ws-actions button[aria-label="Settings"]')
    await page.waitForSelector('.set-form button[data-setting="gemini-mode"]')
    eq('bogus stored mode falls back to server', await modeBtns(), [{ m: 'server', p: 'true' }, { m: 'browser', p: 'false' }])
    ok(await iev("geminiModePref()") === 'server', 'mode getter defaults bogus to server')
    await ev(() => document.querySelector('.set-form button[data-setting="gemini-mode"][data-mode="server"]').click()); await w(150)
    eq('server choice clears mode pref', await ev(() => localStorage.getItem('offidia:gemini-mode')), null)
    await page.check('.set-form input[data-setting="edit-dblclick"]'); await w(150)
    ok(await ev(() => JSON.parse(localStorage.getItem('offidia:edit-dblclick')) === true), 'toggle on stores true')
    await page.keyboard.press('Escape'); await w(200)
    await page.dblclick('.blk[data-id="b1"]'); await w(600)
    ok(await modeNow() === 'edit', 'dblclick with toggle on enters edit', await modeNow())
    // Single text: global pref + everywhere lock
    await page.click('.ws-actions button[aria-label="Settings"]')
    await page.waitForSelector('.set-form')
    ok(!(await page.isChecked('.set-form input[data-setting="single-text"]')), 'single text default off')
    ok(!(await page.isChecked('.set-form input[data-setting="single-text-lock"]')), 'single text lock default off')
    await page.check('.set-form input[data-setting="single-text"]'); await w(250)
    ok(await ev(() => JSON.parse(localStorage.getItem('offidia:single-text')) === true), 'single text on stores true')
    ok(await ev(() => document.querySelector('.page').classList.contains('single-text')), 'single text on applies to open note')
    await page.check('.set-form input[data-setting="single-text-lock"]'); await w(250)
    ok(await ev(() => JSON.parse(localStorage.getItem('offidia:single-text-lock')) === true), 'lock stores true')
    ok(await page.isDisabled('.set-form input[data-setting="single-text"]'), 'lock disables global toggle')
    ok(!(await ev(() => document.querySelector('.page').classList.contains('single-text'))), 'lock forces single text off')
    await page.uncheck('.set-form input[data-setting="single-text-lock"]'); await w(250)
    ok(!(await page.isDisabled('.set-form input[data-setting="single-text"]')) && (await ev(() => document.querySelector('.page').classList.contains('single-text'))), 'unlock restores single text')
    await page.uncheck('.set-form input[data-setting="single-text"]'); await w(250)
    ok(!(await ev(() => document.querySelector('.page').classList.contains('single-text'))), 'single text off removes from open note')
    await page.keyboard.press('Escape'); await w(200)
    // Mobile: settings is a full-width bottom sheet (<=900px), desktop popup unchanged
    await ev(() => window.offidia.setMode('view')); await w(200)
    await page.setViewportSize({ width: 375, height: 700 }); await w(300)
    await page.click('.ws-actions button[aria-label="Settings"]')
    await page.waitForSelector('.modal.set-modal')
    const sheet = await ev(() => { const m = document.querySelector('.modal.set-modal').getBoundingClientRect(); return { w: m.width, bottom: m.bottom, radius: getComputedStyle(document.querySelector('.modal.set-modal')).borderTopLeftRadius } })
    ok(sheet.w >= 373, 'mobile settings sheet is full width', sheet)
    ok(sheet.radius === '16px', 'mobile settings sheet has rounded top corners', sheet)
    await page.keyboard.press('Escape'); await w(200)
    // Native rows: status from bridge, chip calls bridge, failures toast (never silent), status refreshes on focus
    await ev(() => {
      window.__nativeStatus = { usageAccess: true, exactAlarm: false, batteryIgnored: true, serviceRunning: false }
      window.__nativeCalls = []
      window.Capacitor = { Plugins: { OffidiaNative: {
        status: async () => window.__nativeStatus,
        openUsageAccessSettings: async () => { window.__nativeCalls.push('usage') },
        openBatterySettings: async () => { window.__nativeCalls.push('battery'); throw new Error('denied') },
      } } }
    })
    await page.click('.ws-actions button[aria-label="Settings"]')
    await page.waitForSelector('.set-chip'); await w(300)
    const st1 = await ev(() => document.querySelector('.set-card:has(.set-chip) .set-status').textContent)
    ok(st1.includes('✓') && st1.includes('—'), 'native status line renders bridge values', st1)
    await page.click('.set-chip:has-text("Usage access")'); await w(200)
    ok(await ev(() => window.__nativeCalls.includes('usage')), 'Usage access chip calls native bridge')
    await page.click('.set-chip:has-text("Battery")'); await w(400)
    const toastTxt = await ev(() => document.querySelector('.toast')?.textContent || document.body.innerText)
    ok(toastTxt.includes('Could not open battery settings'), 'battery failure toasts instead of silent no-op', toastTxt.slice(0, 120))
    await ev(() => { window.__nativeStatus = { usageAccess: false, exactAlarm: true, batteryIgnored: false, serviceRunning: true }; window.dispatchEvent(new Event('focus')) }); await w(300)
    const st2 = await ev(() => document.querySelector('.set-card:has(.set-chip) .set-status').textContent)
    ok(st2.includes('Usage access: —') && st2.includes('Monitor: ✓'), 'native status refreshes on focus after returning from system settings', st2)
    await page.keyboard.press('Escape'); await w(200)
    ok(!(await page.$('.set-form')), 'native settings modal closes')
  } finally {
    await browser.close()
  }
})()
