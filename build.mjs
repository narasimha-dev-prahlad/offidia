import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { assemble, appVersion, revisionCount, mobileHtml, desktopHtml, otaManifest } from './tools/assemble.mjs'

const src = fileURLToPath(new URL('./src/', import.meta.url))
const output = new URL('./www/', import.meta.url)
const version = appVersion(src, revisionCount(src))
const { html } = assemble(src, undefined, { version })
const viewerSource = readFileSync(new URL('viewer.js', import.meta.url), 'utf8')
const desktopSource = readFileSync(new URL('desktop.js', import.meta.url), 'utf8')
const build = createHash('sha256').update(html).update(viewerSource).digest('hex').slice(0, 12) // Content hash incl. viewer.js: uncommitted rebuilds still differ

mkdirSync(output, { recursive: true })
copyFileSync(new URL('viewer.js', import.meta.url), new URL('viewer.js', output))
writeFileSync(new URL('desktop.html', output), html)
writeFileSync(new URL('index.html', output), mobileHtml(html, viewerSource, version, build, false))
// OTA bundle (same emitter as tools/build.mjs): www/mobile/ota.html + ota.json. The flat www/ota.* pair is retired.
mkdirSync(new URL('mobile/', output), { recursive: true })
const ota = mobileHtml(html, viewerSource, version, build, true)
writeFileSync(new URL('mobile/ota.html', output), ota)
writeFileSync(new URL('mobile/ota.json', output), JSON.stringify(otaManifest(version, build, ota, { minNative: process.env.OFFIDIA_MIN_NATIVE || '1.4.212' })) + '\n')
const dBuild = createHash('sha256').update(html).update(desktopSource).digest('hex').slice(0, 12) // Distinct from mobile build: hash includes desktop.js
mkdirSync(new URL('desktop/', output), { recursive: true })
const dOta = desktopHtml(html, desktopSource, version, dBuild, true)
writeFileSync(new URL('desktop/ota.html', output), dOta)
writeFileSync(new URL('desktop/ota.json', output), JSON.stringify(otaManifest(version, dBuild, dOta, { minNative: process.env.OFFIDIA_MIN_NATIVE_DESKTOP || '', minDesktopShell: process.env.OFFIDIA_MIN_DESKTOP_SHELL || '', url: '/api/desktop/bundle' })) + '\n')
