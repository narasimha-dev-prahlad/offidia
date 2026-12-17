// ---- Dialogs and toasts -----------------------------------------------------------
/** actions: [{label, value, primary, danger, run}] — run executes immediately inside the click (user gesture).
 *  onOpen({ el, close }): called once after showing. close(v) closes without a button (e.g. when pending work finishes).
 *  canDismiss(): optional guard — while it returns false, Escape/backdrop do not dismiss (programmatic close still works). */
function modal({ title, body, actions = [{ label: tt('OK'), value: true, primary: true }], onOpen, canDismiss }) {
  closeMenu(); hideFmt()
  return new Promise((resolve) => {
    let done = false
    const finish = (v) => { if (done) return; done = true; closeMenu(); back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v) }
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (canDismiss && !canDismiss()) return; finish(null) } }
    const btns = actions.map((a) => h('button', { class: a.primary ? 'primary' : a.danger ? 'danger' : null,
      onclick: () => finish(a.run ? a.run() : a.value === undefined ? null : a.value) }, ico(a.label)))
    const back = h('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === back && !(canDismiss && !canDismiss())) finish(null) } },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('h2', null, title),
        typeof body === 'string' ? h('p', null, body) : body, h('div', { class: 'acts' }, btns)))
    document.body.append(back)
    document.addEventListener('keydown', onKey, true)
    const i = actions.findIndex((a) => a.primary)
    ;(btns[i >= 0 ? i : btns.length - 1] || back).focus()
    if (onOpen) onOpen({ el: back, close: finish })
  })
}
let toastEl = null, toastTimer = 0
function toast(msg, ms = 2800) {
  if (!toastEl) { toastEl = h('div', { class: 'toast', role: 'status' }); document.body.append(toastEl) }
  toastEl.textContent = msg
  toastEl.classList.remove('mo-leaving')
  if (!toastEl.hidden) moBump(toastEl) // new text on a visible toast: bump it again slightly
  toastEl.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => moHide(toastEl), ms)
}
function hideToast() { clearTimeout(toastTimer); if (toastEl && !toastEl.hidden) moHide(toastEl) }
function copyText(text, msg) {
  const fallback = () => {
    const ta = h('textarea', { style: 'position:fixed;opacity:0' })
    ta.value = text; document.body.append(ta); ta.select()
    try { document.execCommand('copy'); toast(msg) } catch { toast(tt("Couldn't copy.")) }
    ta.remove()
  }
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(() => toast(msg), fallback)
  else fallback()
}


// ---- Hint tooltip (dark, a couple of lines, Notion-like): appears below shortly after hovering ------------------------------
// Pass only fixed strings written in code as html (emphasis with <b>). Hides immediately on press or drag start.
let tipEl = null, tipTimer = 0
function hoverTip(el, html) {
  el.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch' || e.buttons) return
    clearTimeout(tipTimer)
    tipTimer = setTimeout(() => showTip(el, html), 400)
  })
  el.addEventListener('pointerleave', hideTip)
}
function showTip(el, html) {
  hideTip()
  if (!el.isConnected) return
  tipEl = h('div', { class: 'hint-tip', role: 'tooltip' })
  tipEl.innerHTML = html
  document.body.append(tipEl)
  const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, ht = tipEl.offsetHeight
  const top = r.bottom + 8 + ht > innerHeight - 8 ? r.top - ht - 8 : r.bottom + 8
  tipEl.style.left = Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))) + 'px'
  tipEl.style.top = Math.round(top) + 'px'
  for (const t of ['pointerdown', 'keydown', 'wheel']) addEventListener(t, hideTip, { capture: true, once: true })
}
function hideTip() {
  clearTimeout(tipTimer)
  if (tipEl) { tipEl.remove(); tipEl = null }
}
