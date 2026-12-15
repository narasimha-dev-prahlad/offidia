#!/usr/bin/env node
// Manipulation test runner. Node built-in modules only. Runs tests/*.test.js in headless Chromium and summarizes.
//
//   node tools/test.mjs                 Build check (node tools/build.mjs --check), then run all
//   node tools/test.mjs db- cross-trash   Only tests whose name contains this text (any match if several)
//   --jobs <n>      Concurrent tests (default: half CPU count, 2~6)
//   --timeout <sec>   Per-test time limit (default 300)
//   --list           List target test names only          --verbose   Also show passing assertion lines
//   --no-check       Skip build check (when editing src and running current offidia.html)
//
// Setup: playwright-core is not in repo. Install it in any folder outside repo and point to it.
//   mkdir ~/offidia-pw && cd ~/offidia-pw && npm init -y && npm i playwright-core
//   npx playwright-core install chromium            (if Chromium missing)
//   NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs
//     or OFFIDIA_PLAYWRIGHT=~/offidia-pw/node_modules/playwright-core node tools/test.mjs
//   To pick browser directly: OFFIDIA_CHROMIUM=<chrome or chrome-headless-shell executable>
//
// Behavior
// - Target is repo-root offidia.html (override with OFFIDIA_HTML). Tests copy it to OS temp folder to open, so original unchanged.
// - One test = one node process. Assertions are "ok   name" / "FAIL name" lines; counted here.
//   Failure = any FAIL line, nonzero exit, timeout, or zero assertions.
// - Full output lands in OS temp folder offidia-test-logs/<name>.log. Run one directly: node tests/<name>.test.js
// - Exit codes: 0 all pass, 1 failures, 2 usage error, 3 not ready (playwright-core · Chromium · offidia.html)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const testsDir = path.join(root, 'tests')
const opt = { jobs: Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2))), timeout: 300, list: false, verbose: false, check: true, filters: [] }
const args = process.argv.slice(2)
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  const num = () => { const n = Number(args[++i]); if (!(n > 0)) { console.error(`${a} needs a number greater than 0.`); process.exit(2) } return n }
  if (a === '--jobs') opt.jobs = Math.floor(num()) || 1
  else if (a === '--timeout') opt.timeout = num()
  else if (a === '--list') opt.list = true
  else if (a === '--verbose') opt.verbose = true
  else if (a === '--no-check') opt.check = false
  else if (a.startsWith('--')) { console.error(`Unknown option: ${a}`); process.exit(2) }
  else opt.filters.push(a.replace(/\.test\.js$/, '').replace(/^tests[\\/]/, ''))
}

const all = fs.readdirSync(testsDir).filter((f) => f.endsWith('.test.js')).sort()
const tests = all.filter((f) => !opt.filters.length || opt.filters.some((x) => f.includes(x)))
if (!tests.length) { console.error(`No matching tests: ${opt.filters.join(' ')}`); process.exit(2) }
if (opt.list) { for (const t of tests) console.log(t.replace(/\.test\.js$/, '')); process.exit(0) }

// ---- Readiness check ----
if (opt.check) {
  const r = spawnSync(process.execPath, [path.join(root, 'tools', 'build.mjs'), '--check'], { cwd: root, encoding: 'utf8', timeout: 120000 })
  process.stdout.write(r.stdout || ''); process.stderr.write(r.stderr || '')
  if (r.status !== 0) { console.error('Build check failed: rebundle with node tools/build.mjs, then run (use --no-check to run current file as-is).'); process.exit(1) }
}
{
  const r = spawnSync(process.execPath, [path.join(testsDir, 'lib', 'harness.js'), '--probe'], { cwd: root, encoding: 'utf8', timeout: 60000 })
  if (r.status !== 0) { console.error((r.stdout || '') + (r.stderr || '')); process.exit(3) }
}

