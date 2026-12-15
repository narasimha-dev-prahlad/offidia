// ===================================================================
// 앱 업데이트: GitHub 릴리즈에 새 버전이 있으면 상단 배지로 알리고, 눌러서 이 파일의 앱을 바꾼다
// ===================================================================
// 서버도 로그인도 쓰지 않는다. 세 단계다.
// · 확인: api.github.com 의 releases/latest(CORS 열림, 로그인 없이 IP마다 시간당 60번). 초안과 사전 릴리즈는 오지 않는다.
//   자동 확인은 부팅 몇 초 뒤, 12시간에 한 번. 결과는 localStorage(offidia:update)에 두어 오프라인이어도 알던 새 버전은 배지로 보인다.
//   file:// 로 연 HTML들은 저장소를 함께 쓰므로(Chrome) 확인도 함께 한 번이고, 비교는 파일마다 자기 APP_VERSION 과 한다.
//   업데이트 대화상자에서 자동 확인을 끌 수 있다(offidia:update-auto). 자동화 브라우저(navigator.webdriver: 테스트 · 에이전트)는
//   켜 두지 않은 한 자동 확인을 하지 않는다. 손으로 하는 확인(⋯ 메뉴 › 업데이트 확인)은 언제나 된다.
// · 받기: 릴리즈 첨부 파일(release-assets.githubusercontent.com)은 CORS 헤더가 없어 페이지에서 읽을 수 없다.
//   그래서 Publish(tools/release.mjs)는 빌드한 offidia.html 을 넣은 릴리즈 커밋에 태그를 달고, 앱은 그 태그의 파일을
//   raw.githubusercontent.com(CORS 열림)에서 받는다. 받은 글이 offidia 앱인지, APP_VERSION 이 릴리즈 버전과 같은지 확인한다.
// · 바꾸기: 받은 새 앱(시작 문서가 든 배포본)의 문서 블록과 <title>만 지금 문서로 바꿔(docOut — 큰 문서는 자산 블록도) 파일 전체를 쓴다.
//   - 로컬 파일에 연결돼 있으면 그 파일에 쓴다. 그 파일이 이 페이지면 다시 열어 새 앱으로 띄운다.
//   - 연결이 없고 이 페이지가 file:// 이며 파일에 쓸 수 있는 브라우저면 먼저 연결한다(기억한 핸들 → 파일 선택).
//   - 그 밖(Firefox · Safari, 클라우드에 연결, 웹 주소로 연 페이지)은 새 파일을 내려받고, 지금 파일 대신 쓰라고 안내한다.
//   - 받지 못하면 릴리즈 페이지에서 내려받은 offidia.html 을 골라(받은 파일로…) 같은 방법으로 바꾼다.
const UPDATE_REPO = 'cr545l/offidia' // GitHub 저장소(소유자/이름). Publish 도 이 줄을 읽어 릴리즈할 곳을 정한다
const UPDATE_KEY = 'offidia:update' // 마지막 확인 { at, tag, version, name, notes, url, published } · 릴리즈가 없으면 { at, none: true }
const UPDATE_AUTO_KEY = 'offidia:update-auto' // true | false. 없으면 켜짐(자동화 브라우저는 꺼짐)
const UPDATE_EVERY = 12 * 3600e3 // 자동 확인 간격
const UPDATE_RETRY = 30 * 60e3 // 확인이 네트워크에서 실패했을 때 다시 해 보기까지
const UPDATE_API = 'https://api.github.com/repos/' + UPDATE_REPO + '/releases/latest'
const UPDATE_PAGE = 'https://github.com/' + UPDATE_REPO + '/releases'
const updateRawUrl = (tag) => 'https://raw.githubusercontent.com/' + UPDATE_REPO + '/' + encodeURIComponent(tag) + '/offidia.html'
const UPD = { info: null, checking: null, timer: 0, tried: 0, busy: false }

