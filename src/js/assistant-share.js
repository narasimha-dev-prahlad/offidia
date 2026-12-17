// ---- Assistant share/save: native file save when available, download fallback --------------
// WebView anchor downloads are unreliable; in Capacitor save text exports via Filesystem
// (DOCUMENTS) and report the URI. Everywhere else the existing download path runs unchanged.
async function assistantSaveText(name, data, type) {
  name = String(name).split(/[\\/]/).pop() || 'export'
  const F = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem
  if (F && typeof data === 'string') {
    try {
      const r = await F.writeFile({ path: name, data, directory: 'DOCUMENTS', recursive: true })
      return { native: true, uri: r && r.uri }
    } catch { /* fall through to download */ }
  }
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  return { native: false }
}
