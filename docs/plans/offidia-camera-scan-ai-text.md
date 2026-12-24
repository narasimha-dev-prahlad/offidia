---
title: Camera Photo Scan with AI Text Extraction Implementation Plan
status: done
date: 2026-12-24
project: Offidia
spec: docs/plans/offidia-camera-scan-ai-text-prd.md
---

# Camera Photo Scan with AI Text Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Capture a photo into the current note, compress it through the existing asset path, and insert AI-extracted text below the image.

**Architecture:** New `src/js/ai-ocr.js` wraps the existing `aiChatStream` call for one-shot vision OCR. New `src/js/scan.js` owns capture (touch input, desktop `getUserMedia` sheet, file fallback), compression through `fileToAsset`, target-page insertion, placeholder, and retry. Existing slash, image placeholder, and image block menu call into it. No server change.

**Tech Stack:** Vanilla JS concatenated by `src/js/order.txt`, CSS concatenated by `src/css/order.txt`, Chromium tests via `tests/lib/harness.js`.

**Spec:** `docs/plans/offidia-camera-scan-ai-text-prd.md`

## Global Constraints

- English UI strings through `tt()`; run `node tools/i18n.mjs --sync`.
- No new dependency, no `server/` change, no new block type or DB field.
- Compression: long side max 1800px, WebP q0.86 via existing `shrink` (`src/js/block-image.js:11-24`).
- OCR payload: JPEG max 1600px, q0.85, existing provider/model, no tools.
- Guard with `await enterEdit()` and `aiInsertBlocked()` (`src/js/ai-chat.js:369-377`).
- Source writes serialized; do not edit unrelated files.

## Review Focus

- `await enterEdit()` may leave the app in view mode when a connect dialog is cancelled; re-check after it.
- User navigates to another note while compression or OCR runs; insertion must target the captured page.
- OCR fails (offline, 401, 500, non-vision model); image and asset must stay, placeholder removed, toast shown.
- Image file is HEIC or undecodable; no broken `asset:` block, clear toast.
- Page is database, folder, locked, or trash; refuse before capture.

---

### Task 1: AI OCR helper

**Files:**
- Create: `src/js/ai-ocr.js`
- Modify: `src/js/order.txt`
- Test: `tests/scan-ocr.test.js`

**Interfaces:**
- Consumes: `aiProvider()`, `aiModelOf(p)` (`src/js/ai-chat.js:20`), `aiChatStream(p, model, messages, opts)`, `aiFail`, `aiErrorText`, `aiNetText`.
- Produces: `async function aiExtractImageText(dataUrl, { signal } = {}) -> Promise<string>`, `async function scanJpegDataUrl(dataUrl, max = 1600, quality = 0.85) -> Promise<string>`.

- [x] **Step 1: Add `ai-ocr.js` after `ai-chat.js` in `src/js/order.txt`.**
- [x] **Step 2: Implement `aiExtractImageText`.** Require `aiProvider()`; build user message with `{ type: 'text', text: SCAN_OCR_PROMPT }` and `{ type: 'image_url', image_url: { url: dataUrl } }`; call `aiChatStream(p, aiModelOf(p), [msg], { signal, onDelta: () => {}, tools: null })`; return trimmed `r.text`; throw `aiFail(tt('No text found in the image'))` on empty text. Map network errors through `aiNetText`.
- [x] **Step 3: Implement `scanJpegDataUrl`.** Load data URL in `Image`, decode, scale long side to `max`, draw on canvas, return `canvas.toDataURL('image/jpeg', quality)`.
- [x] **Step 4: Test with mocked CommandCode route.** Verify request has image content and returns text; verify empty/error paths throw readable messages.
- [x] **Step 5: Run focused test.** `NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs scan-ocr --no-check`. Expected: PASS.

### Task 2: Scan capture and insert flow

**Files:**
- Create: `src/js/scan.js`, `src/css/scan.css`
- Modify: `src/js/order.txt`, `src/css/order.txt`
- Test: `tests/scan-ocr.test.js`

**Interfaces:**
- Consumes: `fileToAsset(file)` (`src/js/block-image.js:25-32`), `newBlock`, `commit`, `pageById`, `subtreeEnd`, `indentOf`, `aiInsertBlocked()`, `mdToBlocks(md, { join: true })`, `aiExtractImageText`, `scanJpegDataUrl`, `modal`.
- Produces: `function scanPhoto(anchorId = null)` (slash/placeholder entry), `function scanExtractText(blockId)` (image menu entry), `function scanHandleFile(file, pageId, anchorId)`.