// ---- 버전 ----
/** '1.2.3' · 'v1.2.3-beta.1' → { n: [1, 2, 3], pre: 'beta.1' }. 모르는 모양이면 null */
function verParse(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(str(v).trim())
  return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] || '' } : null
}
/** a가 b보다 새것이면 1, 같으면 0, 옛것이면 -1. 모르는 모양이 끼면 0 */
function verCmp(a, b) {
  const x = verParse(a), y = verParse(b)
  if (!x || !y) return 0
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] > y.n[i] ? 1 : -1
  if (x.pre === y.pre) return 0
  if (!x.pre || !y.pre) return x.pre ? -1 : 1 // 사전 릴리즈(1.5.0-beta)는 정식(1.5.0)보다 앞
  return x.pre > y.pre ? 1 : -1
}
/** 알고 있는 새 버전 정보(없으면 null) */
const updAvailable = () => { const i = UPD.info; return isObj(i) && !i.none && verCmp(i.version, APP_VERSION) > 0 ? i : null }
const updAutoOn = () => { const v = lsGet(UPDATE_AUTO_KEY, null); return v == null ? !navigator.webdriver : !!v }
function updError(name, message) { const e = new Error(message); e.name = name; return e }

// ---- 확인 ----
function updInit() {
  const saved = lsGet(UPDATE_KEY, null)
  UPD.info = isObj(saved) ? saved : null
  renderUpdateBadge()
  updSchedule()
  // 같은 저장소를 쓰는 다른 창(다른 offidia 파일)이 확인한 결과도 배지에 반영한다
  addEventListener('storage', (e) => {
    if (e.key !== UPDATE_KEY) return
    const v = lsGet(UPDATE_KEY, null)
    UPD.info = isObj(v) ? v : null
    renderUpdateBadge()
  })
}
function updSchedule() {
  clearTimeout(UPD.timer)
  if (!updAutoOn()) return
  const now = Date.now(), at = (UPD.info && +UPD.info.at) || 0
  const wait = Math.min(UPDATE_EVERY, Math.max(4000, at + UPDATE_EVERY - now, UPD.tried + UPDATE_RETRY - now))
  UPD.timer = setTimeout(() => {
    const last = (UPD.info && +UPD.info.at) || 0
    if (Date.now() - last < UPDATE_EVERY - 1000 || navigator.onLine === false) { UPD.tried = Date.now(); updSchedule(); return } // 다른 창이 이미 확인했거나 오프라인
    updCheck().catch(() => { /* 자동 확인의 실패는 조용히: 다음 차례에 다시 */ }).finally(updSchedule)
  }, wait)
}
/** releases/latest 를 묻고 결과를 저장한다(UPD.info). 실패하면 던진다. manual: 사람이 누른 확인이라 HTTP 캐시를 거치지 않는다 */
function updCheck({ manual = false } = {}) {
  if (UPD.checking) return UPD.checking
  UPD.tried = Date.now()
  UPD.checking = (async () => {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000)
    let r, j = null
    try {
      r = await fetch(UPDATE_API, { headers: { Accept: 'application/vnd.github+json' }, cache: manual ? 'no-store' : 'default', signal: ctl.signal })
      if (r.ok) j = await r.json().catch(() => null)
    } catch {
      throw updError('NetworkError', ctl.signal.aborted ? tt('GitHub isn’t responding') : tt('Can’t reach GitHub (offline?)'))
    } finally { clearTimeout(timer) }
    if (r.status === 403 || r.status === 429) { // 요청 한도: 알던 정보는 두고 시각만 남겨 한동안 묻지 않는다
      updSave({ ...(UPD.info || { none: true }), at: Date.now() })
      throw updError('RateLimit', tt('Hit GitHub’s request limit. Try again in about an hour.'))
    }
    if (!r.ok && r.status !== 404) throw updError('HttpError', tt('GitHub returned an error ({status})', { status: r.status }))
    let info = { at: Date.now(), none: true } // 404: 아직 릴리즈가 없다
    const tag = isObj(j) ? str(j.tag_name).trim() : ''
    if (verParse(tag)) {
      info = { at: Date.now(), tag, version: tag.replace(/^v/, ''), name: str(j.name), notes: str(j.body).slice(0, 20000),
        url: /^https:\/\/github\.com\//.test(str(j.html_url)) ? j.html_url : UPDATE_PAGE, published: str(j.published_at) }
    }
    updSave(info)
    return info
  })().finally(() => { UPD.checking = null })
  return UPD.checking
}
function updSave(info) { UPD.info = info; lsSet(UPDATE_KEY, info); renderUpdateBadge() }
/** ⋯ 메뉴 › 업데이트 확인 */
async function updManualCheck() {
  toast(tt('Checking for a new version…'), 20000)
  let err = null
  try { await updCheck({ manual: true }) } catch (e) { err = e }
  hideToast()
  updSchedule()
  return openUpdateDialog(err)
}

