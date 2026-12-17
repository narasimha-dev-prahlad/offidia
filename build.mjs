import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { assemble, appVersion, revisionCount } from './tools/assemble.mjs'

const src = fileURLToPath(new URL('./src/', import.meta.url))
const output = new URL('./www/', import.meta.url)
const version = appVersion(src, revisionCount(src))
const { html } = assemble(src, undefined, { version })
const build = createHash('sha256').update(html).digest('hex').slice(0, 12) // Content hash: uncommitted rebuilds still differ
const entry = /\n(?:void )?boot\(\)\s*(?=\}\)\(\);)/
if (!entry.test(html)) throw new Error('Could not find the Offidia boot entry')

mkdirSync(output, { recursive: true })
copyFileSync(new URL('viewer.js', import.meta.url), new URL('viewer.js', output))
writeFileSync(new URL('desktop.html', output), html)
const viewer = html
  .replace('<div id="app"></div>', '<div id="app"></div>\n<script>window.__OFFIDIA_VERSION = ' + JSON.stringify(version) + '</script>\n<script>window.__OFFIDIA_BUILD = ' + JSON.stringify(build) + '</script>\n<script src="viewer.js"></script>')
  .replace("'use strict';\n(() => {", "'use strict';\nwindow.offidiaMobile.prepare.then(() => {")
  .replace(entry, `
void window.offidiaMobile.start({
  boot,
  openPage: (id) => { if (!S.doc) location.hash = '#p/' + encodeURIComponent(id); else if (pageById(id)) go(id) },
  onBack: () => appBack(),
  exitFlush: () => appExitFlush(),
  reminders: () => collectReminders().map((r) => { const u = remindSnoozedUntil(r.key); return { ...r, at: u > 0 ? Math.max(r.at, u) : r.at, pageTitle: (typeof pageById === 'function' && pageById(r.pageId)?.title) || tt('Untitled') } }).filter((r) => remindSnoozedUntil(r.key) !== -1),
  appTriggers: () => collectAppTriggers().map((r) => ({ ...r, pageTitle: (pageById(r.pageId) || {}).title || '', fp: r.key + '|' + (r.txt || r.text || '') + '|' + (r.notBefore || 0) })),
  onReminderAction: (key, action) => { try { remindAction(key, action) } catch {} },
  onNativeDone: (list) => { try { applyNativeRemindState(list) } catch {} },
  onTriggerRejected: (pkgs) => { try { toast(tt('App not installed on this phone: {pkg}', { pkg: pkgs.join(', ') })) } catch {} },
  authToken: () => authIdToken(false),
  syncBase: () => MONGO_BASE,
  syncDocId: () => (S.doc && S.doc.docId) || MONGO.docId || '',
})
`)
  .replace(/\}\)\(\);\s*<\/script>\s*<\/body>/, '});\n</script>\n</body>')
if (!viewer.includes('window.offidiaMobile.start({')) throw new Error('Mobile entry was not inserted')
writeFileSync(new URL('index.html', output), viewer)
const viewerScript = readFileSync(new URL('viewer.js', import.meta.url), 'utf8').replace(/<\/script>/gi, '<\\/script>')
writeFileSync(new URL('ota.html', output), viewer.replace('<script src="viewer.js"></script>', '<script>\n' + viewerScript + '\n</script>'))
writeFileSync(new URL('ota.json', output), JSON.stringify({ version, build, url: 'https://offidia.advancequiz.cloud/ota.html' }))
