// 앱 업데이트(app-update.js): GitHub 릴리즈 확인 → 상단 배지 → 새 앱을 받아 지금 문서를 담아 파일에 쓰기 · 내려받기
// GitHub(api.github.com · raw.githubusercontent.com)은 라우트로 흉내 낸다. 실제 네트워크는 쓰지 않는다.
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('fs')

const API = 'https://api.github.com/repos/cr545l/offidia/releases/latest'
const RAW = /^https:\/\/raw\.githubusercontent\.com\/cr545l\/offidia\/([^/]+)\/offidia\.html$/
const CORS = { 'access-control-allow-origin': '*' }
const START = H.targetHtml()
const CUR = (/\nconst APP_VERSION = '([^']+)'/.exec(START) || [])[1]
const withVersion = (v) => START.replace(`\nconst APP_VERSION = '${CUR}'`, `\nconst APP_VERSION = '${v}'`)
const release = (tag, body = '- 새 기능\n- 버그 수정') => ({ tag_name: tag, name: 'offidia ' + tag, body, html_url: 'https://github.com/cr545l/offidia/releases/tag/' + tag, published_at: '2026-12-12T03:00:00Z' })
const docBlock = (html) => { const a = html.indexOf('id="offidia-doc">'); return html.slice(html.indexOf('>', a) + 1, html.indexOf('</script>', a)).trim() }

/** 브라우저 하나 + GitHub 흉내. srv.release(…) · srv.raw[tag] 로 응답을 바꾸고, srv.hits 로 요청 수를 본다 */
async function setup({ kind = 'full', auto = true, picker = false } = {}) {
  const file = H.copy('offidia.html', kind)
  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true })
  if (!picker) await ctx.addInitScript(H.noPicker)
  if (auto != null) await ctx.addInitScript((v) => { if (localStorage.getItem('offidia:update-auto') == null) localStorage.setItem('offidia:update-auto', v) }, JSON.stringify(auto))
  const srv = { rel: { status: 200, json: release('v9.9.9') }, raw: { 'v9.9.9': withVersion('9.9.9') }, hits: { api: 0, raw: 0 } }
  await ctx.route(API, (r) => {
    srv.hits.api++
    const x = srv.rel
    return r.fulfill({ status: x.status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(x.json || { message: 'Not Found' }) })
  })
  await ctx.route(RAW, (r) => {
    srv.hits.raw++
    const tag = decodeURIComponent(RAW.exec(r.request().url())[1]), body = srv.raw[tag]
    return r.fulfill(body == null ? { status: 404, headers: CORS, body: '404: Not Found' } : { status: 200, headers: { ...CORS, 'content-type': 'text/plain; charset=utf-8' }, body })
  })
  const page = await ctx.newPage(); page.setDefaultTimeout(10000)
  const errs = H.watchErrors(page)
  await page.goto(H.url(file))
  await page.waitForFunction(() => !!window.offidia)
  return { browser, ctx, page, errs, file, srv }
}
const badge = (page) => page.evaluate(() => { const b = document.querySelector('.topbar .upd-badge'); return b && { hidden: b.hidden, text: b.textContent, title: b.title } })
const modalText = (page) => page.locator('.modal').innerText()
const openMore = async (page) => { await page.click('.ws-name'); await page.waitForSelector('.menu') }