// ---- Run ----
const logDir = path.join(os.tmpdir(), 'offidia-test-logs')
fs.mkdirSync(logDir, { recursive: true })
const OK = /^\s*ok\s/, FAIL = /^\s*FAIL\b/
function killTree(child) { // Kill only our spawned process and its children (browser), by PID
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', timeout: 15000 })
  else { try { process.kill(-child.pid, 'SIGKILL') } catch { try { child.kill('SIGKILL') } catch {} } }
}
function runOne(file) {
  return new Promise((resolve) => {
    const name = file.replace(/\.test\.js$/, ''), t0 = Date.now()
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-test-'))
    const child = spawn(process.execPath, [path.join(testsDir, file)], {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32',
      env: { ...process.env, OFFIDIA_TEST_DIR: tmpDir, OFFIDIA_TEST_TIMEOUT_MS: String(Math.max(5, opt.timeout - 10) * 1000) },
    })
    let out = '', timedOut = false
    child.stdout.on('data', (d) => { out += d }); child.stderr.on('data', (d) => { out += d })
    const timer = setTimeout(() => { timedOut = true; killTree(child) }, opt.timeout * 1000)
    child.on('close', (code) => {
      clearTimeout(timer)
      if (!process.env.OFFIDIA_KEEP_TMP) { try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }) } catch {} }
      fs.writeFileSync(path.join(logDir, name + '.log'), out)
      const lines = out.split(/\r?\n/)
      const pass = lines.filter((l) => OK.test(l)).length, failLines = lines.filter((l) => FAIL.test(l))
      let why = ''
      if (timedOut) why = `Timeout ${opt.timeout}s exceeded`
      else if (code === 3) why = 'Not ready'
      else if (!failLines.length && code !== 0) why = `Exit code ${code}`
      else if (!failLines.length && !pass) why = 'No assertions'
      resolve({ name, pass, fail: failLines.length, failLines, why, ok: !failLines.length && !why, sec: (Date.now() - t0) / 1000, tail: lines.filter((l) => l.trim()).slice(-12) })
    })
  })
}

const t0 = Date.now(), results = [], queue = [...tests]
console.log(`Tests: ${tests.length}, concurrent ${Math.min(opt.jobs, tests.length)}, timeout ${opt.timeout}s`)
await Promise.all(Array.from({ length: Math.min(opt.jobs, tests.length) }, async () => {
  for (let f; (f = queue.shift());) {
    const r = await runOne(f)
    results.push(r)
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(38)} ok ${String(r.pass).padStart(3)}  fail ${String(r.fail).padStart(2)}  ${r.sec.toFixed(1)}s${r.why ? '  (' + r.why + ')' : ''}`)
    if (opt.verbose) console.log(fs.readFileSync(path.join(logDir, r.name + '.log'), 'utf8').replace(/^/gm, '    '))
  }
}))

// ---- Summary ----
results.sort((a, b) => a.name.localeCompare(b.name))
const bad = results.filter((r) => !r.ok)
if (bad.length) {
  console.log('\nFailed tests')
  for (const r of bad) {
    console.log(`- ${r.name}${r.why ? ' (' + r.why + ')' : ''}`)
    for (const l of r.failLines.slice(0, 20)) console.log('    ' + l.trim().slice(0, 400))
    if (r.failLines.length > 20) console.log(`    … and ${r.failLines.length - 20} more`)
    if (!r.failLines.length) for (const l of r.tail) console.log('    | ' + l.slice(0, 300))
  }
}
const sum = (k) => results.reduce((n, r) => n + r[k], 0)
console.log(`\nTests: ${results.length}, ${results.length - bad.length} passed, ${bad.length} failed · assertions ${sum('pass') + sum('fail')}, ${sum('pass')} passed, ${sum('fail')} failed · ${((Date.now() - t0) / 1000).toFixed(1)}s`)
console.log(`Logs: ${logDir}`)
process.exit(bad.length ? 1 : 0)
