// File format of a large document (core-fileformat.js): assets beyond DOC_LIMIT.inline each go into an asset block right after the document block,
// and saving joins the pieces as a Blob (never merged into one string). Large files are read in pieces (readDocFile). Small documents are as before.
// Here the limit is lowered to check with small images: writing · reopening · piece reading · external change · conflict · temporary copy · download · update · import · build preservation.
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process')
const H = require('./lib/harness'), { ok, eq } = H

const TAG = '<script type="application/offidia' + '+asset"'
const count = (s, sub) => s.split(sub).length - 1
// Different PNGs (4x4, color only) — as data URLs
function png(r, g, b) {
  const zlib = require('zlib')
  const crc = (buf) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } let x = 0xffffffff; for (const v of buf) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(4, 0); ihdr.writeUInt32BE(4, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc(4 * (1 + 4 * 3)); for (let y = 0; y < 4; y++) { raw[y * 13] = 0; for (let x = 0; x < 4; x++) raw.set([r, g, b], y * 13 + 1 + x * 3) }
  const buf = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
  return 'data:image/png;base64,' + buf.toString('base64')
}
const IMGS = { 'img-red': png(255, 0, 0), 'img-green': png(0, 200, 0), 'img-blue': png(0, 0, 255) }
// A data URL keeping "<" as-is (not base64): must be written as %3C in the asset block
const SVG = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="6" height="6"><rect width="6" height="6" fill="orange"/></svg>'

// App scope: a fake file handle (keeps Blobs as-is), put an image in the document
const SETUP = `window.__mkFile = (name, data, mod = 1000) => {
  const st = { data: data instanceof Blob ? data : new Blob([data]), mod, writes: 0, kinds: [] }
  const handle = { kind: 'file', name, queryPermission: async () => 'granted', requestPermission: async () => 'granted',
    getFile: async () => new File([st.data], name, { lastModified: st.mod }),
    createWritable: async () => { const parts = []; return { write: async (d) => { st.kinds.push(d instanceof Blob ? 'blob' : typeof d); parts.push(d) }, close: async () => { st.data = new Blob(parts); st.mod += 1000; st.writes++ }, abort: async () => {} } } }
  window.__st = st
  return handle
}
window.__text = () => window.__st.data.text()
window.__putImages = (imgs, svg) => {
  checkpoint()
  const home = pageById(S.doc.home)
  for (const [k, v] of Object.entries(imgs)) { S.doc.assets[k] = v; home.blocks.push(newBlock('image', { src: 'asset:' + k, caption: k })) }
  if (svg) { S.doc.assets['img-svg'] = svg; home.blocks.push(newBlock('image', { src: 'asset:img-svg' })) }
  touched(); renderAll()
}
'ready'`

