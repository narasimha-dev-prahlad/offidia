// Audio notes: stubbed getUserMedia + MediaRecorder. Covers menu placement, stop/cancel
// insert behaviour, WakeLock, IndexedDB crash recovery, embed-failure download fallback,
// and mic-denied. Native paths are covered by device pass, not here.
const H = require('./lib/harness'), { ok, eq } = H

function initStubs() {
  window.__tracks = []
  window.__recs = []
  window.__wl = { req: 0, rel: 0 }
  window.__dl = []
  class FakeMediaRecorder {
    constructor(stream, opts) {
      this.stream = stream
      this.mimeType = (opts && opts.mimeType) || 'audio/webm'
      this.state = 'inactive'
      window.__recs.push(this)
    }
    static isTypeSupported() { return true }
    start() { this.state = 'recording' }
    pause() { this.state = 'paused' }
    resume() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      if (this.ondataavailable) this.ondataavailable({ data: new Blob([new Uint8Array(window.__chunkBytes || 16)], { type: this.mimeType }) })
      if (this.onstop) this.onstop()
    }
  }
  window.MediaRecorder = FakeMediaRecorder
  const gum = () => {
    const t = { stopped: false, stop() { this.stopped = true } }
    window.__tracks.push(t)
    return Promise.resolve({ getTracks: () => window.__tracks.slice(-1) })
  }
  try { Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: gum }, configurable: true }) }
  catch { navigator.mediaDevices = { getUserMedia: gum } }
  const wl = { request: async () => { window.__wl.req++; return { release: async () => { window.__wl.rel++ } } } }
  try { Object.defineProperty(navigator, 'wakeLock', { value: wl, configurable: true }) }
  catch { navigator.wakeLock = wl }
  const origAnchorClick = HTMLAnchorElement.prototype.click
  HTMLAnchorElement.prototype.click = function () {
    if (this.download) { window.__dl.push(this.download); return }
    return origAnchorClick.call(this)
  }
}

;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', init: initStubs })
  const app = (src) => page.evaluate((s) => window.__ev(s), src)
  const startRec = () => app(`(openAudioRecorder(''), 'ok')`)
  const audioInfo = () => app(`(() => {
    const p = curPage()
    const list = p.blocks.filter((b) => b.type === 'audio')
    const a = list[list.length - 1]
    const i = a ? p.blocks.indexOf(a) : -1
    return {
      count: list.length,
      src: a ? a.src : '',
      name: a ? a.name : '',
      size: a ? a.size : 0,
      nextType: i >= 0 && p.blocks[i + 1] ? p.blocks[i + 1].type : '',
      assetStored: a && a.src.startsWith('asset:') ? !!S.doc.assets[a.src.slice(6)] : false,
    }
  })()`)

  // FR-1: menu item first in topbar ⋯ items; hidden on folders
  eq('menu first item is Record audio', await app(`pageToolItems(curPage(), true, document.body)[0].label`), 'Record audio')
  ok((await app(`pageToolItems(Object.assign({}, curPage(), {folder:true}), true, document.body).some((i) => i.label === 'Record audio')`)) === false, 'no Record audio on folder')

  // FR-10 recovery: chunk journaled to IndexedDB, tab reload, recovered via toast action
  await startRec()
  await page.waitForSelector('.ar-stop')
  ok(await page.evaluate(() => window.__wl.req >= 1), 'wake lock requested on record')
  await page.evaluate(() => {
    const r = window.__recs[window.__recs.length - 1]
    r.ondataavailable({ data: new Blob(['chunk-one'], { type: 'audio/webm' }) })
  })
  let meta = null
  for (let i = 0; i < 30 && !meta; i++) { meta = await app(`arIdbGet('meta','session')`); if (!meta) await page.waitForTimeout(100) }
  ok(!!(meta && meta.id), 'recording journaled to IndexedDB', meta)
  await page.reload()
  await page.waitForFunction(() => !!window.offidia)
  await page.waitForSelector('.toast .toast-act', { timeout: 20000 })
  await page.click('.toast .toast-act')
  await page.waitForTimeout(800)
  const aRec = await audioInfo()
  eq('recovered recording inserted one audio block', aRec.count, 1)
  ok(aRec.src.startsWith('asset:'), 'recovered audio embedded', aRec.src)

  // FR-2/3/5: record, pause/resume, stop inserts at end with transcript below; wake lock released
  await startRec()
  await page.waitForSelector('.ar-stop')
  ok(await page.evaluate(() => window.__recs.length >= 1 && window.__recs[0].state === 'recording'), 'recorder running')
  ok(/^\d{2}:\d{2}$/.test(await page.evaluate(() => document.querySelector('.ar-time').textContent)), 'timer renders mm:ss')
  await page.evaluate(() => document.querySelectorAll('.ar-btn')[0].click()) // Pause
  eq('pause works', await page.evaluate(() => window.__recs[0].state), 'paused')
  await page.evaluate(() => document.querySelectorAll('.ar-btn')[0].click()) // Resume
  eq('resume works', await page.evaluate(() => window.__recs[0].state), 'recording')
  await page.click('.ar-stop')
  await page.waitForFunction(() => !document.querySelector('.modal-back'))
  await page.waitForTimeout(150)
  const a1 = await audioInfo()
  eq('second audio block inserted', a1.count, 2)
  ok(a1.src.startsWith('asset:'), 'audio src is embedded asset', a1.src)
  ok(/20\d\d-\d\d-\d\d/.test(a1.name), 'filename carries date', a1.name)
  eq('blob size stored', a1.size, 16)
  eq('transcript paragraph below audio', a1.nextType, 'p')
  ok(a1.assetStored, 'asset bytes stored in doc')
  ok(await page.evaluate(() => window.__tracks.every((t) => t.stopped)), 'mic tracks stopped on stop')
  ok(await page.evaluate(() => window.__wl.rel >= 1), 'wake lock released on stop')

  // FR-7: download link rendered on the audio block
  eq('download link on audio block', await page.evaluate(() => document.querySelector('.md-dl')?.textContent || ''), 'Download')

  // FR-10 embed failure: oversize blob refuses embed and downloads instead of being dropped
  await page.evaluate(() => { window.__chunkBytes = 101 * 1024 * 1024 })
  await startRec()
  await page.waitForSelector('.ar-stop')
  await page.click('.ar-stop')
  await page.waitForFunction(() => !document.querySelector('.modal-back'))
  await page.waitForTimeout(300)
  await page.evaluate(() => { window.__chunkBytes = 16 })
  eq('embed failure inserts nothing', (await audioInfo()).count, 2)
  ok(await page.evaluate(() => window.__dl.length >= 1 && /webm$/.test(window.__dl[0])), 'embed failure downloads the blob', await page.evaluate(() => window.__dl[0] || ''))

  // FR-8 cancel: nothing inserted
  await startRec()
  await page.waitForSelector('.ar-stop')
  await page.click('.ar-cancel')
  await page.waitForFunction(() => !document.querySelector('.modal-back'))
  eq('cancel inserts nothing', (await audioInfo()).count, 2)

  // FR-8 mic denied: no modal, nothing inserted
  await page.evaluate(() => Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => Promise.reject(new Error('denied')) }, configurable: true }))
  await app(`openAudioRecorder('')`)
  await page.waitForTimeout(200)
  eq('mic denied opens no modal', await page.evaluate(() => !!document.querySelector('.modal-back')), false)
  eq('mic denied inserts nothing', (await audioInfo()).count, 2)

  ok(!errs.length, 'no page errors', errs[0] || '')
  console.log('audio-record done')
  process.exit(0)
})().catch((e) => { console.error(e); process.exit(1) })
