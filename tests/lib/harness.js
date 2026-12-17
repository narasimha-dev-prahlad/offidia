// Shared setup for interaction tests. tests/*.test.js require('./lib/harness') at the top.
//
// - Target: the built offidia.html at the repo root (override with OFFIDIA_HTML). The original is only read,
//   each test creates its own folder in the OS temp folder and opens a copy inside it. Screenshots and downloaded files also go there and are deleted at the end
//   (kept if OFFIDIA_KEEP_TMP=1).
// - playwright-core is not in the repo. Point to it with NODE_PATH (…/node_modules) or OFFIDIA_PLAYWRIGHT (the playwright-core folder or
//   the node_modules folder containing it). For the browser, use OFFIDIA_CHROMIUM (executable), otherwise playwright's
//   downloaded Chromium (headless shell preferred).
// - Assertions print one per line as "ok   name" / "FAIL name :: value". The runner (tools/test.mjs) counts these lines.
//   If there is any FAIL, the exit code is nonzero.
'use strict'
const fs = require('fs'), os = require('os'), path = require('path')

const ROOT = path.resolve(__dirname, '..', '..')
const TARGET = path.resolve(process.env.OFFIDIA_HTML || path.join(ROOT, 'offidia.html'))
const FIXTURES = path.join(__dirname, '..', 'fixtures')

const GUIDE = [
  'playwright-core not found. Install it in any folder outside the repository and tell me the location.',
  '  mkdir ~/offidia-pw && cd ~/offidia-pw && npm init -y && npm i playwright-core',
  '  npx playwright-core install chromium        (Chromium when this is not yet available)',
  '  NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs',
  '    or OFFIDIA_PLAYWRIGHT=~/offidia-pw/node_modules/playwright-core',
  '  To use an existing Chromium/Chrome, OFFIDIA_CHROMIUM=<executable path>',
].join('\n')

// ---- Locating playwright-core · browser ----
function findPlaywright() {
  const tries = []
  const env = process.env.OFFIDIA_PLAYWRIGHT
  if (env) { tries.push(env, path.join(env, 'playwright-core'), path.join(env, 'node_modules', 'playwright-core')) }
  tries.push('playwright-core', 'playwright')
  for (const t of tries) { try { const m = require(t); if (m && m.chromium) return m } catch {} }
  return null
}
function findChromium(pw) {
  const env = process.env.OFFIDIA_CHROMIUM || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  if (env) return fs.existsSync(env) ? env : null
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright'),
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright'), path.join(os.homedir(), '.cache', 'ms-playwright'), path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')].filter(Boolean)
  const names = ['chrome-headless-shell.exe', 'chrome-headless-shell', 'headless_shell', 'chrome.exe', 'chrome', 'Chromium']
  const walk = (dir, depth) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }) } catch { return null }
    for (const n of names) if (list.some((e) => e.isFile() && e.name === n)) return path.join(dir, n)
    if (depth > 0) for (const e of list) if (e.isDirectory()) { const r = walk(path.join(dir, e.name), depth - 1); if (r) return r }
    return null
  }
  for (const r of roots) {
    let dirs; try { dirs = fs.readdirSync(r) } catch { continue }
    const rank = (d) => (d.startsWith('chromium_headless_shell-') ? 0 : d.startsWith('chromium-') ? 1 : 9)
    for (const d of dirs.filter((d) => rank(d) < 9).sort((a, b) => rank(a) - rank(b) || b.localeCompare(a, undefined, { numeric: true }))) {
      const hit = walk(path.join(r, d), 5); if (hit) return hit
    }
  }
  try { const p = pw.chromium.executablePath(); if (p && fs.existsSync(p)) return p } catch {}
  return null
}
function probe() {
  const pw = findPlaywright()
  if (!pw) return { ok: false, msg: GUIDE }
  const exe = findChromium(pw)
  if (!exe) return { ok: false, msg: 'Chromium Executable File not found. Run `npx playwright-core install chromium` or give the path via OFFIDIA_CHROMIUM.' }
  if (!fs.existsSync(TARGET)) return { ok: false, msg: `Target File does not exist: ${TARGET}\n  node tools/build.mjs Zip it first.` }
  return { ok: true, pw, exe }
}
if (require.main === module) { // node tests/lib/harness.js --probe : when the runner asks for readiness
  const r = probe()
  console.log(r.ok ? `playwright-core ok\nchromium ${r.exe}\ntarget ${TARGET}` : r.msg)
  process.exit(r.ok ? 0 : 3)
}
const env = probe()
if (!env.ok) { console.log(env.msg); process.exit(3) }

