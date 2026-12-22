// ---- Phone app inventory: installed Android apps synced to the server --------------------------
// Android collects launcher apps through OffidiaNative.listApps and uploads them per device
// (PUT /api/device/apps). Web/desktop read the server list. AI tool list_installed_apps uses this.
const APPS_DEVICE_KEY = 'offidia:device-id'
const APPS_HASH_KEY = 'offidia:apps-hash'
const APP_LABELS_KEY = 'offidia:app-labels'
const APPS = { devices: [], syncing: false, lastAt: 0 }
const APP_LABELS = (() => { try { const m = lsGet(APP_LABELS_KEY, null); return isObj(m) ? m : {} } catch { return {} } })()
/** Display label for an Android package (falls back to '' when unknown). */
function appsLabelFor(pkg) { return APP_LABELS[String(pkg || '')] || '' }
/** Remember package → app name from listApps / synced device lists; repaint reminder badges when new names arrive. */
function appsLabelIngest(items) {
  let changed = false
  const put = (a) => { if (a && a.pkg && a.label && APP_LABELS[a.pkg] !== a.label) { APP_LABELS[a.pkg] = String(a.label).slice(0, 80); changed = true } }
  for (const x of Array.isArray(items) ? items : []) { if (x && Array.isArray(x.apps)) for (const a of x.apps) put(a); else put(x) }
  if (changed) {
    try { lsSet(APP_LABELS_KEY, APP_LABELS) } catch { /* quota */ }
    if (typeof renderPage === 'function' && typeof S !== 'undefined' && S.doc) { try { renderPage() } catch { /* not built yet */ } }
  }
  return changed
}

function appsPlugin() { try { return window.Capacitor?.Plugins?.OffidiaNative || null } catch { return null } }
function appsDeviceId() {
  let id = lsGet(APPS_DEVICE_KEY, '')
  if (!id || typeof id !== 'string') {
    id = 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
    lsSet(APPS_DEVICE_KEY, id)
  }
  return id
}
function appsCleanList(list) {
  const out = [], seen = new Set()
  for (const a of Array.isArray(list) ? list : []) {
    const pkg = String((a && a.pkg) || '').trim()
    const label = String((a && a.label) || '').trim().slice(0, 80)
    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(pkg) || seen.has(pkg)) continue
    seen.add(pkg)
    out.push({ pkg, label: label || pkg })
    if (out.length >= 500) break
  }
  return out
}
function appsHash(apps) { let s = ''; for (const a of apps) s += a.pkg + '|' + a.label + '\n'; return s }
/** Collect the phone's launcher apps, upload when changed, and keep APPS.devices current. */
async function refreshInstalledApps(opt = {}) {
  if (APPS.syncing) return APPS
  const np = appsPlugin()
  if (!np || typeof np.listApps !== 'function') { if (!opt.skipFetch) await fetchInstalledApps(); return APPS }
  APPS.syncing = true
  try {
    const r = await np.listApps()
    const apps = appsCleanList(r && r.apps)
    if (!apps.length) return APPS
    appsLabelIngest(apps)
    const h = appsHash(apps)
    let name = ''
    try { const st = typeof np.status === 'function' ? await np.status() : null; name = (st && st.deviceName) || '' } catch { /* status optional */ }
    const deviceId = appsDeviceId()
    const body = { deviceId, name: name || 'Android phone', platform: 'android', apps }
    let uploaded = lsGet(APPS_HASH_KEY, '') === h
    if (!uploaded || opt.force) {
      try { await mongoApi('/api/device/apps', { method: 'PUT', json: body }); lsSet(APPS_HASH_KEY, h); uploaded = true } catch { /* offline: retry on next sync */ }
    }
    if (uploaded) {
      const others = APPS.devices.filter((d) => d.deviceId !== deviceId)
      others.push({ deviceId, name: body.name, platform: 'android', apps, updatedAt: Date.now() })
      APPS.devices = others
      APPS.lastAt = Date.now()
    }
  } catch { /* native bridge unavailable */ } finally { APPS.syncing = false }
  return APPS
}
/** Read the owner's synced device app lists from the server (web/desktop, or Android when online). */
async function fetchInstalledApps() {
  if (typeof mongoApi !== 'function' || typeof MONGO === 'undefined' || !MONGO.on) return APPS
  try {
    const r = await mongoApi('/api/device/apps')
    if (r && Array.isArray(r.devices)) {
      const np = appsPlugin()
      const mine = np && typeof np.listApps === 'function' ? appsDeviceId() : ''
      const remote = r.devices.map((d) => ({ deviceId: d.deviceId, name: d.name || '', platform: d.platform || '', apps: appsCleanList(d.apps), updatedAt: d.updatedAt }))
      APPS.devices = mine ? remote.map((d) => d.deviceId === mine && APPS.devices.some((x) => x.deviceId === mine) ? { ...d, apps: APPS.devices.find((x) => x.deviceId === mine).apps } : d) : remote
      APPS.lastAt = Date.now()
      appsLabelIngest(APPS.devices)
    }
  } catch { /* offline: keep cached list */ }
  return APPS
}
function installedAppsSummary() {
  const total = APPS.devices.reduce((n, d) => n + ((d.apps || []).length), 0)
  return { devices: APPS.devices.length, total, names: APPS.devices.map((d) => d.name || d.deviceId), lastAt: APPS.lastAt }
}
/** AI lookup: matches installed apps by label or package. Never invents a package. */
async function installedAppsLookup(query) {
  const np = appsPlugin()
  if (np && typeof np.listApps === 'function') await refreshInstalledApps()
  else await fetchInstalledApps()
  const q = String(query || '').trim().toLowerCase()
  const matches = []
  for (const d of APPS.devices) for (const a of d.apps || []) {
    if (q && !String(a.label || '').toLowerCase().includes(q) && !String(a.pkg || '').toLowerCase().includes(q)) continue
    matches.push({ label: a.label || a.pkg, pkg: a.pkg, device: d.name || d.deviceId })
    if (matches.length >= 40) break
  }
  const total = APPS.devices.reduce((n, d) => n + ((d.apps || []).length), 0)
  return { devices: APPS.devices.length, total, matches, ...(APPS.devices.length ? {} : { note: 'No phone app list synced yet. Open the Offidia Android app once.' }) }
}
/** Remove this owner's synced device app lists from the server. */
async function clearInstalledApps() {
  const ids = APPS.devices.map((d) => d.deviceId).filter(Boolean)
  for (const id of ids) { try { await mongoApi('/api/device/apps/' + encodeURIComponent(id), { method: 'DELETE' }) } catch { /* keep going */ } }
  lsSet(APPS_HASH_KEY, null)
  APPS.devices = []
  APPS.lastAt = 0
  await fetchInstalledApps()
  return installedAppsSummary()
}
function appsAutoSync() {
  if (appsPlugin()) void refreshInstalledApps()
  else void fetchInstalledApps()
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (!document.hidden) appsAutoSync() })
  window.addEventListener('online', appsAutoSync)
  setTimeout(appsAutoSync, 3000)
  setInterval(() => { if (!document.hidden) appsAutoSync() }, 300000)
  const bootTimer = setInterval(() => {
    if (typeof MONGO !== 'undefined' && MONGO.on) { clearInterval(bootTimer); appsAutoSync() }
  }, 2000)
}