// ---- 배지 · 메뉴 · 대화상자 ----
function renderUpdateBadge() {
  const el = ui.updBadge
  if (!el) return
  const i = updAvailable()
  el.hidden = !i
  if (!i) { el.textContent = ''; return }
  el.title = tt('New version {version} — click to update', { version: i.version })
  el.setAttribute('aria-label', el.title)
  el.replaceChildren(svgIcon('arrow-up'), h('span', null, tt('New version {version}', { version: i.version })))
}
/** ⋯ 메뉴의 설정 칸 */
function updMenuItem() {
  const i = updAvailable()
  return i ? { label: tt('Update to the new version…'), icon: 'arrow-up', hint: APP_VERSION + ' → ' + i.version, action: () => openUpdateDialog() }
    : { label: tt('Check for updates'), icon: 'refresh-cw', hint: 'v' + APP_VERSION, action: updManualCheck }
}
/** 새 앱을 어디에 쓰는가: 'file' 연결된 로컬 파일 · 서버(WebDAV)의 이 파일 · 'connect' 이 파일에 먼저 연결 · 'download' 새 파일 내려받기 */
function updMode() {
  if (F.handle && !F.handle.cloud) return 'file'
  if (!F.handle && hasFsa && location.protocol === 'file:' && !S.detached) return 'connect' // 새 문서는 이 파일의 문서가 아니다: 이 파일에 잇지 않고 내려받는다
  return 'download'
}
function updModeNote(mode) {
  return mode === 'file' ? tt('Replaces the app part of {name} with the new version. Your document stays as it is.', { name: F.handle.name })
    : mode === 'connect' ? tt('Give write access to this file and its app part is replaced with the new version. Your document stays as it is.')
      : S.detached ? tt('Downloads a file with the new version and the current (new) document. The file open now is left unchanged.')
        : tt('Downloads the new version with your current document inside. Open that file instead of this one.')
}
/** 릴리즈 노트(Markdown)를 읽기 좋게: 제목 줄은 굵게, 목록 줄은 점, **굵게** · `코드` · [글](주소)는 글만 남긴다. 모두 글자로 넣는다(HTML로 읽지 않는다) */
function updNotesEl(md) {
  const plain = (s) => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1')
  return h('div', { class: 'upd-notes' }, str(md).replace(/\r\n?/g, '\n').trim().split('\n').map((line) => {
    let m
    if ((m = /^#{1,6}\s+(.*)$/.exec(line))) return h('div', { class: 'upd-h' }, plain(m[1]))
    if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) return h('div', { class: 'upd-li' }, plain(m[1]))
    return line.trim() ? h('div', null, plain(line)) : h('div', { class: 'upd-gap' })
  }))
}
const updDate = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleDateString(UI_LOCALE) : '' }
/** 업데이트 대화상자. 새 버전이 있으면 릴리즈 노트와 [업데이트], 없으면 지금 버전과 확인 결과. err: 방금 확인이 실패한 까닭 */
async function openUpdateDialog(err = null) {
  const i = updAvailable(), mode = updMode(), last = UPD.info
  const auto = h('input', { type: 'checkbox' })
  auto.checked = updAutoOn()
  auto.addEventListener('change', () => { lsSet(UPDATE_AUTO_KEY, auto.checked); updSchedule() })
  const parts = []
  if (i) {
    const date = updDate(i.published)
    parts.push(h('p', null, tt('Current version {current} → new version {version}', { current: APP_VERSION, version: i.version }) + (date ? ' · ' + date : '')))
    if (i.notes.trim()) parts.push(updNotesEl(i.notes))
    parts.push(h('p', { class: 'x-note' }, updModeNote(mode)))
  } else {
    parts.push(h('p', null, err ? tt('Couldn’t check for updates: {error}', { error: err.message })
      : last && last.none ? tt('No release has been published yet.') : tt('You’re on the latest version.')))
    parts.push(h('p', null, tt('Current version {current}', { current: APP_VERSION })
      + (last && last.at ? ' · ' + tt('Last checked {time}', { time: new Date(last.at).toLocaleString(UI_LOCALE) }) : '')))
  }
  parts.push(h('p', { class: 'x-note' }, h('a', { href: i ? i.url : UPDATE_PAGE, target: '_blank', rel: 'noopener' }, tt('View releases on GitHub'))))
  parts.push(h('label', { class: 'x-row upd-auto' }, h('span', null, tt('Check for new versions on startup')), auto))
  const v = await modal({ title: i ? tt('New version {version}', { version: i.version }) : tt('Update'), body: h('div', { class: 'upd-body' }, parts),
    actions: i
      ? [{ label: tt('From a downloaded file…'), value: 'file' }, { label: tt('Close'), value: null }, { label: mode === 'download' ? tt('Download the new version') : tt('Update'), value: 'go', primary: true }]
      : [{ label: tt('From a downloaded file…'), value: 'file' }, { label: tt('Check again'), value: 'check' }, { label: tt('Close'), value: null, primary: true }] })
  // 아래는 모두 단추 클릭(사용자 제스처) 안에서 이어진다: 파일 고르기 창 · 쓰기 권한 요청이 막히지 않는다
  if (v === 'go') return updFromRelease(i)
  if (v === 'file') return updFromFile()
  if (v === 'check') return updManualCheck()
}