// ---- Temp folder and copy ----
const dir = process.env.OFFIDIA_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-test-')) // if the runner chose the folder, use it (the runner deletes it even after a forced kill)
fs.mkdirSync(dir, { recursive: true })
const tmp = (...name) => path.join(dir, ...name)
process.chdir(dir) // so screenshots etc. written with relative paths also land in the temp folder
const url = (file) => 'file:///' + (path.isAbsolute(file) ? file : tmp(file)).replace(/\\/g, '/')
const fixture = (...name) => path.join(FIXTURES, ...name)
const DOC_OPEN = 'id="offidia-doc">', BOOT = 'boot()\n})();'
// Return the target html text, modified. empty: clear the document blocks (app starts with an empty document). hook: evaluates expressions in app scope
// plants window.__ev / window.__x (for tests calling internal functions directly).
function targetHtml({ empty = false, hook = false } = {}) {
  let s = fs.readFileSync(TARGET, 'utf8')
  if (empty) {
    const i = s.indexOf(DOC_OPEN); if (i < 0) throw new Error('offidia-doc Block not found')
    const a = i + DOC_OPEN.length, b = s.indexOf('</script>', a)
    s = s.slice(0, a) + '\n' + s.slice(b)
  }
  if (hook) {
    const bv = s.lastIndexOf('void ' + BOOT) // also covers 'void boot()': searching only for 'boot()' would insert after 'void' and break syntax
    const j = bv > -1 ? bv : s.lastIndexOf(BOOT); if (j < 0) throw new Error('boot() Position not found')
    s = s.slice(0, j) + 'window.__ev = window.__x = (s) => eval(s)\n' + s.slice(j)
  }
  return s
}
// Create a copy in the temp folder. kind: 'full' | 'empty' | 'full+hook' | 'empty+hook'. Returns the copy path.
function copy(name = 'offidia.html', kind = 'full') {
  const p = tmp(name)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  if (kind === 'full') fs.copyFileSync(TARGET, p)
  else fs.writeFileSync(p, targetHtml({ empty: kind.startsWith('empty'), hook: kind.endsWith('+hook') }))
  return p
}
const prep = (map) => { for (const [name, kind] of Object.entries(map)) copy(name, kind) }

// ---- Browser ----
const browsers = []
// Interaction tests run with 'reduce motion': app enter/exit motion leaves only opacity, so assertions measuring position or clicking immediately do not
// catch mid-animation. motion.test.js checks motion itself with it on.
// With OFFIDIA_MOTION=full, run all tests with motion on (to see whether new animation breaks behavior).
const MOTION = process.env.OFFIDIA_MOTION === 'full' ? 'no-preference' : 'reduce'
const chromium = {
  // Ignore any executablePath passed by the test; use the Chromium found
  async launch(opts = {}) {
    const b = await env.pw.chromium.launch({ headless: true, ...opts, executablePath: env.exe })
    const ctx = b.newContext.bind(b), pg = b.newPage.bind(b)
    // Screen language follows the browser language, so pin it to Korean (assertions look for Korean strings). Pass locale to check another language.
    b.newContext = (o = {}) => ctx({ reducedMotion: MOTION, locale: 'ko-KR', ...o })
    b.newPage = (o = {}) => pg({ reducedMotion: MOTION, locale: 'ko-KR', ...o })
    // On Windows, after Chrome exits, Playwright can stall deleting the temp profile folder (files inside are 'pending deletion')
    // and stay locked. The browser has already ended, so closing does not wait long.
    const close = b.close.bind(b)
    b.close = (o) => Promise.race([close(o), new Promise((r) => setTimeout(r, 8000).unref())])
    browsers.push(b)
    return b
  },
}
// Prevent the file picker when entering edit mode (fall back to download-save)
const noPicker = () => { delete window.showOpenFilePicker; try { delete Window.prototype.showOpenFilePicker } catch {} }
// Collect console and page errors. Strings matching ignore are dropped (e.g. external resources failing offline).
function watchErrors(page, { ignore = /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND/ } = {}) {
  const errs = []
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')))
  page.on('console', (m) => { if (m.type() === 'error' && !(ignore && ignore.test(m.text()))) errs.push('console: ' + m.text()) })
  return errs
}
// Common set: browser + context (file picker removed) + page (error collection) → open copy
async function open({ kind = 'full', name = 'offidia.html', hash = '', viewport = { width: 1300, height: 900 }, colorScheme = 'light', timeout = 8000, edit = false, ignore, init } = {}) {
  const file = copy(name, kind)
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport, colorScheme })
  await ctx.addInitScript(noPicker)
  if (init) await ctx.addInitScript(init) // Caller stub (e.g. speechSynthesis) before app code runs
  const page = await ctx.newPage(); page.setDefaultTimeout(timeout)
  const errs = watchErrors(page, ignore === undefined ? undefined : { ignore })
  await page.goto(url(file) + hash)
  await page.waitForFunction(() => !!window.offidia)
  if (edit) { await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing') }
  return { browser, ctx, page, errs, file }
}

