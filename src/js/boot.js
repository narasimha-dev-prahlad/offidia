// ---- 부팅 --------------------------------------------------------------------
async function resumeConnection(wantEdit, drafted = false) {
  if (MONGO.on) { if (wantEdit) setMode('edit'); return }
  if (cloudLink()) {
    // 클라우드에 이어 둔 파일. 이으면 화면이 클라우드 내용으로 바뀌므로 띠에서 먼저 묻는다(자동 연결을 허락했으면
    // 묻지 않고 잇되, 진행 상황과 [중단]을 띠에 보인다). 이 브라우저에 올리지 못한 임시본이 남아 있으면
    // 임시본 띠에서 복구하거나 버린 뒤에 묻는다(cloudAfterDraft).
    if (!drafted) cloudStartup(wantEdit)
    return
  }
  // http(s)로 연 페이지를 내준 서버가 WebDAV 쓰기를 받으면 서버의 이 파일에 묻지 않고 잇는다(sync-dav.js): 화면이 곧 방금 받은
  // 그 파일이라 바뀌는 것이 없다. 보기 모드에서도 다른 곳의 저장이 몇 초 안에 반영된다. 연결을 끊어 두었으면 잇지 않는다.
  if (davEligible() && (await davDetect(false))) {
    if (!davOff() && (await davConnect(false))) { if (wantEdit) setMode('edit'); return }
    renderStatus() // 잇지 않았다: 상태 표시가 "서버에 연결 안 됨"을 보이게
  }
  // 권한이 이미 "항상 허용"이면 묻지 않고 다시 연결된다 → 보기 모드에서도 파일 변경이 실시간으로 반영된다.
  const re = await rememberedHandle()
  const ok = !!re && (await adopt(re, false, false, true))
  if (wantEdit) {
    if (ok || !hasFsa) setMode('edit')
    else toast(tt('Click ✏️ Edit to keep editing'), 4000)
  }
}
async function boot(mobile) {
  let doc = null
  const broken = !mobile?.doc && !!BOOT_BLOCK && !(doc = bootDoc())
  const embedded = mobile?.doc || doc || starterDoc(broken ? uuid() : 'new-' + cyrb53(location.origin + location.pathname).toString(36))
  S.doc = embedded
  if (!mobile && !broken) { const sd = await mongoBootDoc(embedded); if (sd) S.doc = sd }
  cloudHome = S.doc.docId // 이 HTML 파일이 이어 붙을 클라우드 파일을 찾는 열쇠
  S.expanded = new Set(lsGet(expandKey(), [S.doc.home]))
  applyTheme()
  buildShell()
  bindEvents()
  moInit() // 움직임: 사본으로 사라지기, 누른 것 앞뒤 리스너
  popInit() // 펼친 팝업의 여는 단추를 다시 누르면 닫기만
  selInit() // 고르기 칸을 앱 메뉴로 펼치기
  dtInit() // 날짜·시간 칸을 앱 달력·시간 목록으로 펼치기
  S.pageId = (mobile ? pageById(mobile.page)?.id : pageFromHash()) || S.doc.home
  expandAncestors(S.pageId)
  setHash(S.pageId, true)
  renderAll()
  flushBlockJump()
  changeHooks.push(onDocChanged)
  if (MONGO.draftPending) { MONGO.draftPending = false; S.savedRev = S.rev - 1; void flush() }
  initInputExtras()
  if (mobile) return
  if (broken) {
    showBanner('broken', [h('span', null, svgIcon('triangle-alert')), h('span', { class: 'grow' },
      tt('Can’t read this file’s document block (#{id}), so a starter document is shown. Check the JSON in a text editor. While in this state, connecting to the file won’t overwrite it.', { id: DOC_BLOCK_ID }))])
    return
  }
  const drafted = checkDraft()
  void resumeConnection(lsGet(modeKey(), null) === 'edit', drafted)
  updInit() // 새 버전 확인과 배지(문서를 읽지 못한 상태에서는 하지 않는다: 업데이트가 시작 문서를 써 넣으면 안 된다)
}

