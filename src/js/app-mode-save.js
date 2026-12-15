// ===================================================================
// G. 모드, 저장, 임시본, 대화상자, 검색, 전역 이벤트, 부팅, 스크립트 API
// ===================================================================
const modeKey = () => 'offidia:mode:' + S.doc.docId
function setMode(m) {
  if (S.mode === m) return
  endRun(); closeMenu(); closePop(); hideFmt(); clearBlockSel(); hideGutter()
  S.mode = m
  // 파일에 연결된 편집만 기억한다: 다음에 열 때 권한이 살아 있으면 바로 편집 모드로 이어진다
  lsSet(modeKey(), m === 'edit' && (F.handle || window.offidiaMobile) ? 'edit' : null)
  renderAll()
}
async function enterEdit() {
  if (S.mode === 'edit') return
  if (window.offidiaMobile && !F.handle) { await window.offidiaMobile.enterEdit(); return }
  if (F.handle) { setMode('edit'); return }
  if (MONGO.on) { setMode('edit'); return }
  if (MONGO.down && /^https?:$/.test(location.protocol)) { if (await mongoRetryBoot()) setMode('edit'); return }
  if (cloudLink()) { // 클라우드에 이어 둔 파일
    if (cloudDraftPending()) { toast(tt('Restore or discard the draft above to reconnect to the cloud'), 5000); setMode('edit'); return }
    if (cloudResuming) { // 이미 잇는 중이다(띠에서 [연결]을 눌렀거나 자동 연결): 그것을 기다린다. 못 이어도 편집은 임시본으로 이어간다
      const r = await cloudResuming.done
      if (r === null) return // 띠의 [중단]을 눌렀다: 보기 모드에 머문다
      if (!r && !F.handle) toast(tt("Couldn't connect to the cloud, so edits are kept in this browser for now. Click the status indicator to reconnect."), 5000)
      setMode('edit')
      return
    }
    // 묻지 않고 다시 잇지 않는다: 이으면 화면이 클라우드의 내용으로 바뀌는데, 다른 문서를 가져오려고 편집을 켰을 수도 있다.
    // 연결 안내에서 고른다 — 그 클라우드 파일에 다시 연결(기본) · 연결 없이 편집 · 다른 저장 대상(파일 · 서버)
    if ((await connectFlow('edit')) !== null) setMode('edit')
    return
  }
  // http(s)로 연 페이지: 그 서버가 WebDAV 쓰기를 받으면 서버의 이 파일에 잇는다(sync-dav.js). 로그인이 필요하면 이때 브라우저가 묻는다
  if (await davDetect(true)) {
    if (!davOff() && (await davConnect(true))) { setMode('edit'); return }
    if ((await connectFlow('edit', true)) !== null) setMode('edit') // 연결을 끊어 두었거나 잇지 못했다: 연결 안내에서 고른다
    return
  }
  if (!hasFsa) {
    setMode('edit')
    toast(tt("This browser can't write to files directly. Connect to cloud from the document menu, or press Ctrl+S after editing to download a new file."), 6000)
    return
  }
  const re = await rememberedHandle()
  if (re && (await adopt(re, true, false, true))) { setMode('edit'); return } // 다른 폴더의 같은 이름 파일이면 파일 선택으로
  if ((await connectFlow('edit', true)) !== null) setMode('edit') // 연결했거나 연결 없이 편집을 골랐다(서버에는 위에서 물었다)
}
async function exitEdit() {
  setMode('view')
  if (F.handle && dirty()) await flush()
  else if (window.offidiaMobile) await window.offidiaMobile.finishSave()
  else if (!F.handle && dirty()) toast(tt('You have unsaved changes. Press Ctrl+S to save.'), 4000)
}
/**
 * 묻지 않고 이어 온 문서(S.carried: 기억해 둔 연결이 불러온 다른 곳의 문서)를 버리고 이 HTML 파일에 든 문서로 돌아간다.
 * 그쪽에 쓰던 변경은 먼저 마저 쓰고 연결을 끊는다(그쪽 내용은 지우지 않는다). 클라우드면 다음에 열 때도 다시 잇지 않는다.
 */
