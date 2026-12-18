// Emoji images (Twemoji): bundle decompression · sidebar · page/callout icons · picker · mentions · tab icons,
// whether saved documents keep only emoji characters, and emojis missing from the bundle or browsers without decompression draw as text.
const H = require('./lib/harness'), { ok } = H
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true })
  const E = (s) => page.evaluate((x) => window.__ev(x), s)
  await page.waitForFunction(() => ['ready', 'off'].includes(window.__ev('emojiArt.state')))
  const st = await page.evaluate(() => ({ state: window.__ev('emojiArt.state'), n: window.__ev('emojiArt.svg.size'), keys: window.__ev('EMOJI_SET.size'),
    wait: document.querySelectorAll('.emo-wait').length, sb: document.querySelectorAll('.tnode .ti img.emo').length, loading: document.documentElement.classList.contains('emo-loading') }))
  ok(st.state === 'ready' && st.n === st.keys && st.keys > 1000, 'Decompressing the bundle creates as many images as keys', st)
  ok(st.wait === 0 && !st.loading && st.sb > 0, 'No placeholders remain and sidebar icons become images', st)
  ok(await E(`EMOJI_DATA.every((e) => !!emojiHit(e[0]))`), 'Every picker-dictionary emoji is in the bundle')
  ok(await E(`emojiHit('❤') === emojiHit('❤️') && !!emojiHit('❤')`), 'Same image with or without FE0F')
  ok(await E(`emojiNode('A') === 'A' && emojiNode('H1') === 'H1'`), 'Non-emoji text stays as is')
  const svg = await E(`decodeURIComponent(emojiSrc('😀').slice('data:image/svg+xml,'.length))`)
  ok(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 36 36">.+<\/svg>$/.test(svg) && !/<script|<text/i.test(svg), 'data: URL is a 36×36 SVG', svg.slice(0, 120))

  // Picker → page icon · tab icon
  await E(`openEmojiPicker(document.querySelector('.page-title'), (em) => commit(() => { curPage().icon = em }))`)
  await page.waitForSelector('.menu.epick .emoji-grid button img.emo')
  const cells = () => page.evaluate(() => ({ img: document.querySelectorAll('.emoji-grid button img.emo').length, wait: document.querySelectorAll('.emoji-grid button .emo-wait').length,
    last: [...document.querySelectorAll('.emoji-grid')].pop().querySelectorAll('button img.emo').length, cats: document.querySelectorAll('.ep-cats button img.emo').length, credit: (document.querySelector('.ep-credit') || {}).textContent || '' }))
  const pk = await cells()
  ok(pk.img >= 40 && pk.img < 600 && pk.img + pk.wait >= 1000 && pk.last === 0 && pk.cats === 8, 'Picker: only visible cells and category buttons become images first', pk)
  await page.evaluate(() => { const s = document.querySelector('.ep-scroll'); s.scrollTop = s.scrollHeight })
  await page.waitForFunction(() => [...document.querySelectorAll('.emoji-grid')].pop().querySelector('button img.emo'))
  const pk2 = await cells()
  ok(pk2.last > 0 && pk2.img > pk.img, 'Scrolling turns lower cells into images too', pk2)
  ok(/Twemoji/.test(pk.credit) && /CC-BY 4\.0/.test(pk.credit), 'Image credit at the end of the picker', pk.credit)
  await page.fill('.ep-search input', 'rocket')
  await page.click('.emoji-grid button[title*="rocket"]')
  await page.waitForSelector('.page-icon img.emo')
  await page.waitForFunction(() => document.querySelector('.page-icon').getAnimations().length === 0) // with motion on, icons may still be bouncing
  const pi = await page.evaluate(() => { const i = document.querySelector('.page-icon img.emo'); return { alt: i.alt, w: Math.round(i.getBoundingClientRect().width), fav: document.querySelector('link[rel=icon]').href === i.src, crumb: !!document.querySelector('.crumbs img.emo[alt="🚀"]') } })
  ok(pi.alt === '🚀' && pi.w >= 48 && pi.crumb, 'Page icon and breadcrumb share the same image (tab icon is the constant app icon)', pi)

  // Callouts · mentions · breadcrumb blocks, and saved text
  await E(`(() => { const p = curPage(), kid = S.doc.pages.find((q) => q.id !== p.id && !q.db); commit(() => { kid.icon = '🔥'
    p.blocks.push(normalizeBlock({ type: 'callout', icon: '🌈', html: 'Callout' }), normalizeBlock({ type: 'breadcrumb' }),
      normalizeBlock({ type: 'p', html: 'Mention <a href="#p/' + kid.id + '" data-page="' + kid.id + '">x</a> end' })) }) })()`)
  await page.waitForTimeout(150)
  const blk = await page.evaluate(() => { const a = document.querySelector('.txt a.mention'); return { callout: !!document.querySelector('.blk[data-type=callout] .c-icon img.emo[alt="🌈"]'),
    bc: [...document.querySelectorAll('.bcrumb a')].map((x) => (x.querySelector('img.emo') ? x.querySelector('img.emo').alt : '') + '|' + x.textContent.trim()),
    mention: a && { emo: a.classList.contains('emo-icon'), mi: a.style.getPropertyValue('--mi').startsWith('url("data:image/svg+xml,'), icon: a.dataset.icon, before: getComputedStyle(a, '::before').backgroundImage.startsWith('url("data:image/svg') } } })
  ok(blk.callout, 'Callout icon is an image', blk)
  ok(blk.bc.length > 0 && blk.bc.every((x) => !x.includes('[object')) && blk.bc[blk.bc.length - 1].startsWith('🚀|'), 'Breadcrumb block has an image icon', blk.bc)
  ok(blk.mention && blk.mention.emo && blk.mention.mi && blk.mention.before && blk.mention.icon === '🔥', 'Icon before a mention is an image', blk.mention)
  const text = await page.evaluate(() => window.offidia.docText())
  ok(!/data:image\/svg|emo-icon|--mi|img-icon|class=\\"emo/.test(text) && text.includes('🔥') && text.includes('🌈'), 'Saved document has only emoji text', text.length)
  ok(await E(`BLOCK_DEFS.breadcrumb.html().includes('🚀') && !BLOCK_DEFS.breadcrumb.html().includes('[object')`), 'Breadcrumb export uses text icons')

  // Emojis not in the bundle are drawn as text
  const rare = await E(`['🫨', '🪿', '🫎', '🪼'].find((e) => !emojiHit(e)) || ''`)
  if (rare) {
    await E(`commit(() => { curPage().icon = ${JSON.stringify(rare)} })`)
    await page.waitForTimeout(100)
    const r = await page.evaluate(() => ({ img: !!document.querySelector('.page-icon img'), text: document.querySelector('.page-icon').textContent }))
    ok(!r.img && r.text === rare, 'Emoji missing from the bundle stays as text', r)
  }
  ok(!errs.length, 'No console errors', errs.slice(0, 5))

  // Browser without decompression: drawn as text, no placeholders left
  const B = await H.open({ kind: 'empty+hook' })
  await B.page.addInitScript(() => { delete window.DecompressionStream })
  await B.page.reload()
  await B.page.waitForFunction(() => !!window.offidia && !!document.querySelector('.tnode .ti'))
  await B.page.waitForTimeout(200)
  const off = await B.page.evaluate(() => ({ state: window.__ev('emojiArt.state'), img: document.querySelectorAll('img.emo').length, wait: document.querySelectorAll('.emo-wait').length, ti: document.querySelector('.tnode .ti').textContent }))
  ok(off.state === 'off' && off.img === 0 && off.wait === 0 && off.ti.length > 0, 'Text when there is no DecompressionStream', off)
  ok(!B.errs.length, 'No console errors (when drawing as text)', B.errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})().catch(async (e) => { console.log('FAIL exception ' + (e && e.stack)); await H.closeAll(); process.exit(1) })
