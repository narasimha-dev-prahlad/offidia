---
title: Camera photo scan with compressed cloud image and AI text extraction
status: done
date: 2026-12-24
project: Offidia
spec: docs/plans/offidia-camera-scan-ai-text.md
---

# Camera photo scan with compressed cloud image and AI text extraction — PRD

## 1. Status

- Owner: user (lnp), implemented by OpenCode Build.
- Status: done.
- Date: 2026-12-24.
- Revision log: 2026-12-24 — initial PRD; 2026-12-24 — implemented, FR-4/FR-8 wording aligned with code.
- Plan: `docs/plans/offidia-camera-scan-ai-text.md`.

## 2. Problem and intent

User photographs a business card, brochure, or paper handed to them. They forget the phone number, name, or details later. The photo must be saved in the current note, compressed for cloud storage, and its text extracted by AI so the note is searchable and editable. User decisions from planning: insert into the current note; support any camera (phone native camera plus desktop webcam); reuse the existing AI provider.

## 3. Users and jobs

- Offidia user on Android APK or desktop/web.
- Job: snap a card or brochure inside an open note. Keep a small cloud image. Get readable text below it without retyping.

## 4. Goals, success metrics, non-goals, anti-goals

- Goals: one action captures or picks a photo; image is compressed before it reaches the document and R2; AI text appears below the image as normal blocks; failures keep the image.
- Success: compressed asset is stored in `S.doc.assets` and synced to R2 by existing code; extracted text is searchable via `src/js/search.js`; `Extract text` retries on any image.
- Non-goals: document scanner (crop, perspective, rotate, multi-page PDF), contact database, background OCR of old images, new AI provider or key, server-side image processing.
- Anti-goal: losing the photo when OCR fails; blocking capture on AI availability; adding a second storage path.

## 5. Appetite and constraints

- Small change: two new JS files, one CSS file, small wiring edits. No new dependency. No `server/` change.
- Existing stack: one concatenated scope from `src/js/order.txt`; `tt()` English strings; Chromium tests through `tests/lib/harness.js`.
- Compression client-side before asset insert; R2 stores uploaded bytes as-is (`src/js/sync-mongo.js:186-217`, `server/src/index.ts:1242-1271`).
- AI call reuses `/api/ai/cc/chat/completions` (`src/js/ai-chat.js:160-163`, `server/src/index.ts:1532-1540`). Default model `deepseek/deepseek-v4.1-flash` (`src/js/ai-chat.js:14`).
- UI text English; OCR text preserves source language.

## 6. Functional requirements

- FR-1: Slash `/photo` in Media opens the scan flow. Empty image block in edit mode shows `Take photo`. Image block menu shows `Extract text`.
- FR-2: Touch devices use a single `<input type="file" accept="image/*" capture="environment">` to open the native camera. Desktop opens a small `getUserMedia` camera sheet with a shutter; denied or unavailable falls back to a file picker.
- FR-3: Flow calls `await enterEdit()`, then refuses when `aiInsertBlocked()` reports a reason, or when in trash view.
- FR-4: Photo is compressed through existing `fileToAsset`/`shrink` (`src/js/block-image.js:11-32`). Scan accepts PNG, JPEG, WebP; long side max 1800px; PNG stays PNG, other accepted types become WebP q0.86; original kept if smaller. Canvas/decode applies orientation; re-encoded images drop metadata. Undecodable or unsupported image (e.g. HEIC) shows toast and inserts nothing.
- FR-5: Image block is inserted into the note that was open at capture start, after the focused block or at page end. If the user navigates away, it still lands in that note.
- FR-6: OCR sends a JPEG copy (max 1600px, q0.85) to the current AI provider/model with no tools. Prompt: transcribe visible text verbatim, keep original language, do not translate, do not invent; for business cards put Name, Phone, Email, Company, Address first using only visible values.
- FR-7: A temporary `Reading text…` block sits below the image. Success replaces it with blocks from `mdToBlocks` in one undo step. Failure removes it without adding an undo step, shows a toast, keeps the image; `Extract text` retries. OCR request has a 60s timeout.
- FR-8: `Extract text` on any stored image block (asset, data, blob) uses the same OCR flow and inserts text below that image. Remote linked images show no `Extract text`; use `Embed in file` first.
- FR-9: Cloud storage uses existing sync: compressed data URL is uploaded by `mongoEnsureAssets` to R2. Offline capture stays local and syncs later.
- FR-10: New UI strings use `tt()`; run `tools/i18n.mjs --sync`. Feature strings are filled in `i18n-en.js`. `tools/i18n.mjs --check` still reports 45 pre-existing missing keys in untouched files. No new server route or schema.

## 7. Quality bar

- Performance: stored asset long side ≤1800px (PNG or WebP); OCR payload long side ≤1600px JPEG on a white background; 60s timeout.
- Security: provider key stays server-side; no new secret handling; images follow existing R2/AI privacy path.
- Accessibility: camera sheet has labelled shutter and close controls; Escape closes; focus moves to shutter.
- Responsive: touch capture input on `hover: none`; desktop sheet on wider pointers; file picker fallback.
- Offline: capture works; OCR failure is a toast; retry available.
- i18n: all new strings wrapped in `tt()`; OCR content untouched.
- Observability: toast errors use existing `aiErrorText`/`aiNetText` messages.

