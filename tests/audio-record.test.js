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
      const data = window.__chunkBytes ? new Blob([new Uint8Array(window.__chunkBytes)], { type: this.mimeType }) : window.__fakeWav()
      if (this.ondataavailable) this.ondataavailable({ data })
      if (this.onstop) this.onstop()
    }
  }
  window.__fakeWav = () => {
    const sr = 8000, n = sr, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf)
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
    ws(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); ws(8, 'WAVEfmt '); v.setUint32(16, 16, true)
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true)
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); ws(36, 'data'); v.setUint32(40, n * 2, true)
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / sr * Math.PI * 2 * 220) * 12000), true)
    return new Blob([buf], { type: 'audio/wav' })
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
  const origFetch = window.fetch.bind(window)
  window.fetch = (u, o) => {
    if (String(u).includes('generativelanguage.googleapis.com')) return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'হ্যালো ওয়ার্ল্ড transcript' }] } }] }), { headers: { 'Content-Type': 'application/json' } }))
    return origFetch(u, o)
  }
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
      transcript: a ? a.transcript || '' : '',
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
    r.ondataavailable({ data: window.__fakeWav() })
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
  ok(a1.size > 1000, 'blob size stored', a1.size)
  eq('no transcript before transcribing', a1.transcript, '')
  ok(a1.assetStored, 'asset bytes stored in doc')
  ok(await page.evaluate(() => window.__tracks.every((t) => t.stopped)), 'mic tracks stopped on stop')
  ok(await page.evaluate(() => window.__wl.rel >= 1), 'wake lock released on stop')

  // FR-7 + custom player: download pill, play button, 56-bar seekable waveform
  ok((await page.evaluate(() => document.querySelector('.md-audio-dl')?.textContent || '')).includes('Download'), 'download button on audio block')
  eq('waveform bars rendered', await page.evaluate(() => document.querySelectorAll('.md-audio')[document.querySelectorAll('.md-audio').length - 1].querySelectorAll('.md-wave i').length), 56)
  ok(await page.evaluate(() => !!document.querySelector('.md-audio-play')), 'play button present')
  ok(await page.evaluate(() => !!document.querySelector('.md-audio-speed')), 'speed button present')

  // FR-12 Gemini transcription: stored on the audio block, rendered inside the player card
  await app(`lsSet('offidia:gemini-key', 'test-key')`)
  await app(`setMode('edit')`)
  await page.waitForTimeout(300)
  await page.evaluate(() => { const bs = document.querySelectorAll('.md-audio-transcribe'); bs[bs.length - 1].click() })
  let tr = ''
  for (let i = 0; i < 40 && !tr.includes('transcript'); i++) { tr = await app(`curPage().blocks.filter((x) => x.type === 'audio').pop().transcript || ''`); if (!tr) await page.waitForTimeout(150) }
  ok(tr.includes('হ্যালো'), 'Gemini transcript stored on audio block', tr)
  ok(await page.evaluate(() => { const els = document.querySelectorAll('.md-audio-ts-text'); return els[els.length - 1].textContent.includes('transcript') }), 'transcript rendered inside player card')
  ok((await app(`pageToMarkdown(curPage())`)).includes('হ্যালো'), 'markdown includes transcript')
  ok((await app(`blockPlain(curPage().blocks.filter((x) => x.type === 'audio').pop())`)).includes('transcript'), 'AI plain-text includes transcript')

  // FR-11/12/13 chain: model+key1 -> other+key1 -> resolved+key2 (429 advances); fetch rejection advances; slot-labelled error
  await app(`geminiSaveKeys(['k1', 'k2'])`)
  await app(`lsSet('offidia:transcribe-model', 'gemini-transcribe-1')`)
  await page.evaluate(() => {
    window.__gCalls = []
    window.__gMode = 'chain429'
    window.fetch = (u, o) => {
      const url = String(u)
      const model = (url.match(/\/models\/([^:]+):generateContent/) || [])[1] || ''
      const key = (o && o.headers && o.headers['x-goog-api-key']) || ''
      let mode = 'VERBATIM'
      try { mode = JSON.parse(o.body).generationConfig.audioTranscriptionConfig.mode } catch {}
      window.__gCalls.push({ model, key, mode })
      const n = window.__gCalls.length
      if (window.__gMode === 'chain429') {
        if (n <= 2) return Promise.resolve(new Response('quota', { status: 429 }))
        return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'chain transcript' }] } }] }), { headers: { 'Content-Type': 'application/json' } }))
      }
      if (window.__gMode === 'fetchReject') {
        if (n === 1) return Promise.reject(new TypeError('network down'))
        return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'after reject' }] } }] }), { headers: { 'Content-Type': 'application/json' } }))
      }
      return Promise.resolve(new Response('quota', { status: 429 }))
    }
  })
  const blob = () => page.evaluate(() => new Blob(['x'], { type: 'audio/webm' }))
  const chainText = await app(`geminiTranscribe(new Blob(['x'], { type: 'audio/webm' }), 10)`)
  eq('429 chain eventually succeeds', chainText, 'chain transcript')
  eq('429 chain order model/key', await page.evaluate(() => window.__gCalls.map((c) => c.model + '/' + c.key)), ['gemini-transcribe-1/k1', 'gemini-3.5-transcribe/k1', 'gemini-transcribe-1/k2'])
  eq('audio request carries VERBATIM config', (await page.evaluate(() => window.__gCalls[0].mode)), 'VERBATIM')
  await page.evaluate(() => { window.__gCalls = []; window.__gMode = 'fetchReject' })
  eq('fetch rejection advances chain', await app(`geminiTranscribe(new Blob(['x'], { type: 'audio/webm' }), 10)`), 'after reject')
  eq('fetch rejection tried other model same key', await page.evaluate(() => window.__gCalls.map((c) => c.model + '/' + c.key)), ['gemini-transcribe-1/k1', 'gemini-3.5-transcribe/k1'])
  await page.evaluate(() => { window.__gCalls = []; window.__gMode = 'all429' })
  await app(`lsSet('offidia:transcribe-model', 'gemini-3.5-transcribe')`)
  const chainErr = await app(`geminiTranscribe(new Blob(['x'], { type: 'audio/webm' }), 10).then(() => 'NO-ERROR', (e) => e.message)`)
  ok(/key 2: http-429/.test(chainErr), 'final audio error is slot-labelled', chainErr)
  eq('3.5 skipped over 3600s in live chain', await app(`geminiBatchChain('gemini-3.5-transcribe', 4000)`), ['gemini-transcribe-1'])
  await page.evaluate(() => { window.__gCalls = []; window.__gMode = 'fetchReject' })
  await app(`geminiTranscribe(new Blob(['x'], { type: 'audio/webm' }), 4000)`).catch(() => {})
  eq('duration>3600 first audio model is Transcribe 1', (await page.evaluate(() => window.__gCalls[0].model)), 'gemini-transcribe-1')
  await app(`lsSet('offidia:transcribe-model', null)`)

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
