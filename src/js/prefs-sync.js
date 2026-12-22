// ---- Preferences mirror: sync all of localStorage with MongoDB prefs -----------------
// Keep the lsGet/lsSet API as-is (100+ synchronous call sites), seed the mirror with server values at boot,
// and debounce written values into a patch to the server. Secret keys are excluded or stripped before sending.
const PREFS = { pending: {}, timer: 0, seeding: false }
const PREFS_EXCLUDE = [
  (k) => k.startsWith('offidia:cloud-'),
  (k) => k.startsWith('offidia:draft:'),
  (k) => k.startsWith('offidia:ai-chats:'), // Chats are stored only in the chats collection (sync-mongo.js)
  (k) => k === 'offidia:notion',
  (k) => k.startsWith('offidia:cache:'), // Offline notebook cache: this device only, like drafts
  (k) => k === 'offidia:fcm-token', // Per-device push registration, mirrors to prefs by default
  (k) => k === 'offidia:last-doc', // The notebook last opened in this browser: differs per device
  (k) => k === 'offidia:meta-asr-key', // Voice key is a server-owned secret (encrypted per account), never a pref
  (k) => k === 'offidia:gemini-key', // Gemini keys are server-owned secrets (encrypted per account via /api/settings/gemini-keys), never a pref
  (k) => k === 'offidia:region', // Date format is decided per browser at boot (UI_LOCALE frozen); a synced value would only apply next load
  (k) => k === 'offidia:device-id', // Per-device identity for the app inventory upload
  (k) => k === 'offidia:apps-hash', // Per-device upload hash
  (k) => k === 'offidia:ota-last', // Last OTA update applied on this device
  (k) => k === 'offidia:app-labels', // Per-device package → app name cache
]
const prefsSyncable = (k) => !PREFS_EXCLUDE.some((f) => f(k))
function prefsStrip(key, v) {
  if (key !== 'offidia:ai-providers' || !isObj(v)) return v
  const out = {}
  for (const [id, val] of Object.entries(v)) {
    if (isObj(val)) { const { key: _secret, ...rest } = val; out[id] = rest }
    else out[id] = val
  }
  return out
}
function prefsEnqueue(key, value) {
  if (!MONGO.on || !MONGO.docId || PREFS.seeding) return
  if (!prefsSyncable(key)) return
  const scope = key === DEFAULT_DOC_KEY ? 'global' : key.includes(':' + MONGO.docId) ? MONGO.docId : 'global'
  ;(PREFS.pending[scope] = PREFS.pending[scope] || {})[key] = value == null ? null : prefsStrip(key, value)
  clearTimeout(PREFS.timer)
  PREFS.timer = setTimeout(prefsFlush, 700)
}
function prefsFlush() {
  const pending = PREFS.pending
  PREFS.pending = {}
  for (const [scopeName, patch] of Object.entries(pending)) {
    mongoApi('/api/prefs/' + encodeURIComponent(scopeName), { method: 'PUT', json: { patch } }).then(() => { PREFS.retry = 0 }).catch((e) => {
      // Offline or server down: re-queue unsent prefs so snooze/seen state syncs later, with capped backoff. Auth errors cannot fix themselves, so drop them.
      if (e && (e.status === 401 || e.status === 403)) return
      PREFS.pending[scopeName] = { ...patch, ...(PREFS.pending[scopeName] || {}) }
      PREFS.retry = Math.min((PREFS.retry || 0) + 1, 5)
      clearTimeout(PREFS.timer)
      PREFS.timer = setTimeout(prefsFlush, Math.min(15000 * Math.pow(2, PREFS.retry - 1), 300000))
    })
  }
}
addEventListener('online', () => { clearTimeout(PREFS.timer); PREFS.timer = setTimeout(prefsFlush, 300) })
async function prefsSeed(docId) {
  PREFS.seeding = true
  try {
    for (const scope of ['global', docId]) {
      try {
        const r = await mongoApi('/api/prefs/' + encodeURIComponent(scope))
        const data = (r && r.data) || {}
        for (const [k, v] of Object.entries(data)) {
          if (!prefsSyncable(k)) continue
          if (k === 'offidia:ai-providers' && isObj(v)) {
            const local = lsGet(k, null)
            const merged = { ...v }
            if (isObj(local)) for (const [id, val] of Object.entries(local)) {
              if (isObj(val) && val.key) merged[id] = { ...(isObj(merged[id]) ? merged[id] : {}), key: val.key }
            }
            lsSet(k, merged)
          } else lsSet(k, v)
        }
      } catch { /* Keep that scope's settings local */ }
    }
  } finally { PREFS.seeding = false }
}
