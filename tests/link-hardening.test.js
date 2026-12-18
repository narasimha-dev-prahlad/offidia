// Dangerous-link hardening: hidden-character scheme tricks blocked, every legitimate shape kept byte-identical.
const H = require('./lib/harness'), { ok, fails } = H
;(async () => {
  const { browser, page, errs: errors } = await H.open({ kind: 'empty+hook', name: 'test.html', timeout: 30000, ignore: /ERR_NAME_NOT_RESOLVED|status of 404/ }) // Remote PDF iframe tries to load example.com in the sandbox-less test page
  await page.evaluate(() => { delete window.showSaveFilePicker })
  await page.waitForSelector('.page-title')
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  try {
    const cases = await ev(`[
      ['href-tab', safeHref('java\\tscript:alert(1)')],
      ['href-c0', safeHref('\\x01javascript:alert(1)')],
      ['href-mixed', safeHref('JaVa\\tsCrIpT:alert(1)')],
      ['href-nl', safeHref('java\\nscript:alert(1)')],
      ['href-https', safeHref('https://example.com/a b')],
      ['href-mailto', safeHref('mailto:a@b.com')],
      ['href-tel', safeHref('tel:+123')],
      ['href-anchor', safeHref('#p/x/b/y')],
      ['href-bare', safeHref('example.com/page')],
      ['href-relative', safeHref('docs/spec.pdf')],
      ['href-space', safeHref('a b.md')],
      ['href-data', safeHref('data:text/html,<script>x<\\/script>')],
      ['src-svg', safeSrc('data:image/svg+xml,<svg/>')],
      ['src-data-html', safeSrc('data:text/html,x')],
      ['src-asset', safeSrc('asset:file-1')],
      ['src-js', safeSrc('java\\tscript:x')],
      ['media-js', mediaSrc('javascript:alert(1)')],
      ['media-tab', mediaSrc('java\\tscript:alert(1)')],
      ['media-asset', mediaSrc('asset:file-1')],
      ['media-https', mediaSrc('https://example.com/x.pdf')],
      ['media-relative', mediaSrc('docs/x.pdf')],
      ['scheme', schemeOf('\\x02HTTPS://x')],
    ]`)
    const got = Object.fromEntries(cases)
    ok(got['href-tab'] === null && got['href-c0'] === null && got['href-mixed'] === null && got['href-nl'] === null, 'control-char javascript: blocked in safeHref', got)
    ok(got['href-https'] === 'https://example.com/a b' && got['href-mailto'] === 'mailto:a@b.com' && got['href-tel'] === 'tel:+123', 'legit schemes kept untouched', got)
    ok(got['href-anchor'] === '#p/x/b/y' && got['href-bare'] === 'https://example.com/page' && got['href-relative'] === 'docs/spec.pdf' && got['href-space'] === 'a b.md', 'anchors, bare domains, relative paths kept', got)
    ok(got['href-data'] === null, 'data: blocked in safeHref', got['href-data'])
    ok(got['src-svg'] === 'data:image/svg+xml,<svg/>' && got['src-data-html'] === '' && got['src-asset'] === 'asset:file-1' && got['src-js'] === '', 'safeSrc keeps images/asset, blocks the rest', got)
    ok(got['media-js'] === '' && got['media-tab'] === '' && got['media-asset'] === 'asset:file-1' && got['media-https'] === 'https://example.com/x.pdf' && got['media-relative'] === 'docs/x.pdf', 'mediaSrc matrix', got)
    ok(got['scheme'] === 'https', 'schemeOf strips controls for detection', got['scheme'])
    // Stored bookmark thumb with a script scheme must not survive normalization; asset thumb kept
    await ev(`window.offidia.loadDoc({ format: 'offidia/notes', version: 1, title: 'T', home: 'p1', pages: [{ id: 'p1', title: 'T', icon: '', parent: null, blocks: [
      { id: 'bm1', type: 'bookmark', url: 'https://ok.example', thumb: 'javascript:alert(1)' },
      { id: 'bm2', type: 'bookmark', url: 'https://ok.example', thumb: 'asset:img-1' },
      { id: 'pd1', type: 'pdf', src: 'https://example.com/x.pdf', name: 'x.pdf' },
    ] }] })`)
    await page.waitForTimeout(150)
    const thumbs = await ev(`window.offidia.doc().pages[0].blocks.map((b) => b.thumb || '')`)
    ok(thumbs[0] === '' && thumbs[1] === 'asset:img-1', 'bookmark thumb: script scheme dropped, asset kept', thumbs)
    const sb = await page.evaluate(() => { const f = document.querySelector('.md-frame iframe'); return f && f.getAttribute('sandbox') })
    ok(sb && sb.includes('allow-same-origin') && !sb.includes('allow-top-navigation'), 'remote PDF iframe sandboxed without top-navigation', sb)
  } catch (e) { console.log('EXC ' + e.stack) }
  ok(!errors.length, 'no console errors', errors)
  await browser.close()
  console.log(fails() ? 'FAILS ' + fails() : 'ALL OK'); process.exit(fails() ? 1 : 0)
})()
