// ---- Reminder speech: spoken playback (TTS) + dictation (STT) -------------------------------
// TTS: speechSynthesis.speak when a reminder falls due (checkReminders in mention-date.js),
// once per reminder per browser (spoken-once map there), plus a manual Hear replay.
// Browsers may block speech before any user interaction: utterances queue until the first
// pointer/key interaction unlocks audio, then flush. STT: SpeechRecognition where available
// (Chrome/Chromium; absent in Firefox and some WebViews — callers feature-detect and hide).
// Global prefs (auto-synced via prefs-sync.js): offidia:remind-speak (absent = on),
// offidia:stt-lang (absent = bn-IN).
const RM_SPEAK_KEY = 'offidia:remind-speak'
const RM_STT_LANG_KEY = 'offidia:stt-lang'
let rmVoices = []
let rmSpeechUnlocked = false
let rmSpeakQueue = []
/** Global speak pref: absent means on. */
function remindSpeakOn() { return lsGet(RM_SPEAK_KEY, true) !== false }
function remindSpeechSupported() { return 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined' }
function speechRecSupported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition) }
function rmUnlockSpeech() {
  if (rmSpeechUnlocked) return
  rmSpeechUnlocked = true
  const q = rmSpeakQueue; rmSpeakQueue = []
  for (const t of q) rmSay(t)
}
document.addEventListener('pointerdown', rmUnlockSpeech, { passive: true })
document.addEventListener('keydown', rmUnlockSpeech)
if ('speechSynthesis' in window) {
  rmVoices = window.speechSynthesis.getVoices() || []
  window.speechSynthesis.onvoiceschanged = () => { rmVoices = window.speechSynthesis.getVoices() || [] }
}
/** Utterance language from the text script: Bengali / Gujarati / UI locale. */
function rmLangOf(text) {
  if (/[\u0980-\u09FF]/.test(text)) return 'bn-IN'
  if (/[\u0A80-\u0AFF]/.test(text)) return 'gu-IN'
  return (typeof UI_LOCALE !== 'undefined' && UI_LOCALE) || 'en-US'
}
function rmSay(text) {
  if (!remindSpeechSupported()) return false
  try {
    const u = new SpeechSynthesisUtterance(text)
    const lang = rmLangOf(text)
    u.lang = lang
    const v = rmVoices.find((x) => x.lang && x.lang.toLowerCase().replace('_', '-').startsWith(lang.slice(0, 2)))
    if (v) u.voice = v
    window.speechSynthesis.speak(u)
    return true
  } catch { return false }
}
/** Speak text now if unlocked, else queue for the first interaction. True if speech will happen. */
function speakReminderText(text) {
  if (!remindSpeechSupported() || !text) return false
  const t = String(text).slice(0, 250)
  if (!rmSpeechUnlocked) { rmSpeakQueue.push(t); return true }
  return rmSay(t)
}
/** Drop queued speech and stop anything currently talking. */
function stopSpeaking() { rmSpeakQueue = []; try { window.speechSynthesis.cancel() } catch { /* no synth */ } }
/** Spoken sentence for one collected reminder (mention-date.js item shape). */
function remindSpeakText(r) {
  const p = pageById(r.pageId)
  const what = r.txt || r.text || ((p && p.title) || tt('Untitled'))
  return `${tt('Reminder')}. ${what}. ${dateLabel(r.iso)}.`
}
/** Speak one reminder (Hear buttons). User gesture, so it also unlocks queued speech. */
function speakReminder(r) { rmUnlockSpeech(); stopSpeaking(); return speakReminderText(remindSpeakText(r)) }
/** Speak the first due reminder plus a count of the rest. True when speech was queued/spoken. */
function speakDueReminders(list) {
  if (!list.length) return false
  let text = remindSpeakText(list[0])
  if (list.length > 1) text += ' ' + tt('(+{n} more)', { n: list.length - 1 })
  return speakReminderText(text)
}
/** Error string for a SpeechRecognition error code. */
function rmDictationErrorText(code) {
  if (code === 'not-allowed' || code === 'service-not-allowed') return tt('Microphone access denied')
  if (code === 'no-speech') return tt('No speech heard — try again')
  return tt('Could not start the microphone')
}
/** Dictate one utterance into onText(final, interim). Returns the recognizer, or null if unsupported/failed to start. */
function startRemindDictation({ lang, onText, onError, onEnd } = {}) {
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!Ctor) return null
  const rec = new Ctor()
  const wantLang = lang || lsGet(RM_STT_LANG_KEY, 'bn-IN') || 'bn-IN'
  rec.lang = ['bn-IN', 'gu-IN', 'en-IN'].includes(wantLang) ? wantLang : 'bn-IN'
  rec.interimResults = true
  rec.continuous = false
  rec.onresult = (e) => {
    let fin = '', inter = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i], s = (r[0] && r[0].transcript) || ''
      if (r.isFinal) fin += s; else inter += s
    }
    if (onText) onText(fin, inter)
  }
  rec.onerror = (e) => { if (onError) onError((e && e.error) || 'error') }
  rec.onend = () => { if (onEnd) onEnd() }
  try { rec.start() } catch { if (onError) onError('start-failed'); return null }
  return rec
}
let forceBeepCtx = null, forceBeepTimer = 0
/** Start the in-app alarm beep loop for forceful reminders (WebAudio; silently off where audio is blocked). */
function forceBeepStart() {
  forceBeepStop()
  const Ctx = window.AudioContext || window.webkitAudioContext
  if (!Ctx) return
  try { if (!forceBeepCtx) forceBeepCtx = new Ctx(); if (forceBeepCtx.state === 'suspended') forceBeepCtx.resume().catch(() => {}) } catch { forceBeepCtx = null; return }
  const beep = () => {
    try {
      const ctx = forceBeepCtx; if (!ctx) return
      const t0 = ctx.currentTime
      for (let i = 0; i < 2; i++) {
        const o = ctx.createOscillator(), g = ctx.createGain()
        o.type = 'square'; o.frequency.value = 880
        g.gain.setValueAtTime(0.0001, t0 + i * 0.28)
        g.gain.exponentialRampToValueAtTime(0.18, t0 + i * 0.28 + 0.02)
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.28 + 0.22)
        o.connect(g); g.connect(ctx.destination); o.start(t0 + i * 0.28); o.stop(t0 + i * 0.28 + 0.24)
      }
    } catch { /* audio blocked */ }
  }
  beep(); forceBeepTimer = setInterval(beep, 2000)
}
function forceBeepStop() { if (forceBeepTimer) { clearInterval(forceBeepTimer); forceBeepTimer = 0 } try { if (forceBeepCtx && forceBeepCtx.state !== 'closed') forceBeepCtx.suspend().catch?.(() => {}) } catch { /* ignore */ } }
