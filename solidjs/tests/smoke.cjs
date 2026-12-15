// Smoke test: needs a running preview (`bun run build && bunx vite preview --port 4174`)
// and playwright-core installed elsewhere: NODE_PATH=~/offidia-pw/node_modules node tests/smoke.cjs
// Chromium executable: OFFIDIA_CHROMIUM env or the default Playwright cache path below.
const fs = require('fs');
const { chromium } = require('playwright-core');
const BASE = process.env.SOLID_BASE || 'http://127.0.0.1:4174';
const EXE = process.env.OFFIDIA_CHROMIUM || '/home/lnp/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EXE) ? EXE : undefined });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.waitForSelector('.page-title', { timeout: 10000 });
  const title = await page.textContent('.page-title');
  const ws = await page.textContent('.ws-name');
  const tnodes = await page.locator('.tnode').count();
  const blocks = await page.locator('.blk').count();
  console.log('title=', JSON.stringify(title), 'ws=', JSON.stringify(ws), 'tnodes=', tnodes, 'blocks=', blocks);
  // navigate via sidebar to Block tour
  await page.locator('.tnode[data-id="p-demo"]').first().click();
  await page.waitForTimeout(600);
  console.log('after click title=', JSON.stringify(await page.textContent('.page-title')));
  // database page
  await page.goto(BASE + '/#p/p-dm-proj', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const dbTables = await page.locator('.solid-db table').count();
  const projTitle = await page.textContent('.page-title');
  console.log('proj title=', JSON.stringify(projTitle), 'dbTables=', dbTables);
  await page.screenshot({ path: '/tmp/opencode/solid-desktop.png' });
  // edit mode smoke: toggle edit, type in first txt, blur
  await page.goto(BASE + '/#p/p-start', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: /Edit/ }).click();
  await page.waitForTimeout(300);
  const firstTxt = page.locator('.blk[data-type="p"] .txt').first();
  await firstTxt.click();
  await page.keyboard.type(' SMOKE');
  await firstTxt.blur();
  await page.waitForTimeout(600);
  const saved = await page.evaluate(() => localStorage.getItem('offidia-solid:doc:v1'));
  console.log('edit persisted SMOKE=', saved && saved.includes('SMOKE'));
  // mobile viewport
  await page.setViewportSize({ width: 375, height: 700 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/tmp/opencode/solid-mobile.png' });
  console.log('errors=', JSON.stringify(errors.slice(0, 10)));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
