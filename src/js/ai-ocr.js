// ---- Image text extraction (OCR) for scanned photos -----------------------------------------------
// One-shot vision request through the current AI provider. No tools; returns Markdown text.
const SCAN_OCR_PROMPT = 'Transcribe all visible text in this image exactly as written. Keep the original language; do not translate, summarize, or invent text. If the image is a business card or contact details, start with lines "Name:", "Phone:", "Email:", "Company:", "Address:" using only visible values, then transcribe the remaining text. Return plain Markdown only, with no commentary.'
/** Shrink an image data URL to a JPEG for the vision request. */
async function scanJpegDataUrl(dataUrl, max = 1600, quality = 0.85) {
  const img = new Image()
  img.src = dataUrl
  await img.decode()
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.naturalWidth * scale))
  c.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', quality)
}
/** Extract visible text from one image data URL through the configured AI provider. */
async function aiExtractImageText(dataUrl, { signal } = {}) {
  const p = aiProvider()
  if (!p) throw aiFail(tt('Set up an AI provider key first'))
  const ctl = signal ? null : new AbortController()
  const timer = ctl ? setTimeout(() => ctl.abort(), 60000) : 0
  const messages = [{ role: 'user', content: [
    { type: 'text', text: SCAN_OCR_PROMPT },
    { type: 'image_url', image_url: { url: dataUrl } },
  ] }]
  let r
  try {
    r = await aiChatStream(p, aiModelOf(p), messages, { signal: signal || (ctl && ctl.signal), onDelta: () => {}, tools: null })
  } catch (e) {
    if (e && e.name === 'AbortError') throw aiFail(aiNetText(e))
    if (e && e.message) throw e
    throw aiFail(aiNetText(e))
  } finally { if (timer) clearTimeout(timer) }
  const text = str(r && r.text).trim()
  if (!text) throw aiFail(tt('No text found in the image'))
  return text
}
