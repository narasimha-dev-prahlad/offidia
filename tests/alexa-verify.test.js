// Alexa webhook signature verifier tests (server/src/alexa-verify.ts): valid + all reject cases.
// Pure Node (no browser). Generates throwaway RSA leaf certs with openssl in the OS temp dir.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')

let pass = 0, fail = 0
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('ok   ' + name) }
  else { fail++; console.log('FAIL ' + name + (extra === undefined ? '' : ' — ' + JSON.stringify(extra))) }
}
function eq(name, got, want) { ok(name, got === want, { got, want }) }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-alexa-verify-'))
function makeCert(name, san) {
  const key = path.join(tmp, name + '.key'), cert = path.join(tmp, name + '.pem')
  const args = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '3', '-subj', '/CN=' + san]
  if (san) args.push('-addext', 'subjectAltName=DNS:' + san)
  const r = spawnSync('openssl', args, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('openssl failed: ' + (r.stderr || r.stdout))
  return { keyPem: fs.readFileSync(key, 'utf8'), certPem: fs.readFileSync(cert, 'utf8') }
}
const echoCert = makeCert('echo', 'echo.api.amazon.com')
const otherCert = makeCert('other', 'example.com')
const badSanCert = makeCert('badsan', 'other.example.com')
const chainOnly = echoCert.certPem + '\n'
const otherChain = otherCert.certPem + '\n'

const SKILL_ID = 'amzn1.ask.skill.test-skill'
function sign(body, keyPem = echoCert.keyPem) {
  const s = crypto.createSign('RSA-SHA256'); s.update(body, 'utf8'); return s.sign(keyPem, 'base64')
}
function envelope(extra = {}) {
  return {
    version: '1.0',
    context: { System: { application: { applicationId: SKILL_ID }, user: { userId: 'amzn1.ask.account.test' } } },
    request: { type: 'IntentRequest', requestId: 'r1', timestamp: new Date().toISOString(), intent: { name: 'CaptureNoteIntent' } },
    ...extra,
  }
}
function headersFor(body, sig, url = 'https://s3.amazonaws.com/echo.api/test-chain.pem') {
  return { signaturecertchainurl: url, 'signature-256': sig }
}

