// ---- Import: shrink images (WebP) --------------------------------------------------------------------------
// Imported images all go inside this HTML file. Large workspaces like Notion easily exceed one document size with images alone,
// so re-encode to WebP on import. Browser features only (OffscreenCanvas.convertToBlob · createImageBitmap · ImageDecoder).
//  - Still image (PNG · JPEG · non-animated WebP · single-frame GIF): shrink long side to max, as WebP (quality q).
//  - Animated GIF: weave into animated WebP keeping all frames (frame times · loop count too. Never leaves only one frame).
//    Per frame store only box of changed region vs previous frame; choose smaller of replacing whole box vs clearing unchanged pixels transparent and compositing
//    (small gradual changes like screen recording compress better composited; full-screen motion box is smaller). Frame with no change
//    adds to previous frame time.
//  - Left as-is: small images (below IMPORT_WEBP_MIN), SVG, animated PNG (APNG) · animated WebP, things that do not shrink when re-encoded,
//    when this browser cannot encode WebP (Safari) · cannot decode animated images (no ImageDecoder).
// Values measured on real Notion workspace (2026-12-13): PNG screenshots ~1/6 at small, animated GIF (screen recording) ~1/4.
const IMPORT_WEBP = { small: { q: 0.75, max: 1600 }, normal: { q: 0.86, max: 1800 } } // level → quality · long side. 'keep' does not shrink
const IMPORT_WEBP_LEVELS = ['small', 'normal', 'keep']
const IMPORT_WEBP_MIN = 40 * 1024 // Images smaller than this left as-is (saving small, icon strokes would blur)
let importWebpOk = null // Can this browser encode WebP? (Promise<boolean>)

function importCanWebp() {
  if (!importWebpOk) {
    importWebpOk = (async () => {
      if (typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') return false
      const c = new OffscreenCanvas(1, 1)
      if (typeof c.convertToBlob !== 'function' || !c.getContext('2d')) return false
      return (await c.convertToBlob({ type: 'image/webp', quality: 0.8 })).type === 'image/webp'
    })().catch(() => false)
  }
  return importWebpOk
}
/** Format by leading bytes: 'png' | 'gif' | 'jpeg' | 'webp' | '' */
function importImgKind(u) {
  const at = (i, s) => [...s].every((ch, k) => u[i + k] === ch.charCodeAt(0))
  if (u[0] === 0x89 && at(1, 'PNG')) return 'png'
  if (at(0, 'GIF8')) return 'gif'
  if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'jpeg'
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'webp'
  return ''
}
/** APNG: acTL chunk before first IDAT */
function importPngAnimated(u) {
  for (let p = 8; p + 8 <= u.length;) {
    const len = ((u[p] << 24) | (u[p + 1] << 16) | (u[p + 2] << 8) | u[p + 3]) >>> 0, id = String.fromCharCode(u[p + 4], u[p + 5], u[p + 6], u[p + 7])
    if (id === 'acTL') return true
    if (id === 'IDAT') return false
    p += 12 + len
  }
  return false
}
/** Animated WebP: VP8X animation flag */
const importWebpAnimated = (u) => u.length > 21 && String.fromCharCode(u[12], u[13], u[14], u[15]) === 'VP8X' && (u[20] & 0x02) !== 0
/** Animated image (GIF with two or more frames possible): redrawing on canvas would leave only first frame */
async function importAnimated(blob) {
  const u = new Uint8Array(await blob.slice(0, 1 << 16).arrayBuffer()), k = importImgKind(u)
  return k === 'gif' || (k === 'png' && importPngAnimated(u)) || (k === 'webp' && importWebpAnimated(u))
}

/** Image Blob → shrunk WebP Blob. Null if not shrunk (“left as-is” above) or cannot shrink.
 *  o.signal: stop. o.onFrame(i, n): each frame of animated image encoded (progress) */
async function importImageBlob(blob, level, o = {}) {
  const L = IMPORT_WEBP[level]
  if (!L || !blob || blob.size < IMPORT_WEBP_MIN || !(await importCanWebp())) return null
  const u = new Uint8Array(await blob.arrayBuffer())
  const kind = importImgKind(u)
  let out = null
  if (kind === 'gif') out = await importGifWebp(blob, L, o)
  else if (kind === 'jpeg' || (kind === 'png' && !importPngAnimated(u)) || (kind === 'webp' && !importWebpAnimated(u))) out = await importStillWebp(blob, L)
  return out && out.size < blob.size ? out : null
}
async function importStillWebp(blob, L) {
  const bmp = await createImageBitmap(blob)
  try {
    const s = Math.min(1, L.max / Math.max(bmp.width, bmp.height))
    const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * s)), Math.max(1, Math.round(bmp.height * s)))
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    const out = await c.convertToBlob({ type: 'image/webp', quality: L.q })
    return out.type === 'image/webp' ? out : null
  } finally { bmp.close() }
}