async function discardCarried() {
  const c = S.carried
  if (!c) return
  const go = await modal({ title: tt('Discard carried-over document'),
    body: tt('The document on screen was carried over from {from}; it isn’t the document in this HTML file. Disconnect and go back to this file’s document? What’s saved in {from} won’t be deleted.', { from: c.from }),
    actions: [{ label: tt('Cancel'), value: false }, { label: tt('Discard and use this file’s document'), value: true, danger: true }] })
  if (!go || S.carried !== c) return
  endRun()
  if (F.handle && dirty() && !F.conflict) { try { await flush() } catch { /* 그쪽에 못 쓴 변경은 함께 버린다 */ } }
  const cloud = c.cloud || !!(F.handle && F.handle.cloud)
  disconnect(false)
  if (cloud) cloudForget()
  clearDraft()
  closeMenu(); hideFmt()
  S.doc = bootDoc() || starterDoc('new-' + cyrb53(location.origin + location.pathname).toString(36))
  S.undo = []; S.redo = [] // 실행 취소로 버린 문서가 되살아나 이 파일에 저장되지 않게
  S.rev++
  S.savedRev = S.rev
  S.carried = null
  if (!pageById(S.pageId)) S.pageId = S.doc.home
  setHash(S.pageId, true)
  if (S.mode === 'edit') setMode('view'); else renderAll()
  toast(tt('Back to this file’s document'))
}
/**
 * 문서 메뉴 "새 문서…": 빈 문서에서 새로 시작한다. 새 문서는 새 docId를 받은 독립된 문서로, 파일 · 클라우드 연결이 모두 끊긴 채
 * 시작한다. 이 HTML 파일에 기억해 둔 연결(파일 핸들 · 클라우드 파일)도 새 문서에는 이어지지 않는다(cloudHome을 새 문서의 것으로).
 * 지금 문서와 그 연결은 지우지 않는다: 연결된 곳에 쓰던 변경은 마저 쓰고, 저장하지 못한 변경은 임시본으로 남긴다.
 * 그래서 이 HTML 파일을 다시 열면 원래 문서와 연결로 돌아오고, 남긴 임시본도 복구할 수 있다.
 * 새 문서는 저장할 때 새 HTML 파일이나 클라우드에 처음 저장한다(connectFlow → newDocSaveFlow).
 */
async function startNewDocument() {
  if (window.offidiaMobile) return window.offidiaMobile.newDocument()
  const target = F.handle ? handleLabel(F.handle) : ''
  const keep = target ? tt('The current document stays as saved in {target}.', { target })
    : dirty() ? tt('Unsaved changes to the current document are kept as a draft in this browser; reopen this HTML file to recover them.')
      : tt('The current document stays in this HTML file.')
  const yes = await modal({ title: tt('New document'), body: h('div', null,
    h('p', null, tt('Start over from a blank document. The new document stands on its own with no file or cloud connection, and is first saved to a new file or the cloud when you save it.')),
    h('p', null, keep)),
  actions: [{ label: tt('Cancel'), value: false }, { label: tt('Start from blank'), value: true, primary: true }] })
  if (!yes) return
  endRun()
  if (F.handle && dirty() && !F.conflict) { try { await flush() } catch { /* 못 쓴 변경은 아래 임시본으로 남긴다 */ } }
  if (dirty()) { clearTimeout(draftTimer); draftPut() } // 이 파일을 다시 열면 복구 띠가 뜬다
  disconnect(false) // 지금 문서의 연결은 기억한 채 끊는다: 이 HTML 파일을 다시 열면 원래대로 이어진다
  if (PEEK) dropPeek()
  closeMenu(); closePop(); hideFmt(); hideGutter()
  const home = newPage('')
  S.doc = normalizeDoc({ format: FORMAT, version: 1, docId: uuid(), title: tt('New document'), home: home.id, modified: nowIso(), pages: [home] })
  cloudHome = S.doc.docId // 클라우드 연결도 새 문서의 것만 찾는다
  S.detached = true
  S.carried = null
  S.undo = []; S.redo = [] // 실행 취소로 지금 문서가 되살아나 새 문서의 저장 대상에 쓰이지 않게
  S.rev++
  S.savedRev = S.rev // 아직 쓴 것이 없다: 빈 문서를 그냥 닫아도 묻지 않는다
  S.expanded = new Set([home.id])
  S.pageId = home.id
  if (S.mode !== 'edit') setMode('edit') // 보기 모드라도 연결을 묻지 않고 바로 편집한다
  go(home.id, { replace: true, focusTitle: true })
  if (MONGO.on) {
    try { await mongoCreateForNewDoc(S.doc); toast(tt('New document started. Saved to MongoDB.'), 4000) }
    catch { toast(tt('New document started. Could not save to the server.'), 4000) }
    return
  }
  toast(tt('Started a new document. Press Ctrl+S to save it.'), 4000)
}
async function saveNow() {
  endRun()
  if (F.handle) { await flush(); if (!dirty() && !F.conflict) toast(tt('Saved')); return }
  if (window.offidiaMobile) return window.offidiaMobile.finishSave(true)
  if (hasFsa || davMaybe()) {
    // 연결 안내에서 고른다: 파일에 연결(실시간 저장) · 사본 다운로드 · 취소(아무것도 하지 않는다)
    const r = await connectFlow('save')
    if (r) { if (S.mode !== 'edit') setMode('edit') } else if (r === false) await downloadCopy()
    return
  }
  await downloadCopy()
}
const fileSafe = (s) => s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'offidia'
async function downloadCopy() {
  if (window.offidiaMobile && !F.shell) {
    void window.offidiaMobile.downloadCopy().catch(error => toast(error.message, 5000))
    return
  }
  if (MONGO.on) await mongoMaterializeAssets()
  let o, data
  try { o = docOut(F.shell || pristineShell(), S.doc); data = await docOutData(o) } catch (err) {
    if (docTooBigErr(err)) { void docTooBig('save'); return } // 문서 하나에 담을 수 있는 크기를 넘었다(doc-split.js)
    throw err
  }
  docSizeSeen(o.size)
  downloadHtml(data)
}
/** 지금 문서가 담긴 HTML 전체(글 · Blob)를 이 파일 이름으로 내려받는다. 연결된 곳이 없으면 그 파일이 곧 저장본이다. */
function downloadHtml(data) {
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type: 'text/html' })), download: (!S.detached && FILE_NAME) || fileSafe(S.doc.title) + '.html' })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  if (!F.handle && !window.offidiaMobile) { S.savedRev = S.rev; clearDraft(); renderStatus() }
}

