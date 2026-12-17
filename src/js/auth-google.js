// ---- Server login: Google in production, demo admin/admin on debug servers -----------------
// AUTH.mode comes from /api/health: firebase (Google allowlist) | demo | loopback (sync-mongo.js probe).
// Browsers use Firebase Auth popup (redirect fallback when popup is blocked); Android uses the OffidiaAuth native plugin (android/).
try { localStorage.removeItem('offidia:server-token') } catch { /* Ignore */ }
const AUTH = { mode: null, email: '', user: null, mods: null, ready: null, redirect: null, redirectError: '', signInPromise: null, notAllowed: false, notAllowedEmail: '' }
const BLOCKED_KEY = 'offidia:blocked-email' // sessionStorage: last Google account the server rejected (403)
function blockedEmail() { try { return sessionStorage.getItem(BLOCKED_KEY) || '' } catch { return '' } }
function setBlockedEmail(em) { try { em ? sessionStorage.setItem(BLOCKED_KEY, em) : sessionStorage.removeItem(BLOCKED_KEY) } catch { /* Ignore */ } }
const GOOGLE_G = '<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 30.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-6.2 0-11.4-4.1-13.3-9.7l-6.4 5C7.7 39.6 15.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.3-2.3 4.3-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>'
function googleG() { const s = h('span', { style: 'display:inline-flex;flex:none' }); s.innerHTML = GOOGLE_G; return s }
const DEMO_KEY = 'offidia:demo-login'
function nativeAuth() { try { return window.Capacitor?.Plugins?.OffidiaAuth || null } catch { return null } }
async function fbAuthMods() {
  if (AUTH.mods) return AUTH.mods
  const [{ getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged }, app] = await Promise.all([
    import(FCM_SDK + '/firebase-auth.js'), fbApp(),
  ])
  const auth = getAuth(app)
  AUTH.mods = { auth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut }
  AUTH.redirect = getRedirectResult(auth).then((res) => { if (res && res.user) { AUTH.user = res.user; AUTH.email = res.user.email || '' } return res }).catch((e) => { AUTH.redirectError = (e && e.code) || ''; if (AUTH.redirectError) console.warn('[offidia] Google redirect sign-in error', AUTH.redirectError); return null })
  AUTH.ready = new Promise((resolve) => { onAuthStateChanged(auth, (u) => { AUTH.user = u; AUTH.email = (u && u.email) || ''; resolve(u) }) })
  return AUTH.mods
}
async function authReadyUser() {
  const p = nativeAuth()
  if (p) {
    try { const r = await p.getCurrentUser(); AUTH.email = (r && r.email) || ''; AUTH.user = AUTH.email ? { email: AUTH.email } : null } catch { AUTH.user = null }
    return AUTH.user
  }
  try {
    await fbAuthMods()
    if (AUTH.redirect) await AUTH.redirect
    // Session restore is async: first auth-state callback can be null and listener may overwrite the redirect user after. Poll instead of trusting it.
    const t0 = Date.now()
    while (!AUTH.user && Date.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 100))
    return AUTH.user
  } catch { return null }
}
async function authIdToken(force = false) {
  if (AUTH.mode !== 'firebase') return null
  const p = nativeAuth()
  if (p) {
    try { const r = await p.getIdToken({ force: !!force }); if (r && r.email) AUTH.email = r.email; return (r && r.token) || null } catch { return null }
  }
  try {
    await fbAuthMods()
    const t0 = Date.now()
    while (!AUTH.user && Date.now() - t0 < 1000) await new Promise((r) => setTimeout(r, 50))
    const u = AUTH.user
    return u ? await u.getIdToken(force) : null
  } catch { return null }
}
async function googleSignIn() {
  if (AUTH.signInPromise) return AUTH.signInPromise
  AUTH.signInPromise = (async () => {
    const p = nativeAuth()
    if (p) {
      const r = await p.signIn()
      AUTH.email = (r && r.email) || AUTH.email
      AUTH.user = AUTH.email ? { email: AUTH.email } : null
      if (!AUTH.user) throw new Error('Google sign-in failed')
    } else {
      const m = await fbAuthMods()
      const provider = new m.GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      try {
        const cred = await m.signInWithPopup(m.auth, provider)
        AUTH.user = cred.user; AUTH.email = (cred.user && cred.user.email) || ''
      } catch (e) {
        const code = (e && e.code) || ''
        if (code === 'auth/popup-blocked' || code === 'auth/internal-error' || code === 'auth/operation-not-supported-in-this-environment') {
          await m.signInWithRedirect(m.auth, provider)
          await new Promise(() => {}) // Page is navigating to Google; the gate returns after the redirect reloads it
        }
        throw e
      }
    }
    AUTH.notAllowed = false
    return true
  })().finally(() => { AUTH.signInPromise = null })
  return AUTH.signInPromise
}
async function googleSignOut() {
  AUTH.user = null; AUTH.email = ''
  const p = nativeAuth()
  if (p) { try { await p.signOut() } catch { /* Ignore */ } return }
  try { const m = await fbAuthMods(); await m.signOut(m.auth) } catch { /* Ignore */ }
}
/** Ask the server whether the current Google account is allowed. False = 403 (account signed out, blocked email remembered). Other errors throw. */
async function authVerifyAllowed() {
  AUTH.notAllowed = true // Suppress mongoFetch 403 toast/sign-out; outcome handled here
  try {
    await mongoApi('/api/docs')
    AUTH.notAllowed = false; AUTH.notAllowedEmail = ''; setBlockedEmail('')
    return true
  } catch (e) {
    AUTH.notAllowed = false
    if (e && e.status === 403) {
      AUTH.notAllowed = true; AUTH.notAllowedEmail = AUTH.email || blockedEmail(); setBlockedEmail(AUTH.notAllowedEmail)
      await googleSignOut()
      return false
    }
    throw e
  }
}
/** Soft signed-out pass only where Firebase sign-in cannot complete yet: agent preview host pending console authorization, file://, loopback, Capacitor localhost. Production hosts (e.g. onrender.com) get the hard login gate first. */
function authSoftSignedOutOK() {
  const hn = (location.hostname || '').toLowerCase()
  return !hn || hn === 'localhost' || hn === '127.0.0.1' || hn === '::1' || hn.endsWith('.advancequiz.cloud')
}
/** Hard gate before the first authenticated call: MODE firebase waits for an allowed Google user, demo waits for admin/admin. Timers never open it. */
async function authGateIfNeeded() {
  if (AUTH.mode === 'firebase' && !(await authReadyUser()) && authSoftSignedOutOK()) return true // Soft hosts only (see above); production hosts fall through to the gate. A signed-in but blocked user still hits the gate below.
  if (AUTH.mode === 'demo') { if (lsGet(DEMO_KEY, false)) return true }
  else if (AUTH.mode === 'firebase') {
    const u = await authReadyUser()
    if (u) {
      const em = ((u && u.email) || '').toLowerCase()
      if (em && blockedEmail() && em === blockedEmail().toLowerCase()) { AUTH.notAllowedEmail = em; await googleSignOut() }
      else if (await authVerifyAllowed().catch(() => true)) return true
    }
  }
  else return true
  return new Promise((resolve) => {
    let wrap = null
    const finish = () => { if (wrap) wrap.remove(); resolve(true) }
    let body
    if (AUTH.mode === 'demo') {
      const err = h('div', { style: 'color:var(--danger);min-height:1.2em;margin-top:8px' }, '')
      const fail = (msg) => { err.textContent = msg }
      const user = h('input', { type: 'text', autocomplete: 'username', placeholder: tt('Username'), style: 'width:100%;box-sizing:border-box;margin:8px 0;padding:8px' })
      const pass = h('input', { type: 'password', autocomplete: 'current-password', placeholder: tt('Password'), style: 'width:100%;box-sizing:border-box;margin:8px 0;padding:8px' })
      const submit = () => { if (user.value === 'admin' && pass.value === 'admin') { lsSet(DEMO_KEY, true); finish() } else fail(tt('Wrong username or password')) }
      for (const inp of [user, pass]) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit() })
      body = [user, pass, h('div', { class: 'acts' }, h('button', { class: 'primary', type: 'button', onclick: submit }, tt('Demo login'))), err]
    } else {
      const blockedAddr0 = AUTH.notAllowedEmail || blockedEmail()
      const label = h('span', null, blockedAddr0 ? tt('Use a different Google account') : tt('Sign in with Google'))
      const warnEmail = h('div', { style: 'opacity:.85;margin-top:2px;overflow-wrap:anywhere' }, blockedAddr0 ? tt('Signed in as {email}', { email: blockedAddr0 }) : '')
      const warn = h('div', { class: 'auth-err' }, h('div', null, tt('This Google account is not allowed')), warnEmail)
      if (!blockedAddr0) warn.style.display = 'none'
      const err = h('div', { class: 'auth-err' }, '')
      err.style.display = 'none'
      const fail = (msg) => { err.textContent = msg; err.style.display = '' }
      const showBlocked = (em) => { warn.style.display = ''; warnEmail.textContent = em ? tt('Signed in as {email}', { email: em }) : ''; label.textContent = tt('Use a different Google account') }
      if (AUTH.redirectError) fail(tt('Google sign-in failed') + ' · ' + AUTH.redirectError)
      const btn = h('button', { class: 'auth-google-btn', type: 'button', onclick: async () => {
        btn.disabled = true; err.style.display = 'none'
        try { await googleSignIn() } catch (e) { btn.disabled = false; fail(tt('Google sign-in failed') + ((e && (e.code || e.message)) ? ' · ' + (e.code || e.message) : '')); return } // Native plugin rejections carry the actionable reason in message (no code) — surface it
        // Popup/native resolve here with a signed-in user; redirect fallback never resolves (page reloads back signed in).
        let ok = false
        try { ok = await authVerifyAllowed() } catch { btn.disabled = false; fail(tt('Google sign-in failed')); return }
        if (ok) { finish(); return }
        btn.disabled = false; showBlocked(AUTH.notAllowedEmail || AUTH.email || blockedEmail())
      } }, googleG(), label)
      const logo = h('div', { class: 'g-mark' }); logo.innerHTML = GOOGLE_G
      body = [
        logo,
        h('p', { class: 'g-sub' }, tt('Sign in with Google to continue')),
        warn, btn, err,
        h('p', { class: 'auth-note' }, tt('Only allowed Google accounts can sign in.')),
      ]
    }
    wrap = h('div', { class: 'modal-back' },
      h('div', { class: 'modal' + (AUTH.mode === 'demo' ? '' : ' auth-gate'), role: 'dialog', 'aria-modal': 'true' },
        h('h2', null, AUTH.mode === 'demo' ? tt('Demo login') : tt('Sign in')),
        ...body))
    document.body.append(wrap)
    const first = wrap.querySelector('input,button')
    if (first) first.focus()
  })
}
