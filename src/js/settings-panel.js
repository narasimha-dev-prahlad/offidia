// ---- Settings popup: appearance, features, voice key, PWA install -------------------
function openSettingsPop(anchor) {
  void anchor
  const themeIcons = { system: 'monitor', light: 'sun', dark: 'moon' }
  const themeBtns = ['system', 'light', 'dark'].map((t) => h('button', { type: 'button', dataset: { setting: 'theme', theme: t },
    'aria-pressed': String(getTheme() === t), onclick: () => { setTheme(t); paintTheme() } }, svgIcon(themeIcons[t]), THEME_LABEL[t]))
  function paintTheme() { for (const b of themeBtns) b.setAttribute('aria-pressed', String(getTheme() === b.dataset.theme)) }
  const dbl = h('input', { type: 'checkbox', dataset: { setting: 'edit-dblclick' },
    checked: lsGet('offidia:edit-dblclick', false) === true ? true : null,
    onchange: (e) => lsSet('offidia:edit-dblclick', e.target.checked ? true : null) })
  const voiceNote = h('p', { class: 'x-note set-note' }, tt('Stored encrypted on the server, tied to your sign-in.'))
  let voiceDirty = false
  const voiceKey = h('input', { class: 'set-key', type: 'password', dataset: { setting: 'meta-asr-key' },
    'aria-label': tt('Voice transcription key'), placeholder: tt('Meta ASR key (saved to your account)'),
    value: metaAsrKey(),
    oninput: () => { voiceDirty = true },
    onchange: async (e) => {
      const v = e.target.value.trim()
      metaAsrSetKey(v) // memory only; never localStorage
      if (typeof mongoApi !== 'function' || !MONGO.on) return // file mode: session memo only, no server to save to
      try { await mongoApi('/api/settings/voice-key', { method: 'PUT', json: { key: v } }) }
      catch { toast(tt('Could not save voice key')) }
    } })
  void metaAsrLoadKey().then(() => { if (!voiceDirty && !voiceKey.value) voiceKey.value = metaAsrKey() }).catch(() => {})
  const installState = h('span', { class: 'x-note' })
  const installBtn = h('button', { class: 'set-install', type: 'button', dataset: { setting: 'install' }, onclick: async () => {
    const ev = window.__pwaInstallEvent
    if (!ev) return
    ev.prompt()
    let outcome = ''
    try { outcome = (await ev.userChoice)?.outcome || '' } catch { /* prompt outcome unavailable */ }
    window.__pwaInstallEvent = null
    installBtn.disabled = true
    installState.textContent = outcome === 'accepted' ? tt('Installed') : tt('Install not available in this browser')
  } }, tt('Install app'))
  const nativePlug = (() => { try { return window.Capacitor?.Plugins?.OffidiaNative || null } catch { return null } })()
  const nativeStatus = h('span', { class: 'x-note' })
  const sec = (icon, label, ...kids) => h('section', { class: 'set-card' }, h('div', { class: 'set-sec' }, svgIcon(icon), label), ...kids)
  const nativeRows = nativePlug ? [sec('zap', tt('Background monitoring'),
    h('div', { class: 'set-status' }, nativeStatus),
    h('div', { class: 'set-chips' },
      h('button', { class: 'set-chip', type: 'button', onclick: () => { nativePlug.openUsageAccessSettings?.().catch?.(() => {}) } }, tt('Usage access')),
      h('button', { class: 'set-chip', type: 'button', onclick: () => { nativePlug.openBatterySettings?.().catch?.(() => {}) } }, tt('Battery')),
      h('button', { class: 'set-chip', type: 'button', onclick: () => { try { window.Capacitor?.Plugins?.LocalNotifications?.changeExactNotificationSetting?.()?.catch?.(() => {}) } catch {} } }, tt('Exact alarms')),
      h('button', { class: 'set-chip', type: 'button', onclick: async () => {
        if (typeof mongoApi !== 'function') { toast(tt('Send test notification unavailable')); return }
        try { const r = await mongoApi('/api/push/test', { method: 'POST', json: {} }); const okRes = r && r.enabled !== false && Array.isArray(r.results) && r.results.length > 0 && r.results.every((x) => x.ok); toast(okRes ? tt('Test notification sent') : tt('Test notification failed')) }
        catch (e) { toast((e && e.message) || tt('Test notification failed')) }
      } }, tt('Send test notification'))))] : []
  if (nativePlug && typeof nativePlug.status === 'function') nativePlug.status().then((s) => {
    nativeStatus.textContent = [tt('Usage access') + ': ' + (s.usageAccess ? '✓' : '—'), tt('Exact alarms') + ': ' + (s.exactAlarm ? '✓' : '—'), tt('Battery') + ': ' + (s.batteryIgnored ? '✓' : '—'), tt('Monitor') + ': ' + (s.serviceRunning ? '✓' : '—')].join(' · ')
  }).catch(() => {})
  if (matchMedia('(display-mode: standalone)').matches) { installBtn.disabled = true; installState.textContent = tt('Installed') }
  else if (window.__pwaInstallEvent) installBtn.disabled = false
  else { installBtn.disabled = true; installState.textContent = tt('Install not available in this browser') }
  const storageVal = h('div', { class: 'set-status' })
  const storageSec = sec('database', tt('Storage'), storageVal)
  // Real R2 bucket usage only (GET /api/storage serves the server-side Mongo counter). No server/R2 = no card, never a constant.
  if (typeof mongoApi === 'function') mongoApi('/api/storage').then((r) => {
    if (!r || !r.enabled) { storageSec.remove(); return }
    const units = ['B', 'KB', 'MB', 'GB', 'TB']
    let v = Number(r.bytes || 0), i = 0
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
    storageVal.textContent = tt('Storage: {size} used', { size: (i ? v.toFixed(2) : String(Math.round(v))) + ' ' + units[i] })
  }).catch(() => storageSec.remove())
  else storageSec.remove()
  const body = h('div', { class: 'x-form set-form' },
    sec('palette', tt('Appearance'), h('div', { class: 'set-seg' }, themeBtns)),
    sec('sparkles', tt('Features'), h('label', { class: 'x-row set-row' }, tt('Double-click to edit'), dbl)),
    sec('mic', tt('Voice'), voiceKey, voiceNote),
    sec('download', tt('App'), h('div', { class: 'x-row set-install-row' }, installBtn, installState)),
    storageSec,
    ...nativeRows)
  setTimeout(() => { if (window.__pwaInstallEvent && !matchMedia('(display-mode: standalone)').matches) { installBtn.disabled = false; installState.textContent = '' } }, 800) // prompt may arrive while panel open
  modal({ title: tt('Settings'), body, actions: [{ label: tt('Close'), value: true, primary: true }], onOpen: ({ el }) => el.querySelector('.modal')?.classList.add('set-modal') })
}