// ---- 임시본: 파일에 쓸 수 없는 동안의 안전망 ------------------------------------------
// 클라우드 · 서버(WebDAV)에 연결된 동안에도 남긴다: 오프라인 · 로그인 만료로 올리지 못한 채 창을 닫아도 잃지 않게(올리면 지운다).
const draftWanted = () => !F.handle || !!F.handle.save
const draftKey = () => 'offidia:draft:' + S.doc.docId
let draftTimer = 0
/** 임시본을 남긴다. 큰 문서(자산을 자산 블록에 담는 문서 — core-fileformat.js)는 자산을 빼고 글만: 이 브라우저의 저장소에 들어가지 않는다.
 *  그 임시본을 복구하면 자산은 파일에서 온다(저장하지 못한 새 그림 · 파일은 잃는다). 글도 저장소보다 크면 남지 않는다(lsSet이 조용히 실패) */
function draftPut() {
  if (MONGO.on) { mongoDraftPut(); return }
  lsSet(draftKey(), { at: Date.now(), body: docText(S.doc, docAssetTotal(S.doc) > DOC_LIMIT.inline) })
}
function scheduleDraft() {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => { if (draftWanted() && dirty()) draftPut() }, 800)
}
function clearDraft() { clearTimeout(draftTimer); lsSet(draftKey(), null); if (MONGO.on) mongoDraftClear() }
/** 남은 임시본이 있으면 복구할지 묻는 띠를 띄운다. 띄웠으면 true */
function checkDraft() {
  if (MONGO.on) return false // 서버 초안은 부팅 때 조용히 적용된다 (sync-mongo.js)
  const d = lsGet(draftKey(), null)
  if (!d || typeof d.body !== 'string') return false
  const doc = parseDocText(d.body)
  if (!doc || docText(doc, true) === docText(S.doc, true)) { clearDraft(); return false } // 자산의 키는 글에 있다: 자산을 빼고 견준다
  showBanner('draft', [h('span', null, svgIcon('save')),
    h('span', { class: 'grow' }, tt('Unsaved changes were left in this browser ({time}).', { time: new Date(d.at).toLocaleString(UI_LOCALE) })),
    h('button', { onclick: () => { clearDraft(); hideBanner(); cloudAfterDraft(false) } }, tt('Discard')),
    h('button', { class: 'primary', onclick: () => {
      hideBanner(); endRun(); checkpoint()
      doc.assets = { ...S.doc.assets, ...doc.assets }
      S.doc = doc
      touched(); renderAll()
      if (F.handle) toast(tt('Draft restored. Saving to the connected location.'), 4000)
      else toast(tt('Draft restored. Connect to a file in edit mode, or press Ctrl+S to save.'), 5000)
      cloudAfterDraft(true)
    } }, tt('Restore'))])
  return true
}
function onDocChanged() {
  if (window.offidiaMobile && !F.handle) { window.offidiaMobile.changed(); return }
  if (MONGO.switching) return
  if (F.handle) scheduleWrite()
  if (draftWanted()) scheduleDraft()
  renderStatus()
}

