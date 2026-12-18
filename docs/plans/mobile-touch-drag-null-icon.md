---
title: Mobile touch drag, literal null text, gutter icon placement — implementation plan
status: approved
date: 2026-12-19
project: offidia
spec: docs/plans/mobile-touch-drag-null-icon-prd.md
---

# Plan

1. Sidebar long-press arm in `onTreePointerDown` (touch only): 400ms timer, cancel on >10px move/up/cancel; on fire add `.tree-arm` (`touch-action:none`), vibrate 10ms, begin drag; if browser cancels armed gesture, keep class for next gesture; tap on armed row disarms. Suppress page-menu contextmenu on armed row (`favorites.js onSideContext`).
2. Gutter: `touch-action:none` on `.gutter`; `::after` hitbox growth on touch for `.g-add`/`.g-handle` (buttons `position:relative`); ui-gutter right clamp inset 8px (`-44` -> `-52` in right-mode only); `.blk.gutter-on` padding-right 48px -> 64px.
3. DB: `.editing .db-card{touch-action:none}` + `.editing .ev{touch-action:none}`; `dbDrag` add pointercancel listener -> target=null, cleanup.
4. Null: chart tooltip `.filter(Boolean)`; `newPage` title `str(title)`; `normalizePageLook` coerce title/icon via `str()`; `svgIcon` dataset guard.
5. Tests in `tests/mobile-touch.test.js`: replace synthetic gutter drag with CDP real touch asserting block order; add sidebar long-press CDP drag asserting tree order; add null fixture scan (`newPage(null)` title `''`, doc with null title/icon + mention, visible text has no `\bnull\b`); gutter inset assert (right <= rowRight-4).
6. Verify: build check + focused tests (mobile-touch, drag-sides-peek, sidebar-folders, blocks-columns-select-drag), visual QA screenshots 375px.

Non-goals: favorites drag restore, desktop behaviour change, DB logic rewrite.
