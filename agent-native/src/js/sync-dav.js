// ===================================================================
// Server storage: save in real time, in place in this file, to the WebDAV server that served this page
// ===================================================================
// When offidia.html is uploaded to a WebDAV server (Apache · nginx dav module, Caddy, rclone serve webdav, dufs …) and opened over http(s),
// edits are written back to that address with PUT. Same approach as TiddlyWiki's PUT saver.
// · Detection: send OPTIONS to the page address; if DAV headers come back, treat it as a writable server (davDetect).
//   At boot, ask without credentials. That way no browser login prompt appears. On a 401:
//     if the page itself was opened logged in (HEAD also 401), the browser already holds credentials, so ask again with them attached (no prompt).
//     if the page was opened without login, asking now would pop a login prompt. So ask when editing is attempted (interactive).
// · Same-origin, so no CORS is needed; the browser's HTTP authentication handles login. offidia never receives or stores a username · password.
// · The storage engine (sync-file.js) is used as-is. As with cloud, a file-handle-like object (davHandle) is plugged into F.handle.
//     The stamp (rev) is the ETag (Last-Modified if absent). Info via HEAD, reads via GET, writes via PUT.
//     Writes attach If-Match: <last-seen ETag>. If saved elsewhere in between, 412 → ConflictError (existing conflict handling).
// · Tolerates per-server differences:
//     Compression changes the ETag (Apache mod_deflate "…-gzip", nginx gzip W/"…"). Strip the marker and use the original ETag (davTag).
//     If a 412 still arrives with the version unchanged, that server does not honor If-Match. From then on, check with HEAD immediately before writing
//     (like Google Drive, so a short gap remains between check and write). Servers without an ETag are handled the same way.
//     If a PUT response has no ETag, read the new version with HEAD. If the size differs from what we wrote (someone saved again right away)
//     leave the version "unknown" (?…). The next watch · write re-compares against the server's content.
//     On a server giving neither ETag nor Last-Modified, changes elsewhere go unnoticed (the last writer wins).
// · Changes that could not be uploaded also remain in this browser's draft, as with cloud (draftWanted in app-mode-save.js).
// · Disconnecting from the status menu stops auto-reconnecting to this address on later opens too (localStorage offidia:dav-off:<Path>).
//   Reconnecting via the connect guide clears it.
const DAV_PAGE = /^https?:$/.test(location.protocol)
// Save · watch intervals (ms): each save uploads the whole file and a watch is one HEAD, so slightly slower than local, a bit faster than cloud
const DAV_PACE = { write: 800, max: 4000, again: 400, retry: 5000, poll: 3000 }
const DAV_TIMEOUT = 20000, DAV_UPLOAD_TIMEOUT = 120000
// state: '' unknown yet (ask again next time on connection failure) · 'yes' writable · 'no' not writable · 'auth' knowable only after login
// ifMatch: whether this server honors If-Match properly. Otherwise check immediately before writing
const DAV = { state: '', ifMatch: true }
const davUrl = () => location.origin + location.pathname
const davOffKey = () => 'offidia:dav-off:' + location.pathname
const davOff = () => !!lsGet(davOffKey(), false)
const davSetOff = (on) => lsSet(davOffKey(), on ? true : null)
/** Is this page in a shape that can be saved to the server: opened over http(s), the address points to a file (not …/folder/ form), and it is not a new document */
const davEligible = () => DAV_PAGE && !!FILE_NAME && !S.detached
/** The server that served this page accepts WebDAV writes (or may after login): the connect entry goes to the server-version connect guide */
const davMaybe = () => davEligible() && (DAV.state === 'yes' || DAV.state === 'auth')