// ---- 받기 ----
/** 받은 글이 offidia 앱인지 확인하고 그 앱 버전을 돌려준다. want가 있으면 그 버전이어야 한다 */
function updCheckHtml(html, want) {
  if (!str(html).slice(0, 4000).includes('<meta name="generator" content="offidia">') || !locateDocBlock(html)) throw updError('InvalidFile', tt('Not an offidia file'))
  const m = /\nconst APP_VERSION = '([^'\n]+)'/.exec(html)
  const v = m ? m[1] : ''
  if (!verParse(v)) throw updError('InvalidFile', tt('Can’t tell this file’s app version (an old file from before updates?)'))
  if (want && v !== want) throw updError('InvalidFile', tt('The downloaded file’s version ({got}) doesn’t match the release ({want})', { got: v, want }))
  return v
}
async function updFetch(info) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 90000)
  try {
    let r
    try { r = await fetch(updateRawUrl(info.tag), { cache: 'no-store', signal: ctl.signal }) } catch {
      throw updError('NetworkError', ctl.signal.aborted ? tt('The download is taking too long') : tt('Can’t reach GitHub (offline?)'))
    }
    if (r.status === 404) throw updError('NotFoundError', tt('Release {tag} has no offidia.html. Check that it was published with the Publish command.', { tag: info.tag }))
    if (!r.ok) throw updError('HttpError', tt('Couldn’t download the new version ({status})', { status: r.status }))
    const html = await r.text()
    updCheckHtml(html, info.version)
    return html
  } finally { clearTimeout(timer) }
}
/** 쓰기 대상(이 페이지 파일)에 잇는다. 클릭 안에서 불러야 한다. 이었으면 true */
async function updConnect() {
  const re = await rememberedHandle()
  if (re && (await adopt(re, true, false, true))) return true // 이 페이지 자신의 파일일 때만(아니면 아래에서 고르게 한다)
  if (IS_WINDOWS_PATH) await copyQuiet(FILE_PATH)
  toast(IS_WINDOWS_PATH ? tt('In the file picker, choose this file you have open. Its path is on the clipboard (Ctrl+V).')
    : tt('In the file picker, choose this file you have open.'), 6000)
  return pickAndAdopt(null)
}
async function updFromRelease(info) {
  if (UPD.busy || !info) return
  if (updMode() === 'connect' && !(await updConnect())) return
  UPD.busy = true
  let html
  try {
    toast(tt('Downloading version {version}…', { version: info.version }), 90000)
    html = await updFetch(info)
  } catch (err) { UPD.busy = false; hideToast(); return updFailed(err) }
  return updInstall(html, info.version)
}
/** 릴리즈 페이지에서 내려받아 둔 offidia.html 을 골라 업데이트한다. 클릭 안에서 불러야 한다(파일 고르기 창) */
function updFromFile() {
  const input = h('input', { type: 'file', accept: '.html,.htm,text/html', hidden: true })
  input.addEventListener('cancel', () => input.remove())
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0]
    input.remove()
    if (!f || UPD.busy) return
    let html, version
    try { html = await f.text(); version = updCheckHtml(html) } catch (err) { toast(tt('{name}: {error}', { name: f.name, error: err.message }), 5000); return }
    const newer = verCmp(version, APP_VERSION) > 0, mode = updMode()
    const v = await modal({ title: newer ? tt('Update from a downloaded file') : tt('Same or older version'), body: h('div', null,
      h('p', null, tt('Current version {current} → chosen file {version}', { current: APP_VERSION, version })),
      h('p', { class: 'x-note' }, updModeNote(mode))),
    actions: [{ label: tt('Cancel'), value: null }, { label: mode === 'download' ? tt('Download the new version') : newer ? tt('Update') : tt('Replace anyway'), value: 'go', primary: newer, danger: !newer }] })
    if (v !== 'go' || UPD.busy) return
    if (mode === 'connect' && !(await updConnect())) return
    UPD.busy = true
    return updInstall(html, version)
  })
  document.body.append(input)
  input.click()
}

