// ---- Global events ---------------------------------------------------------------
function bindEvents() {
  bindDbEvents()
  bindBlockEvents()
  ui.page.addEventListener('input', onInput)
  ui.page.addEventListener('compositionstart', () => { composing = true })
  ui.page.addEventListener('compositionend', (e) => {
    composing = false
    const el = editableOf(e.target)
    setTimeout(() => { // Skip when the next character's composition has just started (it returns when that composition ends)
      if (composing || !el || !document.contains(el) || S.mode !== 'edit') return
      const b = blockById(el.dataset.edit)
      if (b && b.type === 'code') { syncEditable(el); highlightLive(el, b) }
    }, 0)
  })
  ui.page.addEventListener('keydown', onKeydown)
  ui.page.addEventListener('paste', onPaste)
  ui.page.addEventListener('click', onPageClick)
  ui.page.addEventListener('dblclick', (e) => {
    if (S.mode === 'edit') return
    if (lsGet('offidia:edit-dblclick', false) !== true) return
    if (e.target.closest?.('img,a,input,textarea,select,button,.gutter')) return
    const blk = e.target.closest?.('.blk[data-id]')
    Promise.resolve(enterEdit()).then(() => {
      if (!blk) return
      const el = document.querySelector(`.blk[data-id="${blk.dataset.id}"] .txt, .blk[data-id="${blk.dataset.id}"] textarea`)
      if (!el) return
      try { el.focus() } catch { return }
      try { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r) } catch { /* textarea focus suffices */ }
    }).catch(() => {})
  })
  ui.page.addEventListener('dragstart', (e) => { if (S.mode === 'edit' && e.target.nodeType === 1 && e.target.closest('img')) e.preventDefault() }) // Blocks move by their handle
  ui.page.addEventListener('beforeinput', (e) => {
    if (e.target.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(e.target.type || '')) return
    hideGutter() // Typing: the gutter must never sit next to the caret while text is being entered
    if (e.inputType === 'historyUndo') { e.preventDefault(); undo() }
    else if (e.inputType === 'historyRedo') { e.preventDefault(); redo() }
    else if (!onBeforeInputKey(e)) preInput = captureCaret()
  })
  ui.scroller.addEventListener('mousedown', onScrollerMouseDown)
  ui.scroller.addEventListener('mousemove', onScrollerMove)
  let tapStart = null // Touch: tap in the left padding strip reveals the block gutter (mouse path above never fires on touch)
  ui.scroller.addEventListener('pointerdown', (e) => { tapStart = e.pointerType !== 'mouse' ? { x: e.clientX, y: e.clientY, t: performance.now() } : null })
  ui.scroller.addEventListener('pointerup', (e) => {
    if (!tapStart || e.pointerType === 'mouse') return
    const quick = performance.now() - tapStart.t < 300 && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 10
    tapStart = null
    if (!quick || e.target.closest?.('.gutter')) return
    if (sideNarrow() && matchMedia('(hover: none)').matches) { // Right gutter: a tap anywhere on the block text reveals it (gutter sits in freed right padding)
      if (e.target.closest?.('.blk') && !e.target.closest('button,a,input,select,textarea,.marker,.gutter')) onScrollerMove(e)
      return
    }
    if (e.clientX > ui.blocks.getBoundingClientRect().left - 4) return // Padding strip only: a tap on the text itself places the caret, never reveals the gutter over it
    onScrollerMove(e)
  })
  document.addEventListener('selectionchange', syncUiUpdate) // Border and bar on the synced block holding the caret
  ui.scroller.addEventListener('mouseleave', () => hideGutter())
  ui.tree.addEventListener('pointerdown', onTreePointerDown)
  bindSideEvents()
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; showDropCover() } })
  window.addEventListener('drop', onWindowDrop)
  window.addEventListener('hashchange', onHashChange)
  window.addEventListener('popstate', onHashChange)
  window.addEventListener('resize', () => { closeMenu(); hideGutter() })
  ui.scroller.addEventListener('scroll', () => {
    if (!document.activeElement?.matches('.viewer-zoom-control input')) closeMenu()
    if (!BD) hideGutter()
    if (fmtEl && !fmtLink) updateFmt()
  }, { passive: true })
  let fmtFrame = 0, vvPrevH = visualViewport ? visualViewport.height : innerHeight
  const syncKbViewport = () => {
    const vv = visualViewport
    if (!vv) return
    const kb = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))
    const open = kb > 60
    document.body.classList.toggle('kb-open', open)
    if (open) {
      document.documentElement.style.setProperty('--kb-h', kb + 'px')
      document.documentElement.style.setProperty('--vv-h', Math.round(vv.height) + 'px')
    } else {
      document.documentElement.style.removeProperty('--kb-h')
      document.documentElement.style.removeProperty('--vv-h')
    }
    const shrunk = vv.height < vvPrevH - 40
    vvPrevH = vv.height
    if (shrunk && S.mode === 'edit') {
      const ae = editableOf(document.activeElement)
      if (ae && ui.page.contains(ae)) requestAnimationFrame(() => ensureCaretVisible(ae, 44))
    }
  }
  document.addEventListener('selectionchange', () => { cancelAnimationFrame(fmtFrame); fmtFrame = requestAnimationFrame(updateFmt) })
  visualViewport?.addEventListener('resize', () => { syncKbViewport(); hideGutter(); cancelAnimationFrame(fmtFrame); fmtFrame = requestAnimationFrame(updateFmt) }) // Soft keyboard shrinks the visual viewport: keep the format bar & caret on screen, drop the gutter
  visualViewport?.addEventListener('scroll', syncKbViewport)
  ui.page.addEventListener('focusin', (e) => {
    if (S.mode !== 'edit') return
    const ae = editableOf(e.target)
    if (ae) setTimeout(() => ensureCaretVisible(ae, 44), 260) // Catch keyboards that finish animating after focus
  })
  document.addEventListener('mousedown', (e) => {
    if (menu && !menu.el.contains(e.target) && e.target !== blockCmd?.input) closeMenu()
    if (fmtEl && fmtLink && !fmtEl.contains(e.target)) hideFmt()
  })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollDisk() })
  document.addEventListener('keydown', (e) => {
    if ($('.modal-back')) return
    if (e.target === blockCmd?.input && (e.isComposing || e.keyCode === 229)) return
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey, k = (e.key || '').toLowerCase()
    if (mod && k === 's' && !e.shiftKey) { e.preventDefault(); saveNow(); return } // Ctrl+Shift+S is strikethrough
    if (mod && (k === 'p' || (k === 'k' && !e.defaultPrevented))) { e.preventDefault(); openSearch(); return }
    if (mod && e.key === '\\') { e.preventDefault(); toggleSidebar(); return }
    if (globalShortcut(e)) return
    const undoTgtOk = e.target.tagName !== 'INPUT' || ['checkbox', 'radio', 'button', 'submit', 'reset'].includes(e.target.type || '') // Checkbox/buttons take no text: undo must work after ticking a to-do
    if ((S.mode === 'edit' || S.undo.length || S.redo.length) && mod && (k === 'z' || k === 'y') && undoTgtOk) {
      e.preventDefault()
      if (k === 'y' || e.shiftKey) redo(); else undo()
      return
    }
    if (e.defaultPrevented) return
    if (menuKeydown(e)) return
    if (e.key === 'Escape' && pop) { e.preventDefault(); closePop(); return }
    if (sink && e.target === sink && blockSelKeydown(e)) return
    if (dbKeydown(e)) return
    if (e.key === 'Escape') hideFmt()
  })
  window.addEventListener('beforeunload', (e) => {
    if (!dirty() || S.reloading) return // S.reloading: a language change left a change behind and is reopening
    if (F.handle) flush()
    e.preventDefault()
    e.returnValue = ''
  })
}