## 8. Surfaces and flows

- Slash `/photo` (Media section): opens capture flow. Loading: capture input/sheet. Error: toast. Success: image plus text blocks.
- Empty image placeholder: `Take photo` button.
- Image block menu: `Extract text` item. Loading: temporary block. Error: toast, image stays.
- Desktop camera sheet: live video preview, `Take photo` shutter, `Choose file` fallback, close/Escape. Denied/unavailable: toast and file picker.

## 9. Data and contracts

- No schema change. Image block stays `{ type: 'image', src: 'asset:img-…' }`. Text uses existing blocks from `mdToBlocks`.
- Asset compression and keys stay `fileToAsset` (`img-<cyrb53>`); cloud manifest stays `assetsManifest` key→sha256.
- New helpers: `scanPhoto()`, `scanExtractText(blockId)`, `aiExtractImageText(dataUrl, opts)`.

## 10. Integrations and dependencies

- AI provider: CommandCode via own server. Failure modes: missing key (401/400), non-vision model, offline, provider error. Fallback: toast, keep image, retry.
- R2: existing asset PUT; failure falls back to GridFS server-side. Client retries through normal sync.
- Camera: Capacitor WebView handles `capture` input; desktop `getUserMedia` needs secure context; fallback is file picker.

## 11. Scope

| Item | Class | Reason |
| --- | --- | --- |
| Slash `/photo`, placeholder `Take photo`, image menu `Extract text` | Must | Entry points |
| Phone capture input + desktop camera sheet + picker fallback | Must | User chose any camera |
| Compression through existing `fileToAsset` | Must | User wants compressed cloud image |
| AI OCR via existing provider + text blocks | Must | User wants searchable text |
| Placeholder, error toast, retry | Must | Failure must keep image |
| Insert into current note | Must | User choice |
| Gemini OCR route | Won't | Extra key/route; existing provider chosen |
| Server-side compression | Won't | R2 stores bytes as-is; client already compresses |
| Scanner crop/perspective/multi-page | Won't | Scope creep |
| Background OCR of old images | Won't | Cost and scope |
| New note per scan | Won't | User chose current note |

## 12. Risks, rabbit holes, mitigations; alternatives considered

- Vision model may not accept images: error surfaces via existing AI error text; default model is vision-capable per project memory; no fallback provider.
- HEIC decode fails: toast, no insert; no codec dependency.
- Large photo memory: reuse existing `shrink`; note `createImageBitmap` as future optimization.
- Navigation mid-flow: target page id captured before async work; insert into that page.
- Locked/DB/folder/trash: guarded by `enterEdit` + `aiInsertBlocked`.
- Alternative Gemini route rejected: needs configured Gemini key and new server route.
- Alternative Tesseract rejected: new dependency and weaker OCR.
- Alternative new note per scan rejected by user answer.

## 13. Verification and traceability

| FR | Files / symbols | Test or command |
| --- | --- | --- |
| FR-1 | `src/js/ui-slash.js`, `src/js/view-page.js`, `src/js/ui-block-menu.js` | `tests/scan-ocr.test.js` |
| FR-2 | `src/js/scan.js` | `tests/scan-ocr.test.js` |
| FR-3 | `src/js/scan.js`, `src/js/ai-chat.js` | `tests/scan-ocr.test.js` |
| FR-4 | `src/js/block-image.js`, `src/js/scan.js` | `tests/scan-ocr.test.js` |
| FR-5 | `src/js/scan.js` | `tests/scan-ocr.test.js` |
| FR-6 | `src/js/ai-ocr.js` | `tests/scan-ocr.test.js` |
| FR-7 | `src/js/scan.js`, `src/js/ai-chat.js` | `tests/scan-ocr.test.js` |
| FR-8 | `src/js/scan.js`, `src/js/ui-block-menu.js` | `tests/scan-ocr.test.js` |
| FR-9 | `src/js/sync-mongo.js` (unchanged) | `tests/mongo-sync.test.js` |
| FR-10 | `src/js/*.js`, i18n dictionary | `node tools/i18n.mjs --sync`; `--check` has 45 pre-existing missing keys; build passes |

## 14. Rollout

- Client build only; no migration. Revert commit rolls back. No feature flag. Implementation complete 2026-12-24.

## 15. Open questions

- None. Decisions fixed: insert current note; any camera; existing AI provider; no new server route.

## 16. Implementation contract

- Add `aiExtractImageText(dataUrl)` in `src/js/ai-ocr.js`; call `aiChatStream` with one image, no tools, 60s timeout.
- Add `src/js/scan.js`: capture (input/sheet), compress via `fileToAsset`, insert image into target page, placeholder, OCR, replace placeholder, toast on failure.
- Wire slash `/photo` (test uses `/scan` to select it uniquely), empty image `Take photo`, image block menu `Extract text` for stored images only.
- Add `src/css/scan.css`, `order.txt` lines, i18n sync, `tests/scan-ocr.test.js`.
- No server changes, no new dependency, no new block type or schema.