- [x] **Step 1: Implement capture.**
  - Touch (`matchMedia('(hover: none)').matches`): single hidden input `accept="image/*" capture="environment"`, on change call `scanHandleFile(file)`.
  - Desktop: `openScanCamera()` modal with `<video>` preview, shutter button, `Choose file` fallback; `getUserMedia({ video: { facingMode: { ideal: 'environment' } } })`; stop all tracks in `finally`; denied/unavailable → toast + file input.
  - Add minimal CSS for preview and shutter in `src/css/scan.css`; add both order entries.
- [x] **Step 2: Implement `scanHandleFile(file)`.**
  - `await enterEdit()`; re-check `S.mode === 'edit'`; refuse when `isTrashView()` or `aiInsertBlocked()` returns a reason.
  - Capture `targetPageId = S.pageId`, `anchorId` = focused `.blk[data-id]` or null.
  - `const src = await fileToAsset(file)`; if empty → toast `Couldn't read this image` (covers HEIC and size limit).
  - Insert image block after anchor in target page with one `commit`; indent copied from anchor; replace empty paragraph anchor like `insertImages` does.
  - Insert a temporary paragraph block `tt('Reading text…')` right after the image block in the same commit or next commit.
  - Run OCR on `scanJpegDataUrl(assetDataUrl)`. On success: replace placeholder with `mdToBlocks(text, { join: true })` in one `commit`. On failure: remove placeholder, toast `aiNetText`/`aiErrorText` message, keep image.
- [x] **Step 3: Implement `scanExtractText(blockId)`.**
  - Same guards; find image block and its page; refuse if no `asset:`/data URL; insert placeholder after image block; run OCR; replace or remove on failure.
  - Guard concurrent runs per block with a `Set` to avoid duplicate placeholders.
- [x] **Step 4: Test insert and failure.** Mock file input/change with a canvas-generated PNG; assert image block inserted after anchor, placeholder replaced by text blocks, undo removes text; flip route to 500 and assert toast, image stays, placeholder gone.
- [x] **Step 5: Run focused test.** Expected: PASS.

### Task 3: UI wiring

**Files:**
- Modify: `src/js/ui-slash.js`, `src/js/view-page.js`, `src/js/ui-block-menu.js`
- Test: `tests/scan-ocr.test.js`

**Interfaces:**
- Consumes: `scanPhoto()`, `scanExtractText(blockId)`.

- [x] **Step 1: Slash item.** Add `{ t: 'photo', label: tt('Photo scan'), hint: tt('Take a photo and extract its text with AI'), icon: '📷', kw: 'photo scan camera picture image ocr text' }` to `SLASH_ITEMS` Media; add `SLASH_MEDIA` entry; special-case `t === 'photo'` in `applySlash` before generic commit: remove typed slash, call `scanPhoto()`.
- [x] **Step 2: Empty image placeholder.** In `src/js/view-page.js` image case, add `Take photo` button beside existing choose-file control calling `scanPhoto()`.
- [x] **Step 3: Image block menu.** In `src/js/ui-block-menu.js`, add `Extract text` item for image blocks with a source, calling `scanExtractText(b.id)`.
- [x] **Step 4: Test slash and menu.** Open empty+hook test, type `/scan`, assert `Photo scan` menu item, click it; assert image menu item calls extraction. Run focused test.

### Task 4: i18n, build, verification

**Files:**
- Modify: `src/js/i18n-en.js` (via `node tools/i18n.mjs --sync`), any dictionary files it updates.
- Test: `tests/scan-ocr.test.js`

- [x] **Step 1: Sync i18n.** `node tools/i18n.mjs --sync`; `node tools/i18n.mjs --check`.
- [x] **Step 2: Build.** `OFFIDIA_FAST=1 node tools/build.mjs --reset-doc` then `node tools/build.mjs --check` (or full build for i18n/icon checks). Expected: exit 0.
- [x] **Step 3: Run tests.** `NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs scan-ocr`, then `tests/mongo-sync.test.js`, `tests/ai-chat.test.js`, `tests/media.test.js`.
- [x] **Step 4: Review diff.** Confirm only planned files changed; no unrelated edits.