;(async () => {
  ok(CUR && /^\d+\.\d+\.\d+/.test(CUR), '빌드에 APP_VERSION 줄이 있다', CUR)

  // ---- 버전 비교 ----
  {
    const T = await setup({ kind: 'full+hook', auto: false })
    const r = await T.page.evaluate(() => window.__ev(`[verCmp('1.10.0', '1.9.9'), verCmp('1.5.0-beta', '1.5.0'), verCmp('v2.0.0', '2.0.0'), verCmp('1.4.0', '1.4.1'),
      verCmp('nope', '1.0.0'), verParse('v1.2.3-rc.1').pre, !!verParse('1.2'), APP_VERSION === window.offidia.version]`))
    eq('verCmp · verParse', r, [1, -1, 0, -1, 0, 'rc.1', false, true])
    await T.browser.close()
  }

  // ---- 자동화 브라우저는 켜 두지 않으면 자동 확인을 하지 않는다 ----
  {
    const T = await setup({ auto: null })
    await T.page.waitForTimeout(5500)
    eq('Automations 브라우저 · update settings None → GitHub에 묻지 않는다', T.srv.hits.api, 0)
    ok((await badge(T.page)).hidden, '배지는 숨어 있다')
    ok(!T.errs.length, '콘솔 오류 None', T.errs)
    await T.browser.close()
  }

  // ---- 자동 확인 → 배지 → 내려받기 (파일에 쓸 수 없는 브라우저) ----
  {
    const T = await setup()
    const { page, srv } = T
    await page.waitForSelector('.topbar .upd-badge:not([hidden])', { timeout: 9000 })
    let b = await badge(page)
    ok(b.text.includes('9.9.9') && b.title.includes('9.9.9'), '새 릴리즈가 있으면 상단에 배지', b)
    eq('OK 요청은 한 번', srv.hits.api, 1)
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('offidia:update')))
    ok(saved.version === '9.9.9' && saved.tag === 'v9.9.9' && saved.notes.includes('버그 수정') && saved.at > 0, 'OK 결과를 save한다', saved)

    // 다시 열면: 12시간 안이라 묻지 않고 저장된 결과로 바로 배지
    await page.reload(); await page.waitForFunction(() => !!window.offidia)
    ok(!(await badge(page)).hidden, '다시 열어도 배지가 바로 보인다(save된 결과)')
    await page.waitForTimeout(5000)
    eq('12Time 안에는 다시 묻지 않는다', srv.hits.api, 1)

    // More 메뉴에도 보인다
    await openMore(page)
    ok(await page.locator('.menu .item:has-text("Update to the new version…")').count() === 1, '⋯ 메뉴: Update to the new version…')
    await page.keyboard.press('Escape')

    // 배지를 누르면 노트 · 안내 · 내려받기
    await page.evaluate(() => window.offidia.loadDoc({ ...window.offidia.doc(), title: 'Update 시험 Note' }))
    await page.click('.topbar .upd-badge')
    await page.waitForSelector('.modal')
    let m = await modalText(page)
    ok(m.includes('New version 9.9.9') && m.includes(`Current version ${CUR} → new version 9.9.9`) && m.includes('새 기능') && m.includes('버그 수정') && !m.includes('- 새 기능') && m.includes('Downloads the new version'), '대화상자: 버전 · 릴리즈 Note · Download 안내', m)
    eq('릴리즈 Note: List 줄은 점으로', await page.locator('.modal .upd-notes .upd-li').allInnerTexts(), ['새 기능', '버그 수정'])
    ok(await page.locator('.modal .upd-auto input').isChecked(), 'Auto OK On이 보인다')
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary:has-text("Download the new version")')])
    const out = fs.readFileSync(await dl.path(), 'utf8')
    eq('내려받은 File name = 이 File name', dl.suggestedFilename(), 'offidia.html')
    ok(out.includes("\nconst APP_VERSION = '9.9.9'"), '내려받은 File은 새 앱')
    eq('내려받은 File의 Document = Now Document', docBlock(out), await page.evaluate(() => window.offidia.docText()))
    ok(out.includes('<title>Update 시험 Note</title>'), '<title>도 Now Document Title')
    await page.waitForSelector('.modal h2:text-is("New version downloaded")')
    await page.click('.modal .acts button.primary')
    eq('raw 요청 한 번', srv.hits.raw, 1)

    // 받은 파일로: offidia가 아닌 파일 → 알림, 새 버전 파일 → 확인 → 내려받기
    const junk = H.tmp('junk.html'); fs.writeFileSync(junk, '<!DOCTYPE html><title>x</title>')
    const newer = H.tmp('new', 'offidia.html'); fs.mkdirSync(require('path').dirname(newer), { recursive: true }); fs.writeFileSync(newer, withVersion('9.9.9'))
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal')
    let [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .acts button:has-text("From a downloaded file…")')])
    await fc.setFiles(junk)
    await page.waitForFunction(() => /Not an offidia file/.test((document.querySelector('.toast') || {}).textContent || ''))
    ok(true, '받은 File이 offidia가 아니면 알린다')
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal')
    ;[fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .acts button:has-text("From a downloaded file…")')])
    await fc.setFiles(newer)
    await page.waitForSelector('.modal h2:text-is("Update from a downloaded file")')
    m = await modalText(page)
    ok(m.includes(`Current version ${CUR} → chosen file 9.9.9`), '고른 File의 버전을 보인다', m)
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary')])
    const out2 = fs.readFileSync(await dl2.path(), 'utf8')
    ok(out2.includes("\nconst APP_VERSION = '9.9.9'") && docBlock(out2) === await page.evaluate(() => window.offidia.docText()), '받은 File + Now Document로 내려받는다')
    await page.waitForSelector('.modal h2:text-is("New version downloaded")'); await page.click('.modal .acts button.primary')
    eq('받은 File로 할 때는 네트워크로 받지 않는다', srv.hits.raw, 1)

    // 자동 확인 끄기
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal')
    await page.click('.modal .upd-auto input')
    eq('Auto OK turn off는 이 브라우저에 남는다', await page.evaluate(() => localStorage.getItem('offidia:update-auto')), 'false')
    await page.keyboard.press('Escape')
    ok(!T.errs.length, '콘솔 오류 None', T.errs)
    await T.browser.close()
  }

  // ---- 손으로 확인: 최신 · 릴리즈 없음 · 실패 ----
  {
    const T = await setup({ auto: false })
    const { page, srv } = T
    srv.rel = { status: 200, json: release('v' + CUR) }
    await openMore(page)
    await page.click('.menu .item:has-text("Check for updates")')
    await page.waitForSelector('.modal h2:text-is("Update")')
    let m = await modalText(page)
    ok(m.includes('You’re on the latest version.') && m.includes(`Current version ${CUR}`), '최신이면 그렇게 알린다', m)
    ok((await badge(page)).hidden, '같은 버전이면 배지가 없다')
    srv.rel = { status: 404 }
    await page.click('.modal .acts button:has-text("Check again")')
    await page.waitForFunction(() => /No release has been published yet/.test((document.querySelector('.modal') || {}).textContent || ''))
    ok(true, '릴리즈가 없으면(404) 그렇게 알린다')
    srv.rel = { status: 403, json: { message: 'API rate limit exceeded' } }
    await page.click('.modal .acts button:has-text("Check again")')
    await page.waitForFunction(() => /Hit GitHub’s request limit/.test((document.querySelector('.modal') || {}).textContent || ''))
    ok(true, '요청 한도(403)는 까닭을 알린다')
    eq('손으로 한 OK 수', srv.hits.api, 3)
    await page.keyboard.press('Escape')

    // 받은 파일의 버전이 릴리즈와 다르거나, 태그에 offidia.html이 없으면 쓰지 않고 알린다
    srv.rel = { status: 200, json: release('v9.9.9') }
    srv.raw['v9.9.9'] = withVersion('9.9.8')
    await openMore(page); await page.click('.menu .item:has-text("Check for updates")')
    await page.waitForSelector('.modal h2:text-is("New version 9.9.9")')
    await page.click('.modal .acts button.primary')
    await page.waitForSelector('.modal h2:text-is("Couldn’t update")')
    ok((await modalText(page)).includes('version (9.9.8) doesn’t match the release (9.9.9)'), '버전이 다르면 멈춘다')
    await page.click('.modal .acts button:has-text("Close")')
    delete srv.raw['v9.9.9']
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal'); await page.click('.modal .acts button.primary')
    await page.waitForSelector('.modal h2:text-is("Couldn’t update")')
    ok((await modalText(page)).includes('has no offidia.html'), 'Tags에 File이 없으면(404) 알린다')
    await page.click('.modal .acts button:has-text("Close")')
    const errs = T.errs.filter((e) => !/Failed to load resource: the server responded with a status of 40[34]/.test(e)) // 일부러 돌려준 404 · 403을 브라우저가 적은 줄
    ok(!errs.length, '콘솔 오류 None', errs)
    await T.browser.close()
  }

  // ---- 연결된 파일: 새 앱 + 지금 문서로 쓰고 다시 연다 ----
  {
    const T = await setup({ kind: 'full+hook', auto: false })
    const { page, srv, file } = T
    await page.exposeFunction('__diskRead', () => fs.readFileSync(file, 'utf8'))
    await page.exposeFunction('__diskWrite', (text) => { fs.writeFileSync(file, text); return true })
    const attached = await page.evaluate(async () => {
      let text = await window.__diskRead(), mod = Date.now()
      const name = decodeURIComponent(location.pathname.split('/').pop())
      const handle = { kind: 'file', name, queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        getFile: async () => new File([text], name, { lastModified: mod }),
        createWritable: async () => { let buf = ''; return { write: async (s) => { buf += s }, abort: async () => {}, close: async () => { text = buf; mod += 1000; await window.__diskWrite(buf) } } } }
      return window.offidia.attachHandle(handle)
    })
    ok(attached, '가짜 File 핸들에 Connections')
    await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
    // 저장 안 된 변경이 있는 채로 업데이트해도 그 변경까지 담긴다
    await page.evaluate(() => { const d = window.offidia.doc(); d.pages.push({ id: 'p-upd', title: 'Update 뒤에도 남을 Page', icon: '', parent: null, blocks: [{ id: 'b-upd', type: 'p', html: '내용' }] }); window.offidia.loadDoc(d) })
    await openMore(page); await page.click('.menu .item:has-text("Check for updates")')
    await page.waitForSelector('.modal h2:text-is("New version 9.9.9")')
    ok((await modalText(page)).includes('Replaces the app part'), 'Connections된 File이면 그 File을 바꾼다고 안내')
    await Promise.all([page.waitForEvent('load'), page.click('.modal .acts button.primary:has-text("Update")')])
    await page.waitForFunction(() => !!window.offidia)
    eq('다시 열린 앱의 버전', await page.evaluate(() => window.offidia.version), '9.9.9')
    ok(await page.evaluate(() => window.offidia.doc().pages.some((p) => p.id === 'p-upd' && p.title === 'Update 뒤에도 남을 Page')), 'Document(save 전이던 변경 Contains)가 그대로')
    ok((await badge(page)).hidden, '새 버전에서는 배지가 없다')
    const disk = fs.readFileSync(file, 'utf8')
    ok(disk.includes("\nconst APP_VERSION = '9.9.9'") && docBlock(disk) === await page.evaluate(() => window.offidia.docText()), '디스크의 File = 새 앱 + Now Document')
    eq('raw 요청 한 번', srv.hits.raw, 1)
    ok(!T.errs.length, '콘솔 오류 None', T.errs)
    await T.browser.close()
  }

  // ---- 영어 화면 ----
  {
    const T = await setup({ auto: true })
    await T.page.evaluate(() => localStorage.setItem('offidia:lang', '"en"'))
    await T.page.reload(); await T.page.waitForFunction(() => !!window.offidia)
    await T.page.waitForSelector('.topbar .upd-badge:not([hidden])', { timeout: 9000 })
    eq('English: 배지 글', (await badge(T.page)).text, 'New version 9.9.9')
    await T.browser.close()
  }

  await H.closeAll()
})()