;(async () => {
  const mod = await import('../server/src/alexa-verify.ts')
  const { verifyAlexaRequest, clearAlexaCertCache } = mod
  const fetchEcho = async () => chainOnly
  const baseDeps = { fetchCertChain: fetchEcho }

  // valid
  clearAlexaCertCache()
  const bodyOk = JSON.stringify(envelope())
  let r = await verifyAlexaRequest(headersFor(bodyOk, sign(bodyOk)), bodyOk, SKILL_ID, baseDeps)
  ok('valid request passes', r.ok === true, r)

  // tampered body
  clearAlexaCertCache()
  const tampered = bodyOk.replace('CaptureNoteIntent', 'DeleteNoteIntent')
  r = await verifyAlexaRequest(headersFor(tampered, sign(bodyOk)), tampered, SKILL_ID, baseDeps)
  eq('tampered body rejected 401', r.ok, false)
  eq('tampered body status', r.status, 401)

  // bad signature
  r = await verifyAlexaRequest(headersFor(bodyOk, Buffer.from('nope').toString('base64')), bodyOk, SKILL_ID, baseDeps)
  eq('bad signature rejected', r.ok, false)
  eq('bad signature status', r.status, 401)

  // missing signature-256
  r = await verifyAlexaRequest({ signaturecertchainurl: 'https://s3.amazonaws.com/echo.api/test-chain.pem' }, bodyOk, SKILL_ID, baseDeps)
  eq('missing Signature-256 rejected', r.ok, false)

  // bad cert URLs (fetch must not be called)
  let fetched = 0
  const depsCount = { fetchCertChain: async () => { fetched++; return chainOnly } }
  for (const [label, url] of [
    ['http scheme', 'http://s3.amazonaws.com/echo.api/test.pem'],
    ['evil host', 'https://evil.example.com/echo.api/test.pem'],
    ['bad path', 'https://s3.amazonaws.com/other/test.pem'],
    ['query string', 'https://s3.amazonaws.com/echo.api/test.pem?x=1'],
    ['other port', 'https://s3.amazonaws.com:8443/echo.api/test.pem'],
  ]) {
    r = await verifyAlexaRequest(headersFor(bodyOk, sign(bodyOk), url), bodyOk, SKILL_ID, depsCount)
    eq('cert url rejected: ' + label, r.ok, false)
  }
  eq('invalid cert url never fetches', fetched, 0)

  // SAN mismatch
  clearAlexaCertCache()
  const bodyBadSan = JSON.stringify(envelope())
  r = await verifyAlexaRequest(headersFor(bodyBadSan, sign(bodyBadSan, badSanCert.keyPem)), bodyBadSan, SKILL_ID, { fetchCertChain: async () => badSanCert.certPem })
  eq('certificate SAN mismatch rejected', r.ok, false)
  ok('SAN reason named', /SAN/.test(r.reason || ''), r.reason)

  // expired by injected clock
  clearAlexaCertCache()
  r = await verifyAlexaRequest(headersFor(bodyOk, sign(bodyOk)), bodyOk, SKILL_ID, { fetchCertChain: fetchEcho, now: () => Date.now() + 10 * 86400_000 })
  eq('certificate outside validity rejected', r.ok, false)

  // stale timestamp (signed correctly, 200s old)
  clearAlexaCertCache()
  const oldEnv = envelope(); oldEnv.request.timestamp = new Date(Date.now() - 200_000).toISOString()
  const oldBody = JSON.stringify(oldEnv)
  r = await verifyAlexaRequest(headersFor(oldBody, sign(oldBody)), oldBody, SKILL_ID, baseDeps)
  eq('stale timestamp rejected', r.ok, false)
  ok('stale timestamp reason named', /timestamp/i.test(r.reason || ''), r.reason)

  // wrong applicationId (signed correctly)
  clearAlexaCertCache()
  const wrongApp = envelope(); wrongApp.context.System.application.applicationId = 'amzn1.ask.skill.other'
  const wrongAppBody = JSON.stringify(wrongApp)
  r = await verifyAlexaRequest(headersFor(wrongAppBody, sign(wrongAppBody)), wrongAppBody, SKILL_ID, baseDeps)
  eq('wrong applicationId rejected', r.ok, false)
  eq('wrong applicationId status 401', r.status, 401)

  // broken chain linkage
  clearAlexaCertCache()
  const brokenChain = echoCert.certPem + '\n' + otherCert.certPem
  r = await verifyAlexaRequest(headersFor(bodyOk, sign(bodyOk)), bodyOk, SKILL_ID, { fetchCertChain: async () => brokenChain })
  eq('broken certificate chain rejected', r.ok, false)

  // cert fetch failure
  clearAlexaCertCache()
  r = await verifyAlexaRequest(headersFor(bodyOk, sign(bodyOk)), bodyOk, SKILL_ID, { fetchCertChain: async () => { throw new Error('boom') } })
  eq('cert fetch failure rejected', r.ok, false)

  // missing skill id config
  clearAlexaCertCache()
  r = await verifyAlexaRequest(headersFor(bodyOk, sign(bodyOk)), bodyOk, '', baseDeps)
  eq('missing expected skill id rejected', r.ok, false)
  eq('missing expected skill id status 503', r.status, 503)

  // Messaging.MessageReceived may omit System.application (official delivery example); other types still require it
  clearAlexaCertCache()
  const msgEnv = { version: '1.0', context: { System: { user: { userId: 'amzn1.ask.account.test' }, apiEndpoint: 'https://api.amazonalexa.com', apiAccessToken: 'tok' } }, request: { type: 'Messaging.MessageReceived', requestId: 'm1', timestamp: new Date().toISOString(), message: { kind: 'delete' } } }
  const msgBody = JSON.stringify(msgEnv)
  r = await verifyAlexaRequest(headersFor(msgBody, sign(msgBody)), msgBody, SKILL_ID, baseDeps)
  eq('messaging request without applicationId passes', r.ok, true)
  clearAlexaCertCache()
  const noAppIntent = envelope(); delete noAppIntent.context.System.application
  const noAppBody = JSON.stringify(noAppIntent)
  r = await verifyAlexaRequest(headersFor(noAppBody, sign(noAppBody)), noAppBody, SKILL_ID, baseDeps)
  eq('intent without applicationId still rejected', r.ok, false)

  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
})().catch((e) => { console.error('FAIL exception: ' + (e && e.stack || e)); process.exit(1) })
