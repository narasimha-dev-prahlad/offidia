// ===================================================================
// D. Editing: applying input, key handling, markdown shortcuts, paste, block/page operations
// ===================================================================

// ---- Block operations ---------------------------------------------------------------
/** Change type. Among rich text types html passes through unchanged; to and from code it goes as plain text. */
function convertBlock(b, type) {
  const fromCode = b.type === 'code'
  const plain = fromCode ? b.text || '' : null
  const html = fromCode ? escapeHtml(plain).replace(/\n/g, '<br>') : b.html
  const keepToggle = isToggle(b) && isHeading(b.type) && isHeading(type), wasOpen = !!b.open // Between toggle headings, keep the toggle
  for (const k of ['html', 'text', 'lang', 'checked', 'open', 'icon', 'src', 'caption', 'page', 'db', 'views', 'toggle', ...((BLOCK_DEFS[b.type] || {}).fields || [])]) delete b[k] // 'remind' survives type changes: any block type may carry it
  for (const k of ['wrap', 'width', 'align']) delete b[k]
  if (MEDIA_TYPES.has(b.type)) for (const k of MEDIA_KEYS) delete b[k]
  for (const k of XTYPE_FIELDS) delete b[k]
  b.type = type
  if (keepToggle) { b.toggle = true; if (wasOpen) b.open = true }
  if (BLOCK_DEFS[type]) { if (BLOCK_DEFS[type].init) BLOCK_DEFS[type].init(b) }
  else if (type === 'code') { b.text = fromCode ? plain : htmlToText(html || ''); b.lang = lastCodeLang() }
  else if (type === 'divider') { /* No content */ }
  else if (type === 'image') { b.src = ''; b.caption = '' }
  else if (type === 'page') b.page = ''
  else if (type === 'database') b.db = ''
  else if (MEDIA_TYPES.has(type)) mediaDefaults(b, type)
  else b.html = html || ''
  if (type === 'callout') b.icon = '💡'
  if (type === 'toggle') b.open = true
  if (XTYPE_INIT[type]) { delete b.html; XTYPE_INIT[type](b) }
  return b
}
function insertBlocksAt(index, list) { curPage().blocks.splice(index, 0, ...list) }
function insertAfter(id, nb, { asChild = false } = {}) {
  const blocks = curPage().blocks
  const i = blockIndex(id)
  setIndent(nb, indentOf(blocks[i]) + (asChild ? 1 : 0))
  const isBox = (BLOCK_DEFS[blocks[i].type] || {}).container // Inserting after a multi-column block skips the columns inside it
  blocks.splice(isBox ? subtreeEnd(blocks, i) : i + 1, 0, nb)
  return nb
}
function removeBlock(id) { const i = blockIndex(id); if (i >= 0) curPage().blocks.splice(i, 1) }
function canShift(id, d) {
  const blocks = curPage().blocks, i = blockIndex(id)
  if (i < 0) return false
  const cur = indentOf(blocks[i])
  if (d > 0) {
    if (!(i > 0 && cur + 1 <= indentOf(blocks[i - 1]) + 1 && cur < 8)) return false
    let j = i - 1
    while (j >= 0 && indentOf(blocks[j]) > cur) j--
    return !(j >= 0 && indentOf(blocks[j]) === cur && (BLOCK_DEFS[blocks[j].type] || {}).container) // Never indent directly below a multi-column block
  }
  return visIndentOf(blocks[i], blocks) > 0 // Inside a column, only as far as the column's left edge
}
function shiftIndent(id, d) {
  if (!canShift(id, d)) return false
  const blocks = curPage().blocks, i = blockIndex(id)
  const end = subtreeEnd(blocks, i)
  for (let j = i; j < end; j++) setIndent(blocks[j], indentOf(blocks[j]) + d)
  return true
}
function duplicateBlock(id) {
  const blocks = curPage().blocks, i = blockIndex(id), end = subtreeEnd(blocks, i)
  const copy = blocks.slice(i, end).map((b) => ({ ...JSON.parse(JSON.stringify(b)), id: uid('b') }))
  cmStripBlocks(copy)
  commit(() => blocks.splice(end, 0, ...copy), { focus: [copy[0].id, 'end'] })
}
function deleteBlock(id) {
  const blocks = curPage().blocks, i = blockIndex(id)
  if (i < 0) return
  const prev = visibleNeighbor(id, -1)
  commit(() => {
    blocks.splice(i, 1)
    if (!blocks.length) blocks.push(newBlock('p'))
  }, { focus: prev ? [prev, 'end'] : null })
}
/** Move the chunk blocks[i, end) one step past neighboring blocks (and their children). true when moved. */
function moveChunk(i, end, dir) {
  const blocks = curPage().blocks, chunk = blocks.slice(i, end), ind = indentOf(blocks[i])
  if (dir < 0) {
    let j = i - 1
    while (j >= 0 && indentOf(blocks[j]) > ind) j--
    if (j < 0 || (indentOf(blocks[j]) < ind && visIndentOf(blocks[i], blocks) === 0)) return false // A column's first block never leaves the column
    commit(() => { blocks.splice(i, chunk.length); blocks.splice(j, 0, ...chunk) })
  } else {
    if (end >= blocks.length || (indentOf(blocks[end]) < ind && visIndentOf(blocks[i], blocks) === 0)) return false
    const nEnd = subtreeEnd(blocks, end)
    commit(() => { blocks.splice(i, chunk.length); blocks.splice(nEnd - chunk.length, 0, ...chunk) })
  }
  return true
}
function moveBlockBy(id, dir) {
  const blocks = curPage().blocks, i = blockIndex(id), el = editableEl(id)
  const off = el ? caretOffset(el) : 'end'
  if (moveChunk(i, subtreeEnd(blocks, i), dir)) focusEditable(id, off)
}
/** Id of the neighboring block visible on screen (hidden toggle children skipped). */
function visibleNeighbor(id, dir) {
  const rows = $$('.blk[data-id]', ui.blocks).filter((r) => r.dataset.id === id || !(BLOCK_DEFS[r.dataset.type] || {}).container) // Skip the multi-column shell (lines in a feed have no data-id)
  const i = rows.findIndex((r) => r.dataset.id === id)
  const r = rows[i + dir]
  return r ? r.dataset.id : null
}