// ---- Animated GIF → animated WebP ----
// WebP file: RIFF 'WEBP' { VP8X(animation · alpha, canvas size) ANIM(background · loop) ANMF* }. ANMF = offset(even) · size · duration · blend + that frame's
// bitstream chunk (ALPH? VP8 | VP8L). Frame chunk taken from single-frame WebP encoded by browser.
async function importGifWebp(blob, L, o) {
  if (typeof ImageDecoder !== 'function' || !(await ImageDecoder.isTypeSupported('image/gif').catch(() => false))) return null
  const dec = new ImageDecoder({ data: blob.stream(), type: 'image/gif' })
  try {
    await dec.tracks.ready; await dec.completed
    const track = dec.tracks.selectedTrack, n = track ? track.frameCount : 0
    if (n <= 1) return importStillWebp(blob, L)
    const first = (await dec.decode({ frameIndex: 0 })).image
    const s = Math.min(1, L.max / Math.max(first.displayWidth, first.displayHeight))
    const W = Math.max(1, Math.round(first.displayWidth * s)), H = Math.max(1, Math.round(first.displayHeight * s))
    first.close()
    const cv = new OffscreenCanvas(W, H), cx = cv.getContext('2d', { willReadFrequently: true })
    // Encoding (convertToBlob) runs in browser separately; encoding several together is several times faster: compare frames sequentially, encode up to IMPORT_GIF_PAR together
    const frames = [], busy = new Set()
    let prev = null, failed = null
    try {
      for (let i = 0; i < n; i++) {
        if (o.signal && o.signal.aborted) throw o.signal.reason || new DOMException('Aborted', 'AbortError')
        if (failed) throw failed
        const { image } = await dec.decode({ frameIndex: i })
        const ms = Math.round((image.duration || 0) / 1000), dur = ms <= 10 ? 100 : ms // Browser shows GIF frames under 10ms as 100ms
        cx.clearRect(0, 0, W, H)
        cx.drawImage(image, 0, 0, W, H)
        image.close()
        const cur = new Uint32Array(cx.getImageData(0, 0, W, H).data.buffer)
        const f = importGifDiff(cur, prev, W, H)
        prev = cur
        if (!f) frames[frames.length - 1].dur += dur // No changed region: show previous frame that much longer
        else {
          f.dur = dur
          const p = importGifEncode(f, L.q).then((r) => { f.done = r }, (e) => { failed = failed || e })
          frames.push(f)
          busy.add(p)
          p.then(() => busy.delete(p))
          if (busy.size >= IMPORT_GIF_PAR) await Promise.race(busy)
        }
        if (o.onFrame) await o.onFrame(i + 1, n)
      }
      await Promise.all(busy)
      if (failed) throw failed
    } finally { busy.clear() } // Stopped midway: encoding in progress finishes alone (failure collected in failed, leaks nowhere)
    const rep = track.repetitionCount
    return importWebpAnim(W, H, rep === Infinity ? 0 : Math.min(0xffff, Math.max(1, (Number(rep) || 0) + 1)), frames.map((f) => ({ x: f.x, y: f.y, w: f.w, h: f.h, dur: f.dur, ...f.done })))
  } finally { dec.close() }
}
const IMPORT_GIF_PAR = 6 // Frames encoded together (each holds two frame images: ~12MB each at 1600×900)
/** One frame: box of region changed vs previous frame (prev, none for first) → { x, y, w, h, box, mask } | null (no change).
 *  mask: box with only changed pixels (for compositing). Null if compositing does not shrink (mostly changed) or cannot represent (pixels turned transparent) */
