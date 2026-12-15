// English-only: UI is English regardless of browser/saved language; starter doc is English; tt() mechanics.
const H = require('./lib/harness'), { chromium, ok, eq } = H
H.prep({ 'i18n.html': 'empty+hook' })
const HANGUL = /[\uAC00-\uD7A3]/
const hangulLines = (text) => String(text).split('\n').map((l) => l.trim()).filter((l) => HANGUL.test(l))
;(async () => {
  const br = await chromium.launch()
  const open = async (locale, init) => {
    const ctx = await br.newContext({ locale, viewport: { width: 1300, height: 900 } })
    await ctx.addInitScript(H.noPicker)
    if (init) await ctx.addInitScript(init)
    const page = await ctx.newPage(); page.setDefaultTimeout(6000)
    const errs = H.watchErrors(page)
    await page.goto(H.url('i18n.html'))
    await page.waitForFunction(() => !!window.offidia)
    return { ctx, page, errs, ev: (f, a) => page.evaluate(f, a), w: (ms) => page.waitForTimeout(ms) }
  }
  try {
    {
      const T = await open('en-US')
      eq('en-US → en', await T.ev(() => [document.documentElement.lang, window.__ev('UI_LANG'), window.__ev('UI_LOCALE')]), ['en', 'en', 'en-US'])
      eq('only English offered', await T.ev(() => window.__ev('Object.keys(UI_LANGS)')), ['en'])
      eq('en: starter doc is English', await T.ev(() => window.offidia.doc().pages[0].title), 'Getting started')
      eq('en: date formats', await T.ev(() => window.__ev("[fmtYM(2026, 12), fmtMD(12, 25), fmtYMD(2027, 1, 3), fmtHM(15, 5), fmtHM(0, 0), fmtDow(0), fmtDow(1, 'long'), fmtMonth(3), fmtYear(2026)]")),
        ['December 2026', 'Dec 25', 'Jan 3, 2027', '3:05 PM', '12:00 AM', 'Sun', 'Monday', 'Mar', '2026'])
      const { page, ev, w } = T
      eq('tt mechanics', await ev(() => window.__ev(`
        I18N.en['__file'] = { one: '{n} file', other: '{n} files' }
        I18N.en['__hi'] = 'Hi {name}, {name}!'
        I18N.en['menu::__ctx'] = 'Menu'
        I18N.en['__ctx'] = 'Plain'
        ;[tt('__file', { n: 1 }), tt('__file', { n: 3 }), tt('__hi', { name: 'Kim' }), tt('__ctx', null, 'menu'), tt('__ctx'), tt('__ctx', null, 'other'),
          tt('Untranslated original {x}', { x: 1 }), tt('{a} as-is', {})]
      `)), ['1 file', '3 files', 'Hi Kim, Kim!', 'Menu', 'Plain', 'Plain', 'Untranslated original 1', '{a} as-is'])
      await ev(() => window.offidia.setMode('edit')); await w(300)
      let text = await ev(() => document.body.innerText)
      ok(!hangulLines(text).length, 'en: starter doc + shell has no Hangul', hangulLines(text).slice(0, 12))
      await page.click('[data-edit]'); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('/'); await w(300)
      text = await ev(() => (document.querySelector('.slash, .menu') || {}).innerText || '')
      ok(text.length > 20 && !hangulLines(text).length, 'en: slash menu has no Hangul', hangulLines(text).slice(0, 12))
      await page.keyboard.press('Escape'); await w(150)
      await ev(() => window.__ev('openUiLangMenu({ left: 100, top: 100, right: 100, bottom: 100, width: 0, height: 0 })')); await w(300)
      text = await ev(() => [...document.querySelectorAll('.menu')].map((m) => m.innerText).join('\n'))
      ok(/English/.test(text) && !hangulLines(text).length, 'language menu: English only', text)
      ok(!T.errs.length, 'en: no console errors', T.errs)
      await T.ctx.close()
    }
    for (const [locale, name] of [['fr-FR', 'unsupported → en'], ['bn-BD', 'Bengali → en'], ['ko-KR', 'Korean browser → en']]) {
      const T = await open(locale)
      eq(name, await T.ev(() => [window.__ev('UI_LANG'), window.offidia.doc().pages[0].title]), ['en', 'Getting started'])
      ok(!T.errs.length, name + ': no errors', T.errs)
      await T.ctx.close()
    }
    {
      const T = await open('ko-KR', () => localStorage.setItem('offidia:lang', '"ko"'))
      eq('saved ko preference ignored (English only)', await T.ev(() => window.__ev('UI_LANG')), 'en')
      await T.ctx.close()
    }
  } finally {
    await br.close()
  }
})()
