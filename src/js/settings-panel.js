// ---- Settings popup: appearance, features, voice key, PWA install -------------------
function openSettingsPop(anchor) {
  void anchor
  let closeSettings = null // Captured in onOpen below; Import closes Settings first so the two modals never stack
  const themeIcons = { system: 'monitor', light: 'sun', dark: 'moon' }
  const themeBtns = ['system', 'light', 'dark'].map((t) => h('button', { type: 'button', dataset: { setting: 'theme', theme: t },
    'aria-pressed': String(getTheme() === t), onclick: () => { setTheme(t); paintTheme() } }, svgIcon(themeIcons[t]), THEME_LABEL[t]))
  function paintTheme() { for (const b of themeBtns) b.setAttribute('aria-pressed', String(getTheme() === b.dataset.theme)) }
  const dbl = h('input', { type: 'checkbox', dataset: { setting: 'edit-dblclick' },
    checked: lsGet('offidia:edit-dblclick', false) === true ? true : null,
    onchange: (e) => lsSet('offidia:edit-dblclick', e.target.checked ? true : null) })
  const st = h('input', { type: 'checkbox', dataset: { setting: 'single-text' },
    onchange: (e) => { lsSet('offidia:single-text', e.target.checked ? true : null); clearBlockSel(); hideGutter(); renderPage() } })
  const stLock = h('input', { type: 'checkbox', dataset: { setting: 'single-text-lock' },
    checked: lsGet('offidia:single-text-lock', false) === true ? true : null,
    onchange: (e) => { lsSet('offidia:single-text-lock', e.target.checked ? true : null); stPaint(); clearBlockSel(); hideGutter(); renderPage() } })
  const remSpeak = h('input', { type: 'checkbox', dataset: { setting: 'remind-speak' },
    checked: (typeof remindSpeakOn === 'function' ? remindSpeakOn() : true) ? true : null,
    onchange: (e) => { lsSet(typeof RM_SPEAK_KEY === 'string' ? RM_SPEAK_KEY : 'offidia:remind-speak', e.target.checked ? null : false) } })
  function stPaint() { // The lock disables the global toggle and shows it off without clearing the stored pref
    st.disabled = lsGet('offidia:single-text-lock', false) === true
    st.checked = !st.disabled && lsGet('offidia:single-text', false) === true
  }
  stPaint()
  const voiceNote = h('p', { class: 'x-note set-note' }, tt('Stored encrypted on the server, tied to your sign-in.'))
  const voiceKey = h('input', { class: 'set-key', type: 'password', dataset: { setting: 'meta-asr-key' },
    'aria-label': tt('Voice transcription key'), placeholder: tt('Meta ASR key (saved to your account)'),
    onpaste: () => setTimeout(() => { voiceKey.value = voiceKey.value.trim(); voiceKey.dispatchEvent(new Event('change', { bubbles: true })) }, 30),
    onchange: async (e) => {
      const v = e.target.value.trim()
      e.target.value = '' // clear pasted copy from the page at once; key goes to server only, never back
      if (typeof mongoApi !== 'function' || !MONGO.on) return // file mode: session memo only, no server to save to
      try { await mongoApi('/api/settings/voice-key', { method: 'PUT', json: { key: v } }) }
      catch (err) { toast(err && err.status === 503 ? tt('Voice key storage not configured on server') : tt('Could not save voice key')) }
    } })
  if (typeof mongoApi === 'function' && typeof MONGO !== 'undefined' && MONGO.on) mongoApi('/api/settings/voice-key').then((r) => { if (r && r.hasKey) voiceNote.textContent = tt('Voice key saved to your account') }).catch(() => { /* offline: default note stands */ })
  const geminiState = h('span', { class: 'x-note gemini-state' })
  const geminiStatus = [h('span', { class: 'x-note gemini-key-status' }), h('span', { class: 'x-note gemini-key-status' })]
  const transcribeModel = h('select', { class: 'set-key', dataset: { setting: 'transcription-model' }, 'aria-label': tt('Transcription model'),
    onchange: (e) => lsSet('offidia:transcribe-model', e.target.value === 'meta' ? null : e.target.value) },
    h('option', { value: 'meta' }, tt('Meta Muse (default)')),
    h('option', { value: 'gemini-transcribe-1' }, tt('Gemini Transcribe 1')),
    h('option', { value: 'gemini-3.5-transcribe' }, tt('Gemini 3.5 Transcribe')),
    h('option', { value: 'gemini-transcribe-live-1' }, tt('Gemini Transcribe Live 1')),
    h('option', { value: 'gemini-3.5-transcribe-live' }, tt('Gemini 3.5 Transcribe Live')))
  transcribeModel.value = typeof geminiTranscribePref === 'function' ? geminiTranscribePref() : 'meta'
  const geminiModeBtns = ['server', 'browser'].map((m) => h('button', { type: 'button', dataset: { setting: 'gemini-mode', mode: m },
    'aria-pressed': String((typeof geminiModePref === 'function' ? geminiModePref() : 'server') === m), onclick: () => { lsSet('offidia:gemini-mode', m === 'server' ? null : m); paintGeminiMode() } }, m === 'server' ? tt('Server') : tt('Browser')))
  function paintGeminiMode() { const cur = typeof geminiModePref === 'function' ? geminiModePref() : 'server'; for (const b of geminiModeBtns) b.setAttribute('aria-pressed', String(b.dataset.mode === cur)) }
  const transcribeHint = h('p', { class: 'x-note set-note' }, tt('Microphone dictation records first, then transcribes the whole clip when you stop.'))
  const geminiPaint = () => {
    const count = typeof mdGeminiCount === 'number' ? mdGeminiCount : 0
    geminiState.textContent = count ? tt('{n} Gemini key(s) saved to your account', { n: count }) : tt('No Gemini key saved yet — paste one to enable transcription')
    geminiStatus.forEach((el, i) => { el.textContent = count > i ? '✓ ' + tt('Saved') : '' })
    for (const o of transcribeModel.options) if (o.value !== 'meta') o.disabled = !count // Gemini models need a saved key
  }
  const geminiInputs = [0, 1].map((i) => h('input', { class: 'set-key', type: 'password', dataset: { setting: 'gemini-key-' + i },
    'aria-label': tt('Gemini API key {n}', { n: i + 1 }), placeholder: tt('Gemini API key {n} (saved to your account)', { n: i + 1 }),
    onpaste: () => setTimeout(() => { geminiInputs[i].value = geminiInputs[i].value.trim(); geminiInputs[i].dispatchEvent(new Event('change', { bubbles: true })) }, 30),
    onchange: async (e) => {
      const v = e.target.value.trim()
      if (!v || typeof geminiAddKey !== 'function') return
      geminiStatus[i].textContent = tt('Saving…')
      const saved = await geminiAddKey(v, i)
      e.target.value = '' // clear pasted copy from the page at once; status line below confirms the save
      geminiStatus[i].textContent = ''
      geminiPaint()
      if (!saved.serverOk) { geminiStatus[i].textContent = tt('Could not save key to your account'); toast(tt('Could not save key to your account')) }
   } }))
  const geminiRows = geminiInputs.map((inp, i) => h('div', { class: 'gemini-key-row' }, h('label', { class: 'x-note gemini-key-label' }, tt('Gemini key {n}', { n: i + 1 })), inp, geminiStatus[i]))
  if (typeof geminiKeyStatus === 'function') void geminiKeyStatus().then(geminiPaint).catch(() => geminiPaint())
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
  const importBtn = h('button', { class: 'set-install', type: 'button', dataset: { setting: 'import' }, onclick: () => { if (typeof importBusy === 'function' && importBusy()) return; closeSettings?.(); openImportDialog() } }, tt('Import…'))
  const nativePlug = (() => { try { return window.Capacitor?.Plugins?.OffidiaNative || null } catch { return null } })()
  const nativeStatus = h('span', { class: 'x-note' })
  const sec = (icon, label, ...kids) => h('section', { class: 'set-card' }, h('div', { class: 'set-sec' }, svgIcon(icon), label), ...kids)
  const nativeOpen = (name, fail) => {
    const fn = nativePlug && nativePlug[name]
    if (typeof fn !== 'function') { toast(fail); return }
    Promise.resolve().then(() => fn.call(nativePlug)).catch(() => toast(fail))
  }
  const makeTestBtn = () => { const testBtn = h('button', { class: 'set-chip', type: 'button', onclick: async () => {
    if (testBtn.disabled) return
    if (typeof mongoFetch !== 'function' && typeof mongoApi !== 'function') { toast(tt('Send test notification unavailable')); return }
    testBtn.disabled = true
    try {
      const r = typeof mongoFetch === 'function' ? await mongoFetch('/api/push/test', { method: 'POST', json: {} }, 30000) : await mongoApi('/api/push/test', { method: 'POST', json: {} })
      const okRes = r && r.enabled !== false && Array.isArray(r.results) && r.results.some((x) => x.ok) // One live token delivered: stale rotated tokens (deleted server-side on send) must not fail the test
      const bad = r && Array.isArray(r.results) && r.results.find((x) => !x.ok)
      toast(okRes ? tt('Test notification sent') : bad ? tt('Test notification failed: {error}', { error: String(bad.error || 'send failed').slice(0, 120) }) : r && Array.isArray(r.results) && !r.results.length ? tt('No notification token registered yet') : tt('Test notification failed'))
    } catch (e) {
      if (e && e.name === 'AbortError') toast(tt('Test notification timed out. Check connection and try again.'))
      else if (e && e.status === 503) toast(tt('Push is not configured on the server'))
      else toast((e && e.message) || tt('Test notification failed'))
    }
    finally { testBtn.disabled = false }
  } }, tt('Send test notification')); return testBtn }
  const testBtn = makeTestBtn()
  const permChip = (alias, label) => h('button', { class: 'set-chip', type: 'button', onclick: () => { const fn = nativePlug && nativePlug.requestPerms; if (typeof fn !== 'function') { toast(tt('Permission prompt unavailable')); return } Promise.resolve().then(() => fn.call(nativePlug, { alias })).then(() => refreshNativeStatus()).catch(() => toast(tt('Permission prompt failed'))) } }, label)
  const nativeRows = nativePlug ? [sec('zap', tt('Background monitoring'),
    h('div', { class: 'set-status' }, nativeStatus),
    h('div', { class: 'set-chips' },
      h('button', { class: 'set-chip', type: 'button', onclick: () => nativeOpen('openUsageAccessSettings', tt('Could not open usage access settings')) }, tt('Usage access')),
      h('button', { class: 'set-chip', type: 'button', onclick: () => nativeOpen('openBatterySettings', tt('Could not open battery settings')) }, tt('Battery')),
      h('button', { class: 'set-chip', type: 'button', onclick: () => { const ln = window.Capacitor?.Plugins?.LocalNotifications; if (!ln || typeof ln.changeExactNotificationSetting !== 'function') { toast(tt('Could not open exact alarm settings')); return } Promise.resolve().then(() => ln.changeExactNotificationSetting()).catch(() => toast(tt('Could not open exact alarm settings'))) } }, tt('Exact alarms')),
      h('button', { class: 'set-chip', type: 'button', onclick: () => { const fn = nativePlug && nativePlug.openSpecialSettings; if (typeof fn !== 'function') { toast(tt('Could not open full-screen intent settings')); return } Promise.resolve().then(() => fn.call(nativePlug, { kind: 'fullScreen' })).catch(() => toast(tt('Could not open full-screen intent settings'))) } }, tt('Full screen')),
      permChip('notifications', tt('Notifications')),
      permChip('contacts', tt('Contacts')),
      permChip('calllog', tt('Call log')),
      testBtn))] : []
  // Web notifications: permission + FCM token. Without this row a web reminder had no path to grant permission, so closed-app push never registered.
  const pushStatus = h('div', { class: 'set-status' })
  const pushHint = h('p', { class: 'x-note set-note' })
  const allowBtn = h('button', { class: 'set-chip', type: 'button', dataset: { setting: 'notifications-allow' }, onclick: async () => { allowBtn.disabled = true; try { await fcmInit() } catch {} allowBtn.disabled = false; paintPush() } }, tt('Allow notifications'))
  function paintPush() {
    const supported = typeof Notification !== 'undefined' && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)
    const perm = supported ? Notification.permission : 'unsupported'
    pushStatus.textContent = perm === 'unsupported' ? tt('Notifications are not available in this browser')
      : perm === 'denied' ? tt('Notifications are blocked for this site')
      : perm === 'granted' ? (fcmToken() ? tt('On — this browser gets reminders even when the app is closed') : tt('Permission granted, but registration did not finish — tap Allow again'))
      : tt('Not allowed yet — allow notifications to get reminders when the app is closed')
    pushHint.textContent = perm === 'denied' ? tt('Allow Offidia in your browser site settings for this site, then try again here') : ''
    allowBtn.disabled = !supported || perm === 'denied'
  }
  paintPush()
  const pushSec = nativePlug ? [] : [sec('bell', tt('Notifications'), pushStatus, pushHint, h('div', { class: 'set-chips' }, allowBtn, makeTestBtn()))] // Web only; native rows already carry the test button
  function refreshNativeStatus() {
    if (!nativePlug || typeof nativePlug.status !== 'function') return
    nativePlug.status().then((s) => {
      nativeStatus.textContent = [tt('Usage access') + ': ' + (s.usageAccess ? '✓' : '—'), tt('Exact alarms') + ': ' + (s.exactAlarm ? '✓' : '—'), tt('Battery') + ': ' + (s.batteryIgnored ? '✓' : '—'), tt('Monitor') + ': ' + (s.serviceRunning ? '✓' : '—'), tt('Contacts') + ': ' + (s.contacts ? '✓' : '—'), tt('Call log') + ': ' + (s.callLog ? '✓' : '—'), tt('Full screen') + ': ' + (s.fullScreenIntent ? '✓' : '—')].join(' · ')
    }).catch(() => { nativeStatus.textContent = tt('Status unavailable') })
  }
  refreshNativeStatus()
  const refreshOnShow = () => { if (!document.hidden) { refreshNativeStatus(); paintPush() } } // Repaint after returning from browser site settings
  document.addEventListener('visibilitychange', refreshOnShow); window.addEventListener('focus', refreshOnShow)
  if (matchMedia('(display-mode: standalone)').matches) { installBtn.disabled = true; installState.textContent = tt('Installed') }
  else if (window.__pwaInstallEvent) installBtn.disabled = false
  else { installBtn.disabled = true; installState.textContent = tt('Install not available in this browser') }
  const appsStatus = h('div', { class: 'set-status' })
  const appsRefreshBtn = h('button', { class: 'set-chip', type: 'button', dataset: { setting: 'apps-refresh' }, onclick: async () => { appsRefreshBtn.disabled = true; appsStatus.textContent = tt('Syncing…'); try { if (typeof appsPlugin === 'function' && appsPlugin()) await refreshInstalledApps({ force: true }); else await fetchInstalledApps(); paintApps() } catch { /* ignore */ } appsRefreshBtn.disabled = false } }, tt('Refresh'))
  const appsClearBtn = h('button', { class: 'set-chip', type: 'button', dataset: { setting: 'apps-clear' }, onclick: async () => { if (typeof clearInstalledApps !== 'function') return; appsStatus.textContent = tt('Syncing…'); try { await clearInstalledApps() } catch { /* ignore */ } paintApps() } }, tt('Clear'))
  function paintApps() {
    if (typeof installedAppsSummary !== 'function') { appsStatus.textContent = tt('Phone app list unavailable'); return }
    const s = installedAppsSummary()
    appsStatus.textContent = s.devices ? tt('{n} apps on {devices} phone(s)', { n: s.total, devices: s.devices }) + ' · ' + s.names.join(', ') : tt('No phone apps synced yet — open the Offidia Android app once')
    appsClearBtn.hidden = !s.devices
  }
  paintApps()
  if (typeof fetchInstalledApps === 'function' && typeof mongoApi === 'function' && /^https?:$/.test(location.protocol)) void fetchInstalledApps().then(paintApps).catch(() => {})
  const appsSec = sec('phone', tt('Phone apps'), appsStatus, h('div', { class: 'set-chips' }, appsRefreshBtn, appsClearBtn))
  // Alexa Custom Skill pairing: server-backed link code, linked status, unlink (GET/POST/DELETE /api/alexa/*)
  const alexaServerOk = typeof mongoApi === 'function' && typeof MONGO !== 'undefined' && MONGO.on
  const alexaStatus = h('div', { class: 'set-status' })
  const alexaCode = h('div', { class: 'set-code', hidden: true })
  const alexaNote = h('p', { class: 'x-note set-note' })
  const alexaGenBtn = h('button', { class: 'set-chip', type: 'button', dataset: { setting: 'alexa-link' }, onclick: async () => {
    if (!alexaServerOk) return
    alexaGenBtn.disabled = true
    try {
      const docId = (typeof MONGO !== 'undefined' && MONGO.docId) || (typeof S !== 'undefined' && S.doc && S.doc.docId) || ''
      const r = await mongoApi('/api/alexa/pair-code', { method: 'POST', json: { docId } })
      if (r && r.code) {
        alexaCode.textContent = r.code
        alexaCode.hidden = false
        alexaNote.textContent = tt('Say to Alexa: "Alexa, ask Offidia notes to link account {code}" — expires in 10 minutes.', { code: r.code })
      }
    } catch { toast(tt('Could not create Alexa link code')) }
    alexaGenBtn.disabled = false
  } }, tt('Generate link code'))
  const alexaUnlinkBtn = h('button', { class: 'set-chip', type: 'button', dataset: { setting: 'alexa-unlink' }, onclick: async () => {
    if (!alexaServerOk) return
    alexaUnlinkBtn.disabled = true
    try { await mongoApi('/api/alexa/link', { method: 'DELETE' }); alexaCode.hidden = true; alexaNote.textContent = ''; paintAlexa({ linked: false }); toast(tt('Alexa unlinked')) }
    catch { toast(tt('Could not unlink Alexa')) }
    alexaUnlinkBtn.disabled = false
  } }, tt('Unlink'))
  function paintAlexa(status) {
    if (!alexaServerOk) { alexaStatus.textContent = tt('Sign in to the server to link Alexa'); alexaGenBtn.disabled = true; alexaUnlinkBtn.hidden = true; return }
    const linked = !!(status && status.linked)
    alexaStatus.textContent = linked ? tt('Linked to {notebook}', { notebook: status.docTitle || status.docId || '' }) : tt('Not linked yet')
    alexaGenBtn.textContent = linked ? tt('Generate new code') : tt('Generate link code')
    alexaUnlinkBtn.hidden = !linked
  }
  paintAlexa(null)
  if (alexaServerOk) void mongoApi('/api/alexa/link').then(paintAlexa).catch(() => { /* offline: not linked text stands */ })
  const alexaSec = sec('link', tt('Alexa'), alexaStatus, alexaCode, alexaNote, h('div', { class: 'set-chips' }, alexaGenBtn, alexaUnlinkBtn))
  const GB = 1024 ** 3
  const storageVal = h('div', { class: 'set-status' })
  const storageBar = h('span', null)
  const storageSec = sec('database', tt('Storage'), storageVal, h('div', { class: 'storage-bar', 'aria-hidden': 'true' }, storageBar))
  // Quota is 10 GB. Used = live R2 total (GET /api/storage, server-side counter) when reachable, else the agreed approximate 9 GB so the card works offline too.
  const paintStorage = (bytes, approx) => {
    const gb = Math.min(Math.max(bytes, 0) / GB, 10)
    storageVal.textContent = approx ? tt('Storage: approx. {size} GB used of 10 GB', { size: gb.toFixed(1) }) : tt('Storage: {size} GB used of 10 GB', { size: gb.toFixed(2) })
    storageBar.style.width = Math.max(2, Math.min(100, (gb / 10) * 100)) + '%'
  }
  paintStorage(9 * GB, true)
  if (typeof mongoApi === 'function' && /^https?:$/.test(location.protocol)) mongoApi('/api/storage').then((r) => {
    if (r && r.enabled) paintStorage(Number(r.bytes || 0), false)
  }).catch(() => { /* Offline: keep the approximate line */ })
  const versionVal = h('div', { class: 'set-status', dataset: { setting: 'versions' } })
  const versionSec = sec('download', tt('Version'), versionVal)
  const paintVersions = async () => {
    const lines = [tt('App version') + ': v' + APP_VERSION + (window.__OFFIDIA_BUILD ? ' · ' + tt('Build') + ' ' + String(window.__OFFIDIA_BUILD).slice(0, 12) : '')]
    const host = typeof otaHost === 'function' ? otaHost() : null
    if (host) {
      let info = null
      try { info = await host.plugin?.init?.() } catch { /* version info unavailable */ }
      const otaVer = info && info.version ? 'v' + info.version : tt('Bundled with the app')
      lines.push(tt('OTA version') + ': ' + otaVer + (info && info.build ? ' · ' + tt('Build') + ' ' + String(info.build).slice(0, 12) : ''))
      const shell = info && (info.nativeVersion || info.shellVersion)
      if (shell) lines.push(tt('App shell version') + ': v' + shell)
    } else lines.push(tt('OTA version') + ': ' + tt('Not available on web'))
    const last = typeof OTA_LAST_KEY === 'string' ? lsGet(OTA_LAST_KEY, null) : null
    if (isObj(last) && last.version) lines.push(tt('Last OTA update') + ': v' + last.version + (last.at ? ' · ' + new Date(last.at).toLocaleString(UI_LOCALE) : ''))
    if (typeof UPD !== 'undefined' && UPD.ota) lines.push(tt('Update {version} is ready — tap to update', { version: UPD.ota.version }))
    versionVal.replaceChildren(...lines.map((line) => h('div', null, line)))
  }
  void paintVersions()
  const body = h('div', { class: 'x-form set-form' },
    sec('palette', tt('Appearance'), h('div', { class: 'set-seg' }, themeBtns)),
    sec('sparkles', tt('Features'), h('label', { class: 'x-row set-row' }, tt('Double-click to edit'), dbl), h('label', { class: 'x-row set-row' }, tt('Single text'), st), h('label', { class: 'x-row set-row' }, tt('Disable single text everywhere'), stLock), h('label', { class: 'x-row set-row' }, tt('Speak reminders aloud (TTS)'), remSpeak)),
    sec('mic', tt('Voice'), voiceKey, voiceNote),
    sec('file-text', tt('Transcription (Gemini)'), transcribeModel, h('div', { class: 'set-seg' }, geminiModeBtns), transcribeHint, geminiRows[0], geminiRows[1], geminiState),
    sec('download', tt('App'), h('div', { class: 'x-row set-install-row' }, installBtn, installState)),
    versionSec,
    sec('download', tt('Import'), h('p', { class: 'x-note' }, tt('Markdown · Notion (zip · API) · Word · Evernote · offidia document')), importBtn),
    ...pushSec,
    appsSec,
    alexaSec,
    storageSec,
    ...nativeRows)
  setTimeout(() => { if (window.__pwaInstallEvent && !matchMedia('(display-mode: standalone)').matches) { installBtn.disabled = false; installState.textContent = '' } }, 800) // prompt may arrive while panel open
  modal({ title: tt('Settings'), body, actions: [{ label: tt('Close'), value: true, primary: true }], onOpen: ({ el, close }) => { closeSettings = close; el.querySelector('.modal')?.classList.add('set-modal') } }).then(() => { document.removeEventListener('visibilitychange', refreshOnShow); window.removeEventListener('focus', refreshOnShow) })
}