/** Request this page's address. Browser credentials are attached by default (same-origin). Reads and returns the body too. Connection failure is NetworkError */
async function davFetch(method, opt = {}, target) {
  const { timeout = DAV_TIMEOUT, credentials = 'same-origin', headers, body, as } = opt
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeout)
  try {
    // GET only re-checks (no-cache) and uses the same version from the browser cache: for a just-opened page it ends with 304 without downloading
    const requestHeaders = target?.authorization ? { ...headers, Authorization: target.authorization } : headers
    const r = await fetch(target?.url || davUrl(), { method, headers: requestHeaders, body,
      credentials: target ? 'omit' : credentials, redirect: target ? 'error' : 'follow',
      cache: method === 'GET' ? 'no-cache' : 'no-store', signal: ctl.signal })
    return { status: r.status, ok: r.ok, headers: r.headers, body: as === 'blob' && r.ok ? await r.blob() : await r.text() }
  } catch (e) {
    throw cloudError('NetworkError', e && e.name === 'AbortError' ? tt("The server isn't responding (timed out)") : tt("Can't reach the server (check your network)"))
  } finally { clearTimeout(timer) }
}
/** ETag → value to compare and use for If-Match. Strip compression markers: W/"x" (nginx gzip) → "x", "x-gzip" · "x;gzip" (Apache mod_deflate) → "x" */
function davTag(v) {
  const s = str(v).trim().replace(/^W\//, '')
  return /^".*"$/.test(s) ? s.replace(/[-;](gzip|br|deflate|zstd)"$/, '"') : ''
}
/** Response headers → file info. rev: ETag, else Last-Modified (second precision). size trusts only the uncompressed response length */
function davMeta(hd, target) {
  const raw = hd.get('etag')?.trim() || ''
  const tag = target ? (/^"[^"]*"$/.test(raw) ? raw : '') : davTag(raw)
  const modified = Date.parse(hd.get('last-modified') || '') || 0
  return { rev: tag || (modified ? 'm' + modified : ''), size: hd.get('content-encoding') ? 0 : +hd.get('content-length') || 0, modified }
}
const davConflict = () => cloudError('ConflictError', tt('The file on the server was changed elsewhere in the meantime'))
/** Failure response → fitting error (sync-file.js distinguishes by name) */
function davCheck(res, what) {
  if (res.ok) return res
  const s = res.status
  if (s === 412) throw davConflict()
  if (s === 401) throw cloudError('NotAllowedError', tt('You need to sign in to the server (HTTP 401)'))
  if (s === 403 || s === 405) throw cloudError('NotAllowedError', tt("The server doesn't allow this request (HTTP {status})", { status: s }))
  if (s === 404 || s === 410) throw cloudError('NotFoundError', tt("Couldn't find the file on the server"))
  if (s === 507) throw cloudError('QuotaExceededError', tt('Not enough storage on the server'))
  if (s === 423) throw cloudError('NetworkError', tt('The file is locked on the server. Trying again shortly'))
  if (s === 408 || s === 429 || s >= 500) throw cloudError('NetworkError', tt('The server is temporarily not responding'))
  throw new Error(tt('Server: {what} failed: HTTP {status}', { what, status: s }))
}
async function davStat(target) { return davMeta(davCheck(await davFetch('HEAD', {}, target), tt('file info', null, 'op')).headers, target) }
async function davRead(target, as) {
  const res = davCheck(await davFetch('GET', { timeout: DAV_UPLOAD_TIMEOUT, as }, target), tt('Download', null, 'op'))
  return { text: res.body, ...davMeta(res.headers, target), size: utf8Len(res.body) }
}
/** Write only when the version is the last-seen one (rev). ConflictError if it changed in between. Returns: new file info */
async function davWrite(data, rev, target) {
  const len = utf8Len(data)
  const put = (match) => davFetch('PUT', { timeout: DAV_UPLOAD_TIMEOUT, body: data,
    headers: { 'Content-Type': 'text/html; charset=utf-8', ...(match ? { 'If-Match': match } : null) } }, target)
  if (target) {
    if (!rev?.startsWith('"')) throw new Error(tt('The server must provide a strong ETag for safe saving.'))
    const res = davCheck(await put(rev), tt('Save', null, 'op'))
    const meta = davMeta(res.headers, target)
    if (meta.rev.startsWith('"')) return { ...meta, size: len }
    const current = await davRead(target, typeof data === 'string' ? undefined : 'blob')
    if (typeof data === 'string') {
      if (current.text !== data) throw davConflict()
    } else {
      if (current.size !== len) throw davConflict()
      const chunk = 1 << 20
      for (let offset = 0; offset < len; offset += chunk) {
        const [sent, received] = await Promise.all([data, current.text].map(
          (blob) => blob.slice(offset, offset + chunk).arrayBuffer()))
        const bytes = new Uint8Array(received)
        if (new Uint8Array(sent).some((byte, i) => byte !== bytes[i])) throw davConflict()
      }
    }
    return current
  }
  // Path that checks immediately before writing: no ETag (Last-Modified), unknown version (?…), or the server does not honor If-Match
  const precheck = async () => { if ((await davStat()).rev !== rev) throw davConflict() }
  let res
  if (rev && DAV.ifMatch && rev.startsWith('"')) {
    res = await put(rev)
    if (res.status === 412) {
      await precheck() // If the version really changed, ConflictError here
      DAV.ifMatch = false // 412 with the version unchanged: this server does not honor If-Match. From now on, check before writing
      res = await put(null)
    }
  } else {
    if (rev) await precheck()
    res = await put(null)
  }
  davCheck(res, tt('Save', null, 'op'))
  const tag = davTag(res.headers.get('etag'))
  if (tag) return { rev: tag, size: len, modified: Date.parse(res.headers.get('last-modified') || '') || Date.now() }
  const m = await davStat()
  // If the size differs, someone saved again right after us: leave the version "unknown", so the next watch · write re-compares the content
  return m.size && m.size !== len ? { ...m, rev: '?' + m.rev } : m
}

// ---- Server file = file-handle-like object (the shape used by sync-file.js · sync-connect.js matches cloudHandle in cloud-core.js) ----
function davHandle(target, initial) {
  const hd = {
    kind: 'file', dav: true, davTarget: target?.url, name: target?.name || FILE_NAME, pace: DAV_PACE,
    async queryPermission() { return 'granted' }, // Permissions are decided by the server on each write request (HTTP authentication)
    async requestPermission() { return 'granted' },
    async getFile() {
      const cached = initial
      initial = null
      const m = cached || await davStat(target)
      const read = async (as) => {
        const r = cached || await davRead(target, as)
        file.rev = r.rev; file.size = r.size; file.lastModified = r.modified
        if (!cached) return r.text
        return as === 'blob' ? cached.text : cached.text.text()
      }
      const file = { name: hd.name, size: m.size, lastModified: m.modified, rev: m.rev,
        // Stamp it with the downloaded response's version (it may have changed again after the info was read, before downloading)
        text: () => read(), blob: () => read('blob') }
      return file
    },
    async save(data, stamp) {
      const m = await davWrite(data, stamp && stamp.r, target)
      return { name: hd.name, size: m.size, lastModified: m.modified, rev: m.rev }
    },
  }
  return hd
}

const davAddressKey = () => 'offidia:dav-address:' + (cloudHome || S.doc.docId)

async function davConnectAddress() {
  const address = h('input', { type: 'url', value: lsGet(davAddressKey(), ''), placeholder: 'https://server.example/offidia.html' })
  const user = h('input', { autocomplete: 'username' })
  const password = h('input', { type: 'password', autocomplete: 'current-password' })
  const row = (label, input) => h('label', { class: 'cl-field' }, h('span', null, label), input)
  const body = h('div', { class: 'x-form cl-form' },
    row(tt('WebDAV document URL'), address), row(tt('Username (optional)'), user), row(tt('Password (optional)'), password),
    h('p', { class: 'x-note' }, tt('The server must allow CORS for cross-origin connections. Credentials are used only for this connection.')))
  if (!await modal({ title: tt('Connect by WebDAV URL'), body,
    actions: [{ label: tt('Cancel') }, { label: tt('Connect'), value: true, primary: true }],
    onOpen: () => address.focus() })) return false
  try {
    let url
    try { url = new URL(address.value.trim()) } catch { /* Address-error guidance below */ }
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.hash || url.pathname.endsWith('/')) {
      throw new Error(tt('Enter an HTTPS document URL without user credentials or a fragment.'))
    }
    const username = user.value
    const secret = password.value
    if (username.includes(':') || (!username && secret)) throw new Error(tt('Check the WebDAV username and password.'))
    const authorization = username
      ? 'Basic ' + btoa(Array.from(new TextEncoder().encode(username + ':' + secret), byte => String.fromCharCode(byte)).join(''))
      : ''
    const target = { url: url.href, name: decodeURIComponent(url.pathname.split('/').pop()), authorization }
    const initial = await davRead(target, 'blob')
    if (!initial.rev.startsWith('"')) throw new Error(tt('The document is readable, but safe saving requires a strong ETag that the server exposes through CORS.'))
    const parsed = await readDocFile(initial.text, { assets: false })
    if (!parseDocText(parsed.body || '')) throw new Error(tt('The URL does not contain a valid Offidia HTML document.'))
    if (F.handle && dirty()) {
      await flush()
      if (dirty()) throw new Error(tt('Save the changes to the current document first.'))
    }
    if (!(await adopt(davHandle(target, initial), true))) return false
    if (!url.search) lsSet(davAddressKey(), url.href)
    return true
  } catch (error) {
    const message = error.name === 'NetworkError' ? tt("Can't connect to WebDAV. Check the HTTPS address and the server's CORS settings.") : error.message
    await modal({ title: tt('WebDAV connection failed'), body: message })
    return false
  } finally { password.value = '' }
}

// ---- Detection · Connecting ----------------------------------------------------------------
/**
 * Check whether the server that served this page accepts WebDAV writes. Once decided, it is remembered.
 * Unless interactive, send no request that could pop a browser login prompt (see header comment).
 */
async function davDetect(interactive) {
  if (!davEligible() || DAV.state === 'no') return false
  if (DAV.state === 'yes') return true
  if (DAV.state === 'auth' && !interactive) return false
  try {
    let res = await davFetch('OPTIONS', { credentials: 'omit' })
    if (res.status === 401) {
      if (!interactive && (await davFetch('HEAD', { credentials: 'omit' })).status !== 401) { DAV.state = 'auth'; return false }
      res = await davFetch('OPTIONS')
    }
    DAV.state = res.ok && str(res.headers.get('dav')).trim() ? 'yes' : res.status === 401 ? 'auth' : 'no'
  } catch { /* Connection failed: leave undecided and ask again next time */ }
  return DAV.state === 'yes'
}
/**
 * Make this server file the save target. Since it is this page's own file, if the server side is newer (saved elsewhere in between)
 * and there are no unsaved changes, load it without asking (adopt's trusted). After connecting, clear the disconnected marker (davOff).
 */
async function davConnect(interactive) {
  const ok = await adopt(davHandle(), interactive, true)
  if (ok) davSetOff(false)
  return ok
}
/** Connect guide (server version): connect to the server that served this page. why · return value are as in connectFlow */
async function davConnectFlow(why = 'connect') {
  const alt = connectAlt(why), linked = !!cloudLink()
  const v = await modal({ title: tt('Save to the server in real time'), body: h('div', { class: 'x-form sc-form' },
    connectCloudNote(),
    h('p', { class: 'sc-lead', html: tt('The server this note came from (<b>{host}</b>) accepts file writes over WebDAV. Once connected, edits are saved straight to <b>{name}</b> on the server, and changes made to this file elsewhere show up here within seconds.',
      { host: escapeHtml(location.host), name: escapeHtml(FILE_NAME) }) }),
    h('p', { class: 'x-note' }, tt('If the server requires a sign-in, your browser will ask for a username and password. offidia never receives or stores your sign-in details.')),
    alt && h('p', { class: 'x-note' }, alt.note),
    connectImportNote()), // Those wanting to open another file go to Import (as in connectFlow in sync-connect.js)
  // If a cloud file is linked, reconnecting to it is the default (as in connectFlow in sync-connect.js)
  actions: [{ label: tt('Cancel'), value: null }, alt, ...(linked ? [{ label: tt('Connect to server'), value: 'dav' }, connectCloudAction(true)]
    : [connectCloudAction(), { label: tt('Connect to server'), value: 'dav', primary: true }])].filter(Boolean),
  onOpen: connectModalOpen })
  if (v === 'import') return importRoute(why, openImportDialog)
  if (v === 'dav') return (await davConnect(true)) ? true : null
  if (v === 'cloud') return connectCloud()
  return v === 'alt' ? false : null
}