// ---- 바꾸기 ----
/** 새 앱(html)에 지금 문서를 담아 연결된 파일에 쓰거나 내려받는다. UPD.busy 를 켠 채로 부르고, 여기서 끈다 */
async function updInstall(html, version) {
  try {
    if (updMode() !== 'file') {
      hideToast()
      downloadHtml(await docOutData(docOut(html, S.doc)))
      await modal({ title: tt('New version downloaded'), body: h('div', null,
        h('p', null, tt('The downloaded file holds your current document and the new app ({version}).', { version })),
        h('p', null, S.detached ? tt('Open the downloaded file to keep working on the new document.') : tt('Replace the file you have open with the downloaded one, then open it.'))) })
      return
    }
    const handle = F.handle
    await updWrite(html)
    // 이 페이지 자신의 파일에 썼으면 다시 열어 새 앱을 띄운다(서버의 파일은 언제나 이 페이지의 주소다). 새 문서가 쓰는 파일은 이 페이지의 파일이 아니다
    if (!S.detached && !handle.davTarget && (handle.dav || (handle.name === FILE_NAME && location.protocol === 'file:'))) {
      toast(tt('Reopening with the new version ({version})…', { version }), 10000)
      if (dirty()) draftPut() // 쓰는 사이 들어온 변경: 다시 열면 복구를 묻는다
      S.reloading = true // 떠나기 확인(beforeunload)을 건너뛴다
      location.reload()
    } else {
      hideToast()
      await modal({ title: tt('Updated to the new version'), body: tt('Updated {name} to the new version ({version}). Open that file again to run the new version.', { name: handle.name, version }) })
    }
  } catch (err) {
    hideToast()
    void updFailed(err)
  } finally { UPD.busy = false }
}
/** 연결된 로컬 파일(또는 서버의 이 파일) 전체를 새 앱 + 지금 문서로 쓴다. 저장 엔진(sync-file.js)과 같은 줄(diskTask)에 서서 같은 규칙을 따른다 */
async function updWrite(html) {
  endRun()
  if (dirty()) await flush()
  return diskTask(async () => {
    const handle = F.handle
    if (!handle || handle.cloud) throw updError('NotConnected', tt('No file is connected'))
    if (F.conflict) throw updError('Conflict', tt('Resolve the conflict with the file first'))
    const changed = () => updError('Changed', tt('The file was changed elsewhere. Load the changes, then try again.'))
    const rev = S.rev, o = docOut(html, S.doc), out = await docOutData(o) // 큰 문서는 Blob(core-fileformat.js)
    let after
    if (handle.save) { // 서버: "마지막으로 본 버전일 때만" 쓴다(sync-dav.js)
      try { after = await handle.save(out, F.stamp) } catch (err) { throw err && err.name === 'ConflictError' ? changed() : err }
    } else {
      if (!sameStamp(F.stamp, await handle.getFile())) throw changed()
      const w = await handle.createWritable()
      try { await w.write(out) } catch (err) { try { await w.abort() } catch { /* 무시 */ } throw err }
      await w.close()
      after = await handle.getFile()
    }
    if (F.handle !== handle) return
    F.shell = o.shell
    F.stamp = F.seen = stampOf(after)
    F.lastBody = o.body
    F.lastAssets = o.lastAssets
    F.size = o.size
    F.error = null
    F.savedAt = new Date()
    if (S.rev === rev) { S.savedRev = rev; F.firstPending = 0; clearDraft() }
  }).finally(renderStatus)
}
async function updFailed(err) {
  console.warn('[offidia] 업데이트 실패', err)
  const v = await modal({ title: tt('Couldn’t update'), body: h('div', null,
    h('p', null, (err && err.message) || String(err)),
    h('p', null, tt('Download offidia.html from the releases page, then click “From a downloaded file…” and choose it to update the same way.'))),
  actions: [{ label: tt('Close'), value: null }, { label: tt('Open the releases page'), value: 'page' }, { label: tt('From a downloaded file…'), value: 'file', primary: true }] })
  if (v === 'page') window.open((UPD.info && UPD.info.url) || UPDATE_PAGE, '_blank', 'noopener')
  if (v === 'file') updFromFile()
}