;(async () => {
  const T = await H.open({ kind: 'empty+hook', edit: true })
  const { page } = T
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  await ev(SETUP)

  // ---- 1. Small document: one document JSON as before ----
  await page.evaluate(([imgs]) => window.__putImages(imgs), [IMGS])
  const small = await page.evaluate(() => window.offidia.serialize())
  ok(!small.includes(TAG) && /"assets": \{/.test(small), 'small: assets stay inside the document JSON (no asset blocks)')

  // ---- 2. Large document: in asset blocks, written as Blobs ----
  await ev('DOC_LIMIT.inline = 100') // four small images (hundreds of chars together) also become a large document
  await page.evaluate(([svg]) => window.__putImages({}, svg), [SVG])
  eq('big: attached to a fake file', await ev(`adopt(__mkFile('big.html', pristineShell()), false)`), true)
  await ev('flush()')
  await page.waitForFunction(() => window.__ev('__st.writes > 0 && !dirty()'))
  const big = await ev('__text()')
  eq('big: written as one Blob', await ev('__st.kinds'), ['blob'])
  const keys = ['img-red', 'img-green', 'img-blue', 'img-svg']
  eq('big: one asset block per asset', count(big, TAG), 4)
  const body = await ev(`extractDocBlock(${JSON.stringify(big)})`)
  ok(body && !/"assets"/.test(body) && JSON.parse(body.replace(/\\u003c/g, '<')).pages.length > 0, 'big: the document block has no "assets" and is valid JSON')
  const docEnd = big.indexOf('</script>', big.indexOf('id="offidia-doc"'))
  ok(big.slice(docEnd + 9).startsWith('\n' + TAG), 'big: asset blocks come right after the document block')
  const svgBlock = big.slice(big.indexOf('data-key="img-svg">'), big.indexOf('</script>', big.indexOf('data-key="img-svg">')))
  ok(svgBlock.includes('%3Csvg') && !svgBlock.slice(1).includes('<'), 'big: "<" inside an asset is written as %3C', svgBlock.slice(0, 120))
  eq('big: the remembered shell has an empty document block and no asset blocks', await ev(`[extractDocBlock(F.shell), F.shell.includes(${JSON.stringify(TAG)})]`), ['', false])
  ok(await ev(`docSizeExact() === docText(S.doc, true).length + docAssetTotal(S.doc) && docAssetTotal(S.doc) > 100`), 'big: size = document text + assets, measured without one big string')
  const written = await ev(`sameAssets(F.lastAssets, Object.fromEntries(${JSON.stringify(keys)}.map((k) => [k, S.doc.assets[k]])))`)
  ok(written, 'big: remembers the asset blocks it wrote')

  // ---- 3. Reopening: read one by one from the DOM and detach ----
  const file2 = H.tmp('reopen.html')
  fs.writeFileSync(file2, big)
  const P2 = await T.browser.newPage()
  const errs2 = H.watchErrors(P2)
  await P2.goto(H.url(file2))
  await P2.waitForFunction(() => !!window.offidia)
  const re = await P2.evaluate((ks) => { const d = window.offidia.doc(); return { keys: ks.filter((k) => !!d.assets[k]), left: document.querySelectorAll('script[type="application/offidia+asset"]').length } }, keys)
  eq('reopen: every asset is back, the blocks are gone from the DOM', re, { keys, left: 0 })
  eq('reopen: the image data is identical', await P2.evaluate((imgs) => Object.keys(imgs).every((k) => window.offidia.doc().assets[k] === imgs[k]), IMGS), true)
  const shown = () => P2.evaluate((ks) => { const d = window.offidia.doc(); return ks.filter((k) => [...document.querySelectorAll('.page img')].some((i) => i.src === d.assets[k] && i.complete && i.naturalWidth > 0)).length }, keys)
  await P2.waitForFunction(async () => true).then(() => P2.waitForTimeout(300))
  eq('reopen: all four images render (svg too)', await shown(), 4)
  await P2.evaluate(() => window.__ev('DOC_LIMIT.inline = 100')) // also write as a large document on this page (with the lowered limit)
  const again = await P2.evaluate(() => window.offidia.serialize()) // without a handle: the duplicated shell at boot
  eq('reopen: saving without a handle writes each asset block once', count(again, TAG), 4)
  ok(again === big, 'reopen: … and the same bytes as the file it came from', H.diff(again, big))
  ok(!errs2.length, 'reopen: no console errors', errs2)
  await P2.close()

  // ---- 4. Piece reading: scan a large file as bytes (marks · Hangul · CRLF across piece boundaries) ----
  const scan = await page.evaluate(async (html) => window.__ev(`(async (html) => {
    const want = splitDocHtml(html), out = []
    const crlf = html.replace(/\\n/g, '\\r\\n'), wantC = splitDocHtml(crlf)
    DOC_READ.whole = 100
    for (const chunk of [64, 97, 1000, 7919]) {
      DOC_READ.chunk = chunk
      const a = await readDocFile(new Blob([html])), c = await readDocFile(new Blob([crlf]))
      out.push(a.body === want.body && JSON.stringify(a.assets) === JSON.stringify(want.assets) && a.shell === want.shell
        && c.body === wantC.body && JSON.stringify(c.assets) === JSON.stringify(wantC.assets) && c.shell === wantC.shell)
    }
    const noAssets = await readDocFile(new Blob([html]), { assets: false })
    const plain = await readDocFile(new Blob(['<html><body>' + 'x'.repeat(500) + '</body></html>']))
    DOC_READ.whole = 64e6; DOC_READ.chunk = 16 << 20
    return { out, keys: Object.keys(want.assets).sort(), noAssets: [noAssets.body === want.body, Object.keys(noAssets.assets).length], plain: plain.body }
  })`)(html), big.replace('"title": "', '"title": "Korean Title '))
  eq('scan: chunked reading matches reading as one string (LF and CRLF, several chunk sizes)', scan.out, [true, true, true, true])
  eq('scan: finds every asset', scan.keys, keys.slice().sort())
  eq('scan: assets:false skips the asset blocks', scan.noAssets, [true, 0])
  eq('scan: a plain HTML file has no document block', scan.plain, null)

  // ---- 5. External change: detected and loaded by piece reading ----
  await ev('DOC_READ.whole = 100; DOC_READ.chunk = 4096')
  const purple = png(128, 0, 128)
  await page.evaluate(async ([p]) => { const t = await window.__ev('__text()'); window.__ev('__st').data = new Blob([t.replace(/data-key="img-red">[^<]*/, 'data-key="img-red">' + p)]); window.__ev('__st').mod += 1000 }, [purple])
  await page.waitForFunction((p) => window.__ev('S.doc.assets["img-red"]') === p, purple, { timeout: 8000 }).catch(() => {})
  eq('external: an asset block changed on disk is loaded', await ev('S.doc.assets["img-red"] === ' + JSON.stringify(purple)), true)
  ok(/Loaded changes from the file/.test(await page.textContent('.toast')), 'external: toast says it was loaded')
  await page.evaluate(async () => { const t = await window.__ev('__text()'); window.__ev('__st').data = new Blob([t.replace(/"title": "[^"]*"/, '"title": "EXT-TITLE"')]); window.__ev('__st').mod += 1000 })
  await page.waitForFunction(() => window.__ev('S.doc.title') === 'EXT-TITLE', null, { timeout: 8000 }).catch(() => {})
  eq('external: a document-only edit keeps every asset', await ev(`[S.doc.title, ${JSON.stringify(keys)}.every((k) => !!S.doc.assets[k])]`), ['EXT-TITLE', true])
  await page.evaluate(async () => { const t = await window.__ev('__text()'); window.__ev('__st').data = new Blob([t.replace('</head>', '<!-- NEW-CODE --></head>')]); window.__ev('__st').mod += 1000 })
  await page.waitForFunction(() => window.__ev('F.shell').includes('NEW-CODE'), null, { timeout: 8000 }).catch(() => {})
  ok(await ev(`F.shell.includes('NEW-CODE') && !F.shell.includes(${JSON.stringify(TAG)})`), 'external: an app-code change is taken as the new shell (no asset blocks in it)')
  ok(/app code in the file has changed/.test(await page.textContent('.toast')), 'external: toast says the app code changed')

  // ---- 6. Conflict: changes here too → ask; picking the file side uses its assets ----
  const teal = png(0, 128, 128)
  await ev(`commit(() => { pageById(S.doc.home).title = 'LOCAL-EDIT' }); clearTimeout(F.timer)`) // a change not saved yet
  await page.evaluate(async ([p]) => { const t = await window.__ev('__text()'); window.__ev('__st').data = new Blob([t.replace(/data-key="img-green">[^<]*/, 'data-key="img-green">' + p)]); window.__ev('__st').mod += 1000 }, [teal])
  await page.waitForFunction(() => window.__ev('!!F.conflict'), null, { timeout: 8000 }).catch(() => {})
  eq('conflict: both changed → asks', await ev('F.conflict && F.conflict.kind'), 'both')
  await ev(`resolveConflict('disk')`)
  eq('conflict: taking the file loads its asset', await ev(`[!!F.conflict, S.doc.assets['img-green'] === ${JSON.stringify(teal)}]`), [false, true])
  await ev('DOC_READ.whole = 64e6; DOC_READ.chunk = 16 << 20')

  // ---- 7. Temporary copy: a large document keeps text only; on recovery, assets come from the file ----
  await ev('disconnect(false)')
  await ev(`commit(() => { pageById(S.doc.home).title = 'DRAFT-TITLE' })`)
  await ev('draftPut()')
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem(window.__ev('draftKey()'))))
  ok(draft && /DRAFT-TITLE/.test(draft.body) && !/"assets"/.test(draft.body), 'draft: a big document keeps only the text')
  await ev(`commit(() => { pageById(S.doc.home).title = 'OTHER' })`)
  ok(await ev('checkDraft()'), 'draft: the restore banner shows')
  await page.click('.banner button.primary')
  eq('draft: restoring keeps the assets', await ev(`[pageById(S.doc.home).title, ${JSON.stringify(keys)}.every((k) => !!S.doc.assets[k])]`), ['DRAFT-TITLE', true])

  // ---- 8. Download · update to the new app: asset blocks go along ----
  await ev('window.__dl = null; downloadHtml = (d) => { window.__dl = d }')
  await ev('downloadCopy()')
  const dl = await page.evaluate(async () => { const d = window.__ev('__dl'); return { blob: d instanceof Blob, text: d instanceof Blob ? await d.text() : d } })
  ok(dl.blob && count(dl.text, TAG) === 4 && /DRAFT-TITLE/.test(dl.text), 'download: a Blob with the asset blocks')
  eq('update: connected again', await ev(`adopt(__mkFile('big.html', pristineShell()), false, false, false)`), true)
  await ev('flush()')
  const newApp = await ev(`(() => { const s = pristineShell(), l = locateDocBlock(s); return s.slice(0, l.start) + '\\n{"format":"offidia/notes","version":1,"docId":"demo","title":"Demo","home":"p","pages":[{"id":"p","title":"Demo","blocks":[]}]}\\n' + s.slice(l.end).replace('</head>', '<!-- NEW-APP --></head>') })()`)
  await page.evaluate((h) => window.__ev('updWrite')(h), newApp)
  const upd = await ev('__text()')
  ok(upd.includes('NEW-APP') && count(upd, TAG) === 4 && !upd.includes('"docId":"demo"') && /DRAFT-TITLE/.test(upd), 'update: the new app holds this document and its asset blocks')
  ok(await ev(`F.shell.includes('NEW-APP') && extractDocBlock(F.shell) === ''`), 'update: the new shell is remembered (empty document block)')

  // ---- 9. Import from another offidia document: large-format files too, with their assets ----
  const P3 = await T.ctx.newPage() // with no File Select window, edit mode turns on without asking
  const file3 = H.copy('import-into.html', 'empty+hook')
  await P3.goto(H.url(file3))
  await P3.waitForFunction(() => !!window.offidia)
  await P3.evaluate(() => { window.offidia.setMode('edit'); window.__ev('DOC_READ.whole = 100; DOC_READ.chunk = 333') })
  const imp = await P3.evaluate(async (html) => {
    const t = setInterval(() => { const b = [...document.querySelectorAll('.modal .acts button')].find((x) => x.textContent === 'OK'); if (b) b.click() }, 50) // OK before inserting
    const r = await window.offidia.importOffidia(new File([html], 'big.html'), {}).finally(() => clearInterval(t))
    const d = window.offidia.doc(), vals = Object.values(d.assets)
    return { ok: !!r, n: vals.length, svg: vals.some((v) => v.startsWith('data:image/svg+xml,%3Csvg')), png: vals.filter((v) => v.startsWith('data:image/png')).length }
  }, upd)
  eq('import: pages and assets of a big-format file come along', imp, { ok: true, n: 4, svg: true, png: 3 })
  await P3.close()

  // ---- 10. Build --keep-doc: asset blocks are kept byte for byte ----
  const dirB = H.tmp('keep')
  fs.mkdirSync(dirB, { recursive: true })
  const outB = path.join(dirB, 'kept.html')
  const marked = upd.replace('</head>', '<!-- OLD-CODE --></head>')
  fs.writeFileSync(outB, marked)
  const r = spawnSync(process.execPath, [path.join(H.ROOT, 'tools', 'build.mjs'), '--keep-doc', '--out', outB], { encoding: 'utf8' })
  const kept = fs.readFileSync(outB, 'utf8')
  const blocks = (s) => { const a = s.indexOf(TAG), b = s.lastIndexOf('</script>', s.indexOf('<style>')); return s.slice(a, b) }
  ok(r.status === 0, 'build: --keep-doc succeeds', (r.stdout || '') + (r.stderr || ''))
  ok(!kept.includes('OLD-CODE') && !kept.includes('NEW-APP'), 'build: the app is rebuilt from src')
  ok(count(kept, TAG) === 4 && blocks(kept) === blocks(marked), 'build: the asset blocks are kept byte for byte')
  ok(/DRAFT-TITLE/.test(kept) && /<title>[^<]*<\/title>/.exec(kept)[0] === /<title>[^<]*<\/title>/.exec(marked)[0], 'build: the document and title are kept')
  const P4 = await T.browser.newPage()
  await P4.goto(H.url(outB))
  await P4.waitForFunction(() => !!window.offidia)
  eq('build: the kept file opens with all its assets', await P4.evaluate((ks) => ks.filter((k) => !!window.offidia.doc().assets[k]).length, keys), 4)
  await P4.close()

  // ---- 11. Server writing sends Blobs as-is ----
  const dav = await page.evaluate(() => window.__ev(`(async () => {
    const real = window.fetch, seen = []
    window.fetch = async (u, o = {}) => { seen.push({ method: o.method, blob: o.body instanceof Blob }); return new Response(o.method === 'GET' ? new Blob(['<html>x</html>']) : '', { status: o.method === 'PUT' ? 201 : 200, headers: { etag: '"e1"' } }) }
    try {
      const w = await davWrite(new Blob(['0123456789']), null)
      const r = await davRead(null, 'blob')
      return { seen, size: w.size, read: r.text instanceof Blob, len: utf8Len(new Blob(['abc'])) }
    } finally { window.fetch = real }
  })()`))
  eq('dav: PUT sends the Blob, size from the Blob, read as Blob', dav, { seen: [{ method: 'PUT', blob: true }, { method: 'GET', blob: false }], size: 10, read: true, len: 3 })


  ok(!T.errs.length, 'no console errors', T.errs)
  await H.closeAll()
  process.exit(H.fails() ? 1 : 0)
})().catch(async (e) => { console.log('FAIL exception: ' + (e && e.stack || e)); await H.closeAll(); process.exit(1) })
