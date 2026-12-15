// ---- 환경설정 미러: localStorage 전체를 MongoDB prefs와 동기화 -----------------
// lsGet/lsSet API는 그대로 두고(동기 호출 100곳 이상), 서버 값을 부팅 때 미러에 심고,
// 쓰는 값을 디바운스해 서버에 패치한다. 비밀 키는 제외하거나 벗겨서 보낸다.
const PREFS = { pending: {}, timer: 0, seeding: false }
const PREFS_EXCLUDE = [
  (k) => k.startsWith('offidia:cloud-'),
  (k) => k.startsWith('offidia:draft:'),
  (k) => k.startsWith('offidia:ai-chats:'), // 채팅은 chats 컬렉션 전용 (sync-mongo.js)
  (k) => k === 'offidia:notion',
  (k) => k === 'offidia:server-token',
  (k) => k === 'offidia:last-doc', // 이 브라우저에서 마지막으로 연 노트북: 기기마다 다름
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
  const scope = key.includes(':' + MONGO.docId) ? MONGO.docId : 'global'
  ;(PREFS.pending[scope] = PREFS.pending[scope] || {})[key] = value == null ? null : prefsStrip(key, value)
  clearTimeout(PREFS.timer)
  PREFS.timer = setTimeout(() => {
    const pending = PREFS.pending
    PREFS.pending = {}
    for (const [scopeName, patch] of Object.entries(pending)) {
      mongoApi('/api/prefs/' + encodeURIComponent(scopeName), { method: 'PUT', json: { patch } }).catch(() => {})
    }
  }, 700)
}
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
      } catch { /* 그 범위 설정은 로컬 유지 */ }
    }
  } finally { PREFS.seeding = false }
}
