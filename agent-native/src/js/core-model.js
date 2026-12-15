// ---- Model -------------------------------------------------------------------
const TEXT_TYPES = new Set(['p', 'h1', 'h2', 'h3', 'bullet', 'number', 'todo', 'toggle', 'quote', 'callout'])
const KNOWN_TYPES = new Set([...TEXT_TYPES, 'code', 'divider', 'image', 'page', 'database'])
const MEDIA_TYPES = new Set(['bookmark', 'video', 'audio', 'file', 'pdf', 'embed'])
for (const t of MEDIA_TYPES) KNOWN_TYPES.add(t)
const LIST_TYPES = new Set(['bullet', 'number', 'todo', 'toggle'])
for (const t of ['button', 'synced']) KNOWN_TYPES.add(t) // Button · synced blocks (sections 'Button block', 'Synced block' below)
/** Block with rich text (html)? Unknown types treated as paragraph with html. */
const isRich = (t) => TEXT_TYPES.has(t) || !KNOWN_TYPES.has(t)

