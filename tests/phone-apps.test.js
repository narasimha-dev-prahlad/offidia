// Phone app inventory sync, AI list_installed_apps tool, prompt guidance, open briefing, settings card.
const H = require('./lib/harness'), { ok, eq } = H
;(async () => {
  const { page } = await H.open({ kind: 'empty+hook', name: 'test.html', timeout: 30000, ignore: null })
  await page.waitForSelector('.page-title')
  const ev = (f, a) => page.evaluate(f, a)
  const iev = (s) => page.evaluate((x) => window.__ev(x), s)
  try {
    // Clean list: invalid package dropped, duplicates removed, labels trimmed
    const cleaned = await iev(`appsCleanList([
      { pkg: 'com.blinkit.app', label: ' Blinkit ' },
      { pkg: 'com.blinkit.app', label: 'Dup' },
      { pkg: 'bad pkg!', label: 'Bad' },
      { pkg: 'com.bigbasket.app' }
    ])`)
    eq('appsCleanList count', cleaned.length, 2)
    ok(cleaned[0].pkg === 'com.blinkit.app' && cleaned[0].label === 'Blinkit', 'appsCleanList trims label', cleaned[0])
    ok(cleaned[1].label === 'com.bigbasket.app', 'appsCleanList label falls back to pkg', cleaned[1])

    // Fake native bridge + fetch capture
    await ev(() => {
      window.__calls = []
      window.__announced = []
      window.Capacitor = { Plugins: { OffidiaNative: {
        listApps: async () => ({ apps: [{ pkg: 'com.blinkit.app', label: 'Blinkit' }, { pkg: 'com.bigbasket.app', label: 'BigBasket' }, { pkg: 'com.amazon.mShop.android.shopping', label: 'Amazon' }] }),
        status: async () => ({ deviceName: 'Test Phone', usageAccess: true }),
        announce: async (o) => { window.__announced.push(o) },
      } } }
      window.fetch = async (url, opt = {}) => {
        const method = (opt.method || 'GET').toUpperCase()
        window.__calls.push({ url: String(url), method, body: opt.body ? JSON.parse(opt.body) : null })
        if (String(url).includes('/api/device/apps')) {
          if (method === 'PUT') return new Response(JSON.stringify({ ok: true, count: 3 }), { status: 200, headers: { 'content-type': 'application/json' } })
          if (method === 'DELETE') return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
          return new Response(JSON.stringify({ devices: [{ deviceId: 'dweb', name: 'Web Phone', platform: 'android', apps: [{ pkg: 'com.blinkit.app', label: 'Blinkit' }] }] }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
      }
    })

    // Native sync uploads per-device list once, then skips unchanged
    await iev(`refreshInstalledApps()`)
    const puts = await ev(() => window.__calls.filter((c) => c.method === 'PUT'))
    eq('native sync: one PUT', puts.length, 1)
    ok(puts[0] && puts[0].url.includes('/api/device/apps') && puts[0].body.deviceId && puts[0].body.name === 'Test Phone' && puts[0].body.apps.length === 3, 'native sync: PUT body', puts[0] && puts[0].body)
    await iev(`refreshInstalledApps()`)
    eq('native sync: unchanged hash skips PUT', (await ev(() => window.__calls.filter((c) => c.method === 'PUT').length)), 1)
    await iev(`refreshInstalledApps({ force: true })`)
    eq('native sync: force re-uploads', (await ev(() => window.__calls.filter((c) => c.method === 'PUT').length)), 2)

    // Lookup + AI tool
    const hit = await iev(`installedAppsLookup('blinkit')`)
    ok(hit.devices === 1 && hit.matches.length === 1 && hit.matches[0].pkg === 'com.blinkit.app' && hit.matches[0].device === 'Test Phone', 'lookup matches Blinkit by label', hit)
    const miss = await iev(`installedAppsLookup('zepto')`)
    eq('lookup miss empty', miss.matches.length, 0)
    const tool = await iev(`!!AI_TOOL.list_installed_apps`)
    ok(tool, 'AI tool list_installed_apps exists')
    const toolRes = await iev(`AI_TOOL.list_installed_apps.run({ query: 'amazon' })`)
    ok(toolRes.matches.length === 1 && toolRes.matches[0].pkg === 'com.amazon.mShop.android.shopping', 'AI tool matches Amazon', toolRes)

    // Prompt guidance
    const prompt = await iev(`aiSystemPrompt([], 'auto')`)
    ok(prompt.includes('list_installed_apps') && /check their phone/i.test(prompt) && /never guess a package/i.test(prompt), 'system prompt has app-aware buy flow')

    // Opening Offidia never posts a system notification (app-open trigger or due timed reminder); due items show in the in-app banner only
    await ev(() => {
      window.offidia.loadDoc(JSON.stringify({ format: 'offidia/notes', version: 1, docId: 'appstest1', title: 'T', home: 'p1', pages: [
        { id: 'p1', title: 'Shop', parent: null, blocks: [], remind: { trigger: { pkg: 'com.blinkit.app', when: 'open' }, txt: 'Buy milk' } }
      ] }))
    })
    await iev(`window.__announced.length = 0; checkReminders()`)
    await ev(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(100)
    eq('opening Offidia: app-open trigger posts no native notification', (await ev(() => window.__announced.length)), 0)
    ok(await ev(() => typeof runOpenBriefing === 'undefined'), 'open briefing announce path removed')
    await ev(() => {
      const y = new Date(Date.now() - 3600000); const iso = y.getFullYear() + '-' + String(y.getMonth() + 1).padStart(2, '0') + '-' + String(y.getDate()).padStart(2, '0') + 'T' + String(y.getHours()).padStart(2, '0') + ':' + String(y.getMinutes()).padStart(2, '0')
      window.offidia.loadDoc(JSON.stringify({ format: 'offidia/notes', version: 1, docId: 'appstest2', title: 'T', home: 'p1', pages: [
        { id: 'p1', title: 'Timed', parent: null, blocks: [], remind: { date: iso, rm: '0', txt: 'Due timed thing' } }
      ] }))
    })
    await iev(`window.__announced.length = 0; checkReminders()`)
    await ev(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(100)
    eq('opening Offidia: due timed reminder posts no native notification', (await ev(() => window.__announced.length)), 0)
    ok(await ev(() => { const b = document.querySelector('.remind-banner'); return !!b && !b.hidden && /Timed/.test(b.textContent) }), 'due timed reminder shows in the in-app banner')

    // Web path: no native bridge, read server list
    await ev(() => { window.Capacitor = undefined })
    await iev(`MONGO.on = true`)
    const web = await iev(`installedAppsLookup('blinkit')`)
    ok(web.devices === 1 && web.matches.length === 1 && web.matches[0].device === 'Web Phone', 'web lookup reads server devices', web)
    await iev(`clearInstalledApps()`)
    ok((await ev(() => window.__calls.some((c) => c.method === 'DELETE' && c.url.includes('/api/device/apps/dweb')))), 'clear deletes synced device')

    // Settings card renders with refresh/clear controls
    await iev(`MONGO.on = false`)
    await ev(() => { window.Capacitor = { Plugins: { OffidiaNative: { status: async () => ({ usageAccess: true }), listApps: async () => ({ apps: [] }) } } } })
    await iev(`openSettingsPop(document.body)`)
    await page.waitForTimeout(300)
    ok(await ev(() => !!document.querySelector('[data-setting="apps-refresh"]') && !!document.querySelector('[data-setting="apps-clear"]')), 'settings: Phone apps card controls present')
    await page.keyboard.press('Escape')
  } catch (e) { H.bump('exception: ' + (e && e.stack || e)) }
})().catch((e) => { H.bump('exception: ' + (e && e.stack || e)) }).finally(async () => {
  await H.closeAll()
  process.exit(H.fails() ? 1 : 0)
})
