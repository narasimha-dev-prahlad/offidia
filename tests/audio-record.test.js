// Audio notes (FR-1..FR-8): stubbed getUserMedia + MediaRecorder. Stop inserts an
// audio block with a transcript paragraph below; cancel and mic-denied insert nothing.
const H = require('./lib/harness'), { ok, eq } = H

function initStubs() {
  window.__tracks = []
  window.__recs = []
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
      if (this.ondataavailable) this.ondataavailable({ data: new Blob(['fake-audio-bytes'], { type: this.mimeType }) })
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
}

;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', init: initStubs })
  const app = (src) => page.evaluate((s) => window.__ev(s), src)
  const audioInfo = () => app(`(() => {
    const p = curPage()
    const i = p.blocks.findIndex((b) => b.type === 'audio')
    const a = p.blocks[i]
    return {
      count: p.blocks.filter((b) => b.type === 'audio').length,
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

  // FR-2/FR-3: record, pause/resume, stop
  await app(`window.__arP = openAudioRecorder('')`)
  await page.waitForSelector('.ar-stop')
  ok(await page.evaluate(() => window.__recs.length >= 1 && window.__recs[0].state === 'recording'), 'recorder running')
  await page.evaluate(() => document.querySelectorAll('.ar-btn')[0].click()) // Pause
  eq('pause works', await page.evaluate(() => window.__recs[0].state), 'paused')
  await page.evaluate(() => document.querySelectorAll('.ar-btn')[0].click()) // Resume
  eq('resume works', await page.evaluate(() => window.__recs[0].state), 'recording')
  await page.click('.ar-stop')
  await page.waitForFunction(() => !document.querySelector('.modal-back'))
  await page.waitForTimeout(100)

  // FR-5/FR-6: audio block inserted, transcript paragraph below, asset stored
  const a1 = await audioInfo()
  eq('one audio block', a1.count, 1)
  ok(a1.src.startsWith('asset:'), 'audio src is embedded asset', a1.src)
  ok(a1.name.startsWith('Audio '), 'audio name', a1.name)
  eq('blob size stored', a1.size, 16)
  eq('transcript paragraph below audio', a1.nextType, 'p')
  ok(a1.assetStored, 'asset bytes stored in doc')
  ok(await page.evaluate(() => window.__tracks.every((t) => t.stopped)), 'mic tracks stopped on stop')

  // FR-7: download link rendered on the audio block
  eq('download link on audio block', await page.evaluate(() => document.querySelector('.md-dl')?.textContent || ''), 'Download')

  // FR-8 cancel: nothing inserted, tracks stopped
  await app(`window.__arP = openAudioRecorder('')`)
  await page.waitForSelector('.ar-stop')
  await page.click('.ar-cancel')
  await page.waitForFunction(() => !document.querySelector('.modal-back'))
  eq('cancel inserts nothing', (await audioInfo()).count, 1)

  // FR-8 mic denied: no modal, nothing inserted
  await page.evaluate(() => Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => Promise.reject(new Error('denied')) }, configurable: true }))
  await app(`openAudioRecorder('')`)
  await page.waitForTimeout(150)
  eq('mic denied opens no modal', await page.evaluate(() => !!document.querySelector('.modal-back')), false)
  eq('mic denied inserts nothing', (await audioInfo()).count, 1)

  ok(!errs.length, 'no page errors', errs[0] || '')
  console.log('audio-record done')
  process.exit(0)
})().catch((e) => { console.error(e); process.exit(1) })
