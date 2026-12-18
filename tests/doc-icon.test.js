// Document icon (doc.icon): before the workspace name in the sidebar. Stored default 📒 renders as the app logo (img.icon-img); the same picker as page icons (emoji · image), remove (""), undo, tab icon, save
const H = require('./lib/harness'), { ok } = H
const path = require('path'), fs = require('fs')

;(async () => {
  const { browser, page, errs } = await H.open({ kind: 'empty' })
  const ev = (fn, arg) => page.evaluate(fn, arg)
  const doc = () => ev(() => window.offidia.doc())
  const fav = () => ev(() => document.querySelector('link[rel=icon]').getAttribute('href'))
  const isLogo = (v) => { const d = decodeURIComponent(v); return d.includes('84 66 354 384') && d.includes('#FFC400') }
  const wsIcon = () => ev(() => { const b = document.querySelector('.ws .ws-icon'); return b && { hidden: b.hidden, disabled: b.disabled, empty: b.classList.contains('empty'), img: (b.querySelector('img') || {}).className || '', src: (b.querySelector('img') || {}).src || '', alt: (b.querySelector('img') || {}).alt || '', opacity: getComputedStyle(b).opacity } })
  const newPage = async () => { await page.click('.side-new'); await page.click('.side-new-menu .item:has-text("New note")'); await page.waitForFunction(() => !document.querySelector('.page-icon')) }

  // ---- First: stored default 📒 renders as the app logo ----
  ok((await doc()).icon === '📒', 'the start document workspace icon is the default 📒', (await doc()).icon)
  ok(await ev(() => { const i = document.querySelector('.ws .ws-icon img.icon-img'); return !!i && i.alt === '' && decodeURIComponent(i.src).includes('#FFC400') }), 'default doc icon renders as the app logo image')
  let w = await wsIcon()
  ok(!w.hidden && w.disabled && !w.empty && w.alt === '' && /\bicon-img\b/.test(w.img), 'view mode: app logo shows and is not pressable', w)
  await page.click('.ws .ws-icon', { force: true })
  ok(await page.locator('.menu.epick').count() === 0, 'view mode does not open the picker')
  // No field or a non-string → default; "" stays no-icon
  ok(await ev(() => { const x = window.offidia.doc(); delete x.icon; window.offidia.loadDoc(x); return window.offidia.doc().icon === '📒' }), 'document without an icon field → 📒')
  ok(await ev(() => { const x = window.offidia.doc(); x.icon = 42; window.offidia.loadDoc(x); return window.offidia.doc().icon === '📒' }), 'non-string icon → 📒')

  // ---- Edit mode: remove → "" ----
  await ev(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
  await newPage()
  ok(decodeURIComponent(await fav()).includes('191919'), 'page without an icon → constant app logo as the tab icon')
  const picker = page.locator('.menu.epick')
  const pickerPosition = () => picker.evaluate((el) => [el.style.left, el.style.top].join(','))
  await page.click('.ws .ws-icon')
  const directPosition = await pickerPosition()
  await page.keyboard.press('Escape')
  await page.click('.ws-name')
  await page.locator('.nb-strip-btn[aria-label="Change icon"], .menu [role="menuitem"]:has-text("Change icon")').click()
  ok(await pickerPosition() === directPosition, 'document menu also opens the picker at the icon button')
  await page.click('.menu.epick .ep-x')
  let d = await doc()
  ok(d.icon === '', 'remove → doc.icon is ""', d.icon)
  ok(decodeURIComponent(await fav()).includes('191919'), 'no page icon and no workspace icon → constant app logo as the tab icon')
  ok((await ev(() => window.offidia.docText())).includes('"icon": ""'), 'removed state is saved too')
  ok(await ev(() => { window.offidia.loadDoc(window.offidia.doc()); return window.offidia.doc().icon === '' }), 'does not return to the default icon after reload')
  await page.mouse.move(900, 600)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.ws .ws-icon')).opacity === '0') // the Turn into (.15s) while the visible icon disappears
  w = await wsIcon()
  ok(!w.hidden && w.empty && !w.disabled && w.opacity === '0', 'edit mode + no icon → hidden slot shown', w)
  await page.hover('.ws .ws-name')
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.ws .ws-icon')).opacity === '1')
  ok(true, 'slot shows on row hover')

  // ---- Pick an emoji ----
  await page.click('.ws .ws-icon')
  await page.waitForSelector('.menu.epick')
  ok(await page.locator('.menu.epick .ep-x').count() === 0, 'no remove button when there is no icon')
  await page.fill('.ep-search input', 'Rocket'); await page.keyboard.press('Enter')
  d = await doc()
  ok(d.icon === '🚀', 'Search emoji + Enter → doc.icon', d.icon)
  w = await wsIcon()
  ok(!w.empty && w.alt === '🚀' && /\bemo\b/.test(w.img), 'workspace icon (emoji image) in the sidebar', w)
  ok(await ev(() => JSON.parse(localStorage.getItem('offidia:emoji-recent') || '[]')[0] === '🚀'), 'stays in recent emoji')
  ok(decodeURIComponent(await fav()).includes('191919'), 'tab icon of an icon-less page is still the constant app icon')
  await page.click('.tnode .tt:text-is("Getting started")')
  await page.waitForSelector('.page-icon')
  ok(decodeURIComponent(await fav()).includes('191919'), 'page with an icon → tab icon stays the constant app icon')

  // ---- Undo · redo ----
  await ev(() => document.activeElement && document.activeElement.blur())
  await page.keyboard.press('Control+z')
  d = await doc(); w = await wsIcon()
  ok(d.icon === '' && w.empty, 'undo → before picking (no icon)', { icon: d.icon, w })
  await page.keyboard.press('Control+z') // OK Undo for reload (loadDoc)
  await page.keyboard.press('Control+z')
  d = await doc(); w = await wsIcon()
  ok(d.icon === '📒' && w.alt === '' && /\bicon-img\b/.test(w.img), 'undo more → before remove (app logo)', { icon: d.icon, w })
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+Shift+z')
  d = await doc()
  ok(d.icon === '🚀', 'redo → 🚀', d.icon)

  // ---- Upload an image ----
  const png = await ev(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#2a7'; g.fillRect(0, 0, 400, 300); return c.toDataURL('image/png').split(',')[1] })
  const pic = path.join(H.dir, 'doc-icon.png'); fs.writeFileSync(pic, Buffer.from(png, 'base64'))
  await page.click('.ws .ws-icon')
  await page.waitForSelector('.menu.epick')
  ok(await page.locator('.menu.epick .ep-x').count() === 1, 'remove button when an icon exists')
  await page.click('.ep-tab:has-text("Upload image")')
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.ep-up button:has-text("Upload image")')])
  await fc.setFiles(pic)
  await page.waitForSelector('.ws .ws-icon img.icon-img')
  d = await doc()
  const key = String(d.icon).slice(6)
  ok(/^asset:/.test(d.icon) && !!d.assets[key], 'image icon → asset in the file', d.icon)
  const saved = JSON.parse((await ev(() => window.offidia.docText())).replace(/\\u003c/g, '<'))
  ok(saved.icon === d.icon && !!saved.assets && !!saved.assets[key], 'icon and its asset remain in the saved document text')
  ok((await ev(() => window.offidia.serialize())).includes(`"icon": ${JSON.stringify(d.icon)}`), 'remains after HTML serialization')
  await ev((t) => window.offidia.loadDoc(JSON.parse(t)), JSON.stringify(saved))
  ok((await doc()).icon === d.icon && (await page.locator('.ws .ws-icon img.icon-img').count()) === 1, 'draw the image icon of a loaded document')

  // ---- View mode + no icon → empty slot ----
  await ev(() => { const x = window.offidia.doc(); x.icon = ''; window.offidia.loadDoc(x) })
  await ev(() => window.offidia.setMode('view')); await page.waitForSelector('body:not(.editing)')
  w = await wsIcon()
  ok(w.hidden, 'view mode + no icon → empty slot', w)

  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await browser.close()
})()