function importGifDiff(cur, prev, W, H) {
  let x0 = 0, y0 = 0, x1 = W - 1, y1 = H - 1
  if (prev) {
    x0 = W; y0 = H; x1 = -1; y1 = -1
    for (let y = 0; y < H; y++) {
      const r = y * W
      for (let x = 0; x < W; x++) if (cur[r + x] !== prev[r + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    }
    if (x1 < 0) return null
  }
  x0 &= ~1; y0 &= ~1 // ANMF offset must be even
  const w = x1 - x0 + 1, h = y1 - y0 + 1
  const box = new ImageData(w, h), bx = new Uint32Array(box.data.buffer)
  const mask = prev ? new ImageData(w, h) : null, mx = mask ? new Uint32Array(mask.data.buffer) : null
  let changed = 0, canMask = !!prev
  const OPAQUE = 0xff000000 // Reading RGBA little-endian: alpha is top byte
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y0 + y) * W + x0 + x, v = cur[si]
      bx[y * w + x] = v
      if (mx && v !== prev[si]) {
        mx[y * w + x] = v
        changed++
        if ((v & OPAQUE) >>> 0 !== OPAQUE) canMask = false // Pixels turned transparent cannot be represented by compositing
      }
    }
  }
  return { x: x0, y: y0, w, h, box, mask: canMask && changed < w * h * 0.9 ? mask : null } // Almost fully changed box does not shrink when composited
}
/** Encode frame box: encode overwrite box and (if any) composite box together, smaller → { parts, size, alpha, blend } */
async function importGifEncode(f, q) {
  const [A, B] = await Promise.all([importWebpParts(f.box, q), f.mask ? importWebpParts(f.mask, q) : null])
  f.box = f.mask = null // Done encoding: release frame image
  if (!A) throw new Error('webp') // Caller keeps original as-is
  return B && B.size < A.size ? { ...B, blend: true } : { ...A, blend: false }
}
/** ImageData → encode single-frame WebP and take only frame chunks (ALPH · VP8 · VP8L) → { parts, size, alpha } | null */
async function importWebpParts(img, q) {
  const c = new OffscreenCanvas(img.width, img.height)
  c.getContext('2d').putImageData(img, 0, 0)
  const b = await c.convertToBlob({ type: 'image/webp', quality: q })
  if (b.type !== 'image/webp') return null
  const u = new Uint8Array(await b.arrayBuffer()), parts = []
  let size = 0, alpha = false
  for (let p = 12; p + 8 <= u.length;) {
    const id = String.fromCharCode(u[p], u[p + 1], u[p + 2], u[p + 3]), len = (u[p + 4] | (u[p + 5] << 8) | (u[p + 6] << 16) | (u[p + 7] << 24)) >>> 0
    const end = p + 8 + len + (len & 1)
    if (id === 'ALPH' || id === 'VP8 ' || id === 'VP8L') {
      parts.push(u.subarray(p, end))
      size += end - p
      if (id === 'ALPH' || (id === 'VP8L' && (((u[p + 9] | (u[p + 10] << 8) | (u[p + 11] << 16) | (u[p + 12] << 24)) >>> 28) & 1))) alpha = true
    }
    p = end
  }
  return parts.length ? { parts, size, alpha } : null
}
/** Frames → animated WebP Blob. loop: 0 = forever */
function importWebpAnim(W, H, loop, frames) {
  const le24 = (a, i, v) => { a[i] = v & 255; a[i + 1] = (v >> 8) & 255; a[i + 2] = (v >> 16) & 255 }
  const head = (id, size) => { const a = new Uint8Array(8); for (let i = 0; i < 4; i++) a[i] = id.charCodeAt(i); new DataView(a.buffer).setUint32(4, size, true); return a }
  const out = []
  const vp8x = new Uint8Array(10)
  vp8x[0] = 0x02 | (frames.some((f) => f.alpha || f.blend) ? 0x10 : 0) // Animation · alpha
  le24(vp8x, 4, W - 1); le24(vp8x, 7, H - 1)
  out.push(head('VP8X', 10), vp8x)
  const anim = new Uint8Array(6) // Background (transparent) · loop count
  anim[4] = loop & 255; anim[5] = (loop >> 8) & 255
  out.push(head('ANIM', 6), anim)
  for (const f of frames) {
    const a = new Uint8Array(16)
    le24(a, 0, f.x / 2); le24(a, 3, f.y / 2); le24(a, 6, f.w - 1); le24(a, 9, f.h - 1); le24(a, 12, Math.min(0xffffff, f.dur))
    a[15] = f.blend ? 0 : 0x02 // Blend: composite (alpha) | overwrite. No dispose (next frame drawn over this)
    out.push(head('ANMF', 16 + f.size), a, ...f.parts)
  }
  const body = out.reduce((n, x) => n + x.length, 0)
  return new Blob([head('RIFF', 4 + body), new TextEncoder().encode('WEBP'), ...out], { type: 'image/webp' })
}