// ---- Assertions ----
let passed = 0, failed = 0
const show = (x) => { let s; try { s = JSON.stringify(x === undefined ? null : x) } catch { s = String(x) } return s.length > 1500 ? s.slice(0, 1500) + '…' : s }
const line = (good, name, tail) => { if (good) passed++; else failed++; console.log((good ? 'ok   ' : 'FAIL ') + name + (good || tail === undefined ? '' : tail)) }
const ok = (cond, name, extra) => line(!!cond, name, extra === undefined ? undefined : ' :: ' + show(extra))   // ok(condition, name, value shown on failure)
const check = (name, cond, extra) => ok(cond, name, extra === '' ? undefined : extra)                           // check(name, condition, value)
const eq = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); line(g === w, name, ` got ${show(got)} want ${show(want)}`) } // whether equal as JSON
// Return the context around where two strings first differ (shown as the failure value). null if equal
const diff = (a, b, span = 160) => { a = String(a); b = String(b); if (a === b) return null; let k = 0; while (k < a.length && a[k] === b[k]) k++; return { at: k, a: a.slice(Math.max(0, k - 60), k + span), b: b.slice(Math.max(0, k - 60), k + span) } }
const bump = (msg) => { failed++; if (msg) console.log('FAIL ' + msg) }
const fails = () => failed
// Copy lines returned by a test run in the page ("ok …" / "FAIL …") into assertions
function report(text) {
  for (const l of String(text).split('\n')) {
    if (/^ok\b/.test(l)) { passed++; console.log(l) } else if (/^(FAIL|EXC|EVALFAIL)\b/.test(l)) { failed++; console.log(l.startsWith('FAIL') ? l : 'FAIL ' + l) } else if (l.trim()) console.log(l)
  }
}
// Run expressions from tests/inpage/ (evaluated in app scope, returning result text) in order on one page
async function runInPage(files, { kind = 'empty+hook', viewport = { width: 1300, height: 900 }, timeout = 8000 } = {}) {
  const T = await open({ kind, viewport, timeout })
  T.page.on('popup', (p) => p.close().catch(() => {}))
  await T.page.waitForTimeout(300)
  for (const f of files) {
    console.log('== ' + f)
    let out
    try { out = await T.page.evaluate(fs.readFileSync(path.join(__dirname, '..', 'inpage', f), 'utf8')) } catch (e) { out = 'EVALFAIL ' + f + ' ' + e.message }
    report(out)
  }
  ok(!T.errs.length, 'no console errors', T.errs.slice(0, 10))
  await T.browser.close()
}

// ---- Closing ----
async function closeAll() { await Promise.all(browsers.splice(0).map((b) => Promise.race([b.close().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]))) }
const LIMIT = +process.env.OFFIDIA_TEST_TIMEOUT_MS || 280000
setTimeout(async () => { bump(`hard timeout (${Math.round(LIMIT / 1000)}s)`); await closeAll(); process.exit(2) }, LIMIT).unref()
process.on('unhandledRejection', async (e) => { bump('unhandled rejection: ' + String((e && e.stack) || e).slice(0, 1500)); await closeAll(); process.exit(1) })
process.on('exit', (code) => {
  console.log(`# pass=${passed} fail=${failed}`)
  if (failed && !code) process.exitCode = 1
  try { process.chdir(os.tmpdir()) } catch {}
  if (!process.env.OFFIDIA_KEEP_TMP) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch {} }
})

module.exports = { ROOT, TARGET, dir, tmp, url, fixture, targetHtml, copy, prep, chromium, noPicker, watchErrors, open, ok, check, eq, diff, bump, fails, report, runInPage, closeAll }
