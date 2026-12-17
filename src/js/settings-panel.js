// ---- Settings popup: appearance, features, voice key, PWA install -------------------
function openSettingsPop(anchor) {
  void anchor
  const themeBtns = ['system', 'light', 'dark'].map((t) => h('button', { type: 'button', dataset: { setting: 'theme', theme: t },
    'aria-pressed': String(getTheme() === t), onclick: () => { setTheme(t); paintTheme() } }, THEME_LABEL[t]))
  function paintTheme() { for (const b of themeBtns) b.setAttribute('aria-pressed', String(getTheme() === b.dataset.theme)) }
  const dbl = h('input', { type: 'checkbox', dataset: { setting: 'edit-dblclick' },
    checked: lsGet('offidia:edit-dblclick', false) === true ? true : null,
    onchange: (e) => lsSet('offidia:edit-dblclick', e.target.checked ? true : null) })
  const voiceKey = h('input', { class: 'set-key', type: 'password', dataset: { setting: 'meta-asr-key' },
    'aria-label': tt('Voice transcription key'), placeholder: tt('Meta ASR key (this device only)'),
    value: lsGet('offidia:meta-asr-key', ''),
    onchange: (e) => { const v = e.target.value.trim(); lsSet('offidia:meta-asr-key', v || null) } })
  const installState = h('span', { class: 'x-note' })
  const installBtn = h('button', { type: 'button', dataset: { setting: 'install' }, onclick: async () => {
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
  const nativeRows = nativePlug ? [
    h('div', { class: 'set-sec' }, tt('Background monitoring')),
    h('div', { class: 'x-row' }, nativeStatus),
    h('div', { class: 'x-row' },
      h('button', { type: 'button', onclick: () => { nativePlug.openUsageAccessSettings?.().catch?.(() => {}) } }, tt('Usage access')),
      h('button', { type: 'button', onclick: () => { nativePlug.openBatterySettings?.().catch?.(() => {}) } }, tt('Battery')),
      h('button', { type: 'button', onclick: () => { try { window.Capacitor?.Plugins?.LocalNotifications?.changeExactNotificationSetting?.()?.catch?.(() => {}) } catch {} } }, tt('Exact alarms')),
      h('button', { type: 'button', onclick: async () => {
        if (typeof mongoApi !== 'function') { toast(tt('Send test notification unavailable')); return }
        try { const r = await mongoApi('/api/push/test', { method: 'POST', json: {} }); const okRes = r && r.enabled !== false && Array.isArray(r.results) && r.results.length > 0 && r.results.every((x) => x.ok); toast(okRes ? tt('Test notification sent') : tt('Test notification failed')) }
        catch (e) { toast((e && e.message) || tt('Test notification failed')) }
      } }, tt('Send test notification'))),
  ] : []
  if (nativePlug && typeof nativePlug.status === 'function') nativePlug.status().then((s) => {
    nativeStatus.textContent = [tt('Usage access') + ': ' + (s.usageAccess ? '✓' : '—'), tt('Exact alarms') + ': ' + (s.exactAlarm ? '✓' : '—'), tt('Battery') + ': ' + (s.batteryIgnored ? '✓' : '—'), tt('Monitor') + ': ' + (s.serviceRunning ? '✓' : '—')].join(' · ')
  }).catch(() => {})
  if (matchMedia('(display-mode: standalone)').matches) { installBtn.disabled = true; installState.textContent = tt('Installed') }
  else if (window.__pwaInstallEvent) installBtn.disabled = false
  else { installBtn.disabled = true; installState.textContent = tt('Install not available in this browser') }
  const body = h('div', { class: 'x-form set-form' },
    h('div', { class: 'set-sec' }, tt('Appearance')),
    h('div', { class: 'set-seg' }, themeBtns),
    h('div', { class: 'set-sec' }, tt('Features')),
    h('label', { class: 'x-row' }, tt('Double-click to edit'), dbl),
    h('div', { class: 'set-sec' }, tt('Voice')),
    voiceKey,
    h('p', { class: 'x-note' }, tt('Stored only on this device.')),
    h('div', { class: 'set-sec' }, tt('App')),
    h('div', { class: 'x-row' }, installBtn, installState),
    ...nativeRows)
  setTimeout(() => { if (window.__pwaInstallEvent && !matchMedia('(display-mode: standalone)').matches) { installBtn.disabled = false; installState.textContent = '' } }, 800) // prompt may arrive while panel open
  modal({ title: tt('Settings'), body, actions: [{ label: tt('Close'), value: true, primary: true }] })
}
