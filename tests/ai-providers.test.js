// AI provider settings: ⋯ menu › Settings › AI providers. OpenAI · OpenRouter keys and the default model are stored only in this browser (localStorage) and
// never in the document · saved file. The connection check intercepts the provider address and uses fake responses (no network).
const H = require('./lib/harness'), { ok, eq } = H
const OPENAI_KEY = 'sk-test-openai-1234567890abcd'
const OR_KEY = 'sk-or-v1-test-openrouter-wxyz'
const LS = 'offidia:ai-providers'
;(async () => {
  // A deliberately returned 401 response is logged as a console error by the browser
  const { browser, page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|status of 401/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const ls = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), LS)
  const n = (sel) => page.locator(sel).count()

  // ---- Fake provider ----
  const seen = [] // [{ url, method, auth }]
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  await page.route(/^https:\/\/(api\.openai\.com|openrouter\.ai)\//, (route) => {
    const req = route.request(), url = req.url()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const auth = req.headers().authorization || ''
    seen.push({ url, method: req.method(), auth })
    if (url === 'https://api.openai.com/v1/models') {
      if (auth !== 'Bearer ' + OPENAI_KEY) return json(route, 401, { error: { message: 'Incorrect API key provided' } })
      return json(route, 200, { object: 'list', data: [{ id: 'gpt-b', object: 'model' }, { id: 'gpt-a', object: 'model' }, { id: 'text-embed', object: 'model' }] })
    }
    if (url === 'https://openrouter.ai/api/v1/key') {
      if (auth !== 'Bearer ' + OR_KEY) return json(route, 401, { error: { code: 401, message: 'No auth credentials found' } })
      return json(route, 200, { data: { label: 'sk-or-v1-tes...xyz', usage: 1.5, limit: 10, limit_remaining: 8.5, is_free_tier: false } })
    }
    if (url === 'https://openrouter.ai/api/v1/models') return json(route, 200, { data: [{ id: 'openai/gpt-x' }, { id: 'anthropic/claude-x' }] })
    return json(route, 404, { error: { message: 'not found' } })
  })

  const openMore = async () => { await page.click('.ws-name'); await page.waitForSelector('.menu') }
  const openDialog = async () => {
    await openMore()
    await page.click('.menu .item:has-text("AI provider")')
    await page.waitForSelector('.modal.ai-modal')
  }
  const sec = (id) => `.ai-prov[data-provider="${id}"]`
  const msg = (id) => page.locator(`${sec(id)} .ai-msg`).textContent()
  const waitMsg = (id, re) => page.waitForFunction(([s, r]) => new RegExp(r).test((document.querySelector(s + ' .ai-msg') || {}).textContent || ''), [sec(id), re.source])

  // ---- Menu item ----
  await openMore()
  const item = await page.evaluate(() => { const it = [...document.querySelectorAll('.menu .item')].find((e) => e.textContent.includes('AI provider')); return it && { text: it.textContent, icon: (it.querySelector('.ic svg') || {}).dataset?.icon } })
  ok(item && /No key set/.test(item.text), 'menu: AI provider item shows "no key" hint', item)
  eq('menu: item uses key-round icon', item && item.icon, 'key-round')
  await page.keyboard.press('Escape')

  // ---- Dialog ----
  await openDialog()
  eq('dialog: two provider sections', await page.evaluate(() => [...document.querySelectorAll('.ai-prov')].map((e) => e.dataset.provider)), ['openai', 'openrouter'])
  eq('dialog: key inputs are password fields', await page.evaluate(() => [...document.querySelectorAll('.ai-key')].map((e) => e.type)), ['password', 'password'])
  ok(await page.evaluate(() => document.activeElement && document.activeElement.matches('.ai-prov[data-provider="openai"] .ai-key')), 'dialog: focus starts in the first empty key field')
  ok(await page.evaluate(() => [...document.querySelectorAll('.ai-verify')].every((b) => b.disabled)), 'dialog: verify is disabled without a key')
  const links = await page.evaluate(() => [...document.querySelectorAll('.ai-link')].map((a) => [a.href, a.target, a.rel]))
  ok(links.length === 2 && links.every(([href, t, rel]) => /^https:\/\//.test(href) && t === '_blank' && /noopener/.test(rel)), 'dialog: key pages open in a new tab with noopener', links)
  await page.screenshot({ path: H.tmp('shot-ai-empty.png') })

  // Show button
  await page.fill(`${sec('openai')} .ai-key`, OPENAI_KEY)
  await page.click(`${sec('openai')} .ai-eye`)
  eq('eye: shows the key as text', await page.getAttribute(`${sec('openai')} .ai-key`, 'type'), 'text')
  await page.click(`${sec('openai')} .ai-eye`)
  eq('eye: hides it again', await page.getAttribute(`${sec('openai')} .ai-key`, 'type'), 'password')
  ok(/New key …abcd/.test(await page.locator(`${sec('openai')} .ai-state`).textContent()), 'state: new key shows only the last four characters', await page.locator(`${sec('openai')} .ai-state`).textContent())

  // Warns when it looks like a key from elsewhere
  await page.fill(`${sec('openrouter')} .ai-key`, OPENAI_KEY)
  ok(/OpenAI Like a key/.test(await msg('openrouter')), 'warn: OpenAI-looking key in the OpenRouter field', await msg('openrouter'))
  await page.fill(`${sec('openrouter')} .ai-key`, 'sk-or-wrong')

  // Connection check: OpenAI success → model list
  await page.click(`${sec('openai')} .ai-verify`)
  await waitMsg('openai', /Connected|HTTP|does not match|Connections do not/)
  ok(/Connected · 3 models/.test(await msg('openai')), 'verify openai: success with model count', await msg('openai'))
  eq('verify openai: datalist filled (sorted)', await page.evaluate(() => [...document.querySelectorAll('#ai-models-openai option')].map((o) => o.value)), ['gpt-a', 'gpt-b', 'text-embed'])
  ok(seen.some((r) => r.url === 'https://api.openai.com/v1/models' && r.auth === 'Bearer ' + OPENAI_KEY), 'verify openai: key sent as a bearer token to api.openai.com', seen)
  // Connection check: OpenRouter failure (401)
  await page.click(`${sec('openrouter')} .ai-verify`)
  await waitMsg('openrouter', /Connected|HTTP|does not match|Connections do not/)
  ok(/The key does not match or/.test(await msg('openrouter')) && (await page.locator(`${sec('openrouter')} .ai-msg.err`).count()) === 1, 'verify openrouter: 401 shows an error', await msg('openrouter'))
  // Success with the fixed key → limits and model list
  await page.fill(`${sec('openrouter')} .ai-key`, OR_KEY)
  await page.click(`${sec('openrouter')} .ai-verify`)
  await waitMsg('openrouter', /Connected|HTTP|does not match|Connections do not/)
  ok(/Connected · Remaining limit \$8\.5 · 2 models/.test(await msg('openrouter')), 'verify openrouter: success with remaining limit and models', await msg('openrouter'))
  ok(!seen.some((r) => r.url.endsWith('/api/v1/models') && r.auth), 'verify openrouter: public model list is fetched without the key', seen.filter((r) => r.url.endsWith('/models')))
  ok(seen.every((r) => (r.auth.includes(OPENAI_KEY) ? r.url.startsWith('https://api.openai.com/') : true) && (r.auth.includes(OR_KEY) ? r.url.startsWith('https://openrouter.ai/') : true)), 'verify: each key goes only to its own provider', seen)
  await page.fill(`${sec('openrouter')} .ai-model`, 'anthropic/claude-x')
  await page.selectOption('.ai-active', 'openrouter')
  await page.screenshot({ path: H.tmp('shot-ai-filled.png') })

  // Cancelling does not save
  await page.keyboard.press('Escape')
  await page.waitForSelector('.modal.ai-modal', { state: 'detached' })
  eq('cancel: nothing saved', await ls(), null)

  // ---- Save ----
  const rev0 = await page.evaluate(() => window.offidia.status().rev)
  await openDialog()
  eq('reopen after cancel: fields are empty again', await page.inputValue(`${sec('openai')} .ai-key`), '')
  await page.fill(`${sec('openai')} .ai-key`, '  ' + OPENAI_KEY + '  ')
  await page.fill(`${sec('openai')} .ai-model`, 'gpt-a')
  await page.fill(`${sec('openrouter')} .ai-key`, OR_KEY)
  await page.selectOption('.ai-active', 'openrouter')
  await page.focus(`${sec('openai')} .ai-key`)
  await page.keyboard.press('Enter') // Enter in the key field = save
  await page.waitForSelector('.modal.ai-modal', { state: 'detached' })
  eq('save: settings in localStorage (trimmed)', await ls(), { openai: { key: OPENAI_KEY, model: 'gpt-a' }, openrouter: { key: OR_KEY }, active: 'openrouter' })
  ok(/OpenRouter In use/.test(await page.locator('.toast').textContent()), 'save: toast names the active provider', await page.locator('.toast').textContent())
  eq('aiProvider(): active provider', await ev('aiProvider()'), { id: 'openrouter', name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', key: OR_KEY, model: '' })
  eq('aiProvider("openai"): a specific provider', await ev('aiProvider("openai").model'), 'gpt-a')
  eq('aiHeaders(): bearer + json', await ev('aiHeaders(aiProvider())'), { Authorization: 'Bearer ' + OR_KEY, 'Content-Type': 'application/json' })

  // The key never enters the document · saved file · export
  const leak = await page.evaluate(([a, b]) => {
    const texts = { doc: JSON.stringify(window.offidia.doc()), docText: window.offidia.docText(), serialize: window.offidia.serialize() }
    return Object.entries(texts).filter(([, t]) => t.includes(a) || t.includes(b)).map(([k]) => k)
  }, [OPENAI_KEY, OR_KEY])
  eq('no leak: keys are not in doc / docText / serialized file', leak, [])
  const files = await page.evaluate(async () => (await window.offidia.exportFiles({ format: 'html', scope: 'all' })).map((f) => (typeof f.data === 'string' ? f.data : '')).join('\n'))
  ok(!files.includes(OPENAI_KEY) && !files.includes(OR_KEY), 'no leak: keys are not in exported files')
  eq('no doc change: saving settings does not touch the document', await page.evaluate(() => window.offidia.status().rev), rev0)

  // Menu hint
  await openMore()
  ok(/OpenRouter In use/.test(await page.locator('.menu .item:has-text("AI provider")').textContent()), 'menu: hint shows the active provider')
  await page.keyboard.press('Escape')

  // Saved values on reopening
  await openDialog()
  eq('reopen: saved values restored', await page.evaluate(() => [...document.querySelectorAll('.ai-prov')].map((s) => [s.querySelector('.ai-key').value, s.querySelector('.ai-model').value])), [[OPENAI_KEY, 'gpt-a'], [OR_KEY, '']])
  eq('reopen: active provider restored', await page.inputValue('.ai-active'), 'openrouter')
  ok(/saveready key …abcd/.test(await page.locator(`${sec('openai')} .ai-state`).textContent()), 'reopen: state shows the saved key tail')

  // Deleting the key of the chosen place makes the place with a key the default
  await page.click(`${sec('openrouter')} .ai-clear`)
  ok(/Key will be removed when you save/.test(await page.locator(`${sec('openrouter')} .ai-state`).textContent()), 'clear: state warns the key will be removed on save')
  await page.click('.modal .acts button.primary')
  await page.waitForSelector('.modal.ai-modal', { state: 'detached' })
  eq('clear: active falls back to the provider that has a key', await ls(), { openai: { key: OPENAI_KEY, model: 'gpt-a' }, active: 'openai' })

  // Deleting all of them also clears the saved place
  await openDialog()
  await page.click(`${sec('openai')} .ai-clear`)
  await page.click('.modal .acts button.primary')
  await page.waitForSelector('.modal.ai-modal', { state: 'detached' })
  eq('clear all: localStorage entry removed', await ls(), null)
  eq('clear all: aiProvider() is null', await ev('aiProvider()'), null)

  // Tolerates a broken saved value
  await page.evaluate((k) => localStorage.setItem(k, '{"active":"nope","openai":{"key":42},"openrouter":"x"}'), LS)
  eq('robust: malformed storage reads as empty', await ev('aiSettings()'), { active: '', openai: { key: '', model: '' }, openrouter: { key: '', model: '' } })
  await page.evaluate((k) => localStorage.removeItem(k), LS)

  // Opens in view mode too (this browser's setting)
  await page.evaluate(() => window.offidia.setMode('view'))
  await page.waitForSelector('body:not(.editing)')
  await openDialog()
  ok((await n('.ai-prov')) === 2, 'view mode: dialog opens')
  await page.keyboard.press('Escape')
  ok(!errs.length, 'no console errors (light)', errs.slice(0, 5))

  // Dark screen: dialog appearance
  const D = await H.open({ name: 'dark.html', colorScheme: 'dark' })
  await D.page.click('.ws-name'); await D.page.waitForSelector('.menu')
  await D.page.click('.menu .item:has-text("AI provider")'); await D.page.waitForSelector('.modal.ai-modal')
  const look = await D.page.evaluate(() => ({ input: getComputedStyle(document.querySelector('.ai-key')).backgroundColor, color: getComputedStyle(document.querySelector('.ai-key')).color }))
  const lum = (c) => (c.match(/\d+/g) || []).slice(0, 3).reduce((a, b) => a + +b, 0)
  ok(lum(look.input) < 200 && lum(look.color) > 400, 'dark: key field is dark with light text', look)
  await D.page.waitForTimeout(300) // screenshot after the entrance motion finishes
  await D.page.screenshot({ path: H.tmp('shot-ai-dark.png') })
  ok(!D.errs.length, 'no console errors (dark)', D.errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
