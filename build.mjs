import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { assemble, appVersion, revisionCount, mobileHtml, otaManifest } from './tools/assemble.mjs'

const src = fileURLToPath(new URL('./src/', import.meta.url))
const output = new URL('./www/', import.meta.url)
const version = appVersion(src, revisionCount(src))
const { html } = assemble(src, undefined, { version })
const viewerSource = readFileSync(new URL('viewer.js', import.meta.url), 'utf8')
const build = createHash('sha256').update(html).update(viewerSource).digest('hex').slice(0, 12) // Content hash incl. viewer.js: uncommitted rebuilds still differ

mkdirSync(output, { recursive: true })
copyFileSync(new URL('viewer.js', import.meta.url), new URL('viewer.js', output))
writeFileSync(new URL('desktop.html', output), html)
writeFileSync(new URL('index.html', output), mobileHtml(html, viewerSource, version, build, false))
// OTA bundle (same emitter as tools/build.mjs): www/mobile/ota.html + ota.json. The flat www/ota.* pair is retired.
mkdirSync(new URL('mobile/', output), { recursive: true })
const ota = mobileHtml(html, viewerSource, version, build, true)
writeFileSync(new URL('mobile/ota.html', output), ota)
writeFileSync(new URL('mobile/ota.json', output), JSON.stringify(otaManifest(version, build, ota, { minNative: process.env.OFFIDIA_MIN_NATIVE || '' })) + '\n')
