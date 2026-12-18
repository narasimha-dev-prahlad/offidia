---
title: Mobile touch drag, literal null text, gutter icon placement
status: approved
date: 2026-12-19
project: offidia
spec: user request 2026-12-19 (three numbered tasks) + planning-turn plan
---

# Mobile touch drag, literal null text, gutter icon placement

## 1. Status
Owner: build agent. Status: approved (user switched to implement workflow same day). Plan: `docs/plans/mobile-touch-drag-null-icon.md`. Revision log: r1 initial from planning turn, evidence wave1 same day.

## 2. Problem and intent
User (mobile): (1) drag and drop does not work on mobile; (2) literal word `null` shows somewhere on screen, must be fixed; (3) an icon appears pushed into the side, must be fixed. Do not break existing behaviour.

Evidence: sidebar page drag loses to native scroll — `.side-scroll{touch-action:pan-y}` (`src/css/sidebar.css:41`) with no `touch-action` on `.tnode` (`sidebar.css:70`); handler never prevents default (`src/js/drag-sidebar.js:5-45`) so browser fires `pointercancel`. DB board cards/calendar events: no `touch-action` on `.db-card`/`.ev`, and `dbDrag` has no `pointercancel` listener (`src/js/db-drag.js:34`) — cleanup never runs. Block gutter handle is pointer-safe (`touch-action:none`, `gutter-select.css:5`) but 22x24px (`gutter-select.css:3`), flush to row right edge (`ui-gutter.js:77,90` clamp `row.right-44`), only 4px from text (48px reserve, `responsive-print.css:5`). Literal null: only unconditional DOM path found is chart tooltip `replaceChildren(..., null)` (`db-view-chart.js:176-178`); latent paths: `newPage(null)` title survives (`block-registry.js:45`), `normalizePageLook` never coerces title/icon (`view-page-look.js:18-30`), `svgIcon` writes `dataset.icon=name` unguarded (`icons.js:47`). Load path itself coerces via `str()` (`block-registry.js:97-112`).

## 3. Users and jobs
Mobile (touch, <=900px) users moving blocks/pages/DB cards; users reading any screen where `null` text can appear.

## 4. Goals / non-goals / anti-goals
Goals: touch drag works for block handle, sidebar pages, DB board cards, calendar events; no literal `null` rendered from null data; gutter icon inset from right edge with touch-sized hit area. Non-goals: restoring sidebar Favorites drag (surface removed by design, `sidebar-sections.js:155`; handler unreachable — Won't), desktop mouse behaviour changes, DB drag logic rewrite. Anti-goal: hiding `null` with CSS instead of fixing data/render source.

## 5. Constraints
Existing stack/shapes only. Touch changes gated to `pointerType==='touch'` or hover:none/<=900px CSS so desktop unchanged. No new dependencies.

## 6. Functional requirements
- FR-1: On touch, long-press (400ms, <10px move) on a sidebar page row arms drag (`touch-action:none` on that row); subsequent move reorders like mouse drag; tap and scroll on unarmed rows unchanged; mouse drag unchanged. Verify: real CDP touch test asserts tree order change.
- FR-2: Block gutter on touch: whole gutter `touch-action:none`, hitboxes grown via `::after`, gutter inset 8px from row right edge, row reserve padding 64px. Verify: CDP real-touch drag changes block order; geometry asserts.
- FR-3: DB board cards and calendar events in edit mode get `touch-action:none`; `dbDrag` handles `pointercancel` with cleanup and no drop. Verify: code + existing DB tests pass; CDP probe if harness supports.
- FR-4: No literal `null` from null data: chart tooltip filters null children; `newPage` coerces title with `str()`; `normalizePageLook` coerces title/icon with `str()`; `svgIcon` sets `data-icon` only for truthy name. Verify: fixture test (`newPage(null)`, null title/icon page + mention) scans visible text for `\bnull\b` = none.
- FR-5: Desktop/mouse paths byte-equivalent behaviour. Verify: existing drag/sidebar/mobile tests pass.

## 7. Quality bar
375px and 768px touch viewports; light/dark unchanged (no colour changes); hit areas >=36px effective on touch gutter; no console/page errors in tests.

## 8. Surfaces and flows
Sidebar tree (pages only), note block gutter (right side on narrow touch), DB board/calendar in edit mode, chart tooltip, mention rendering. Empty/error states: armed row cancelled by scroll clears timer and listeners; pointercancel during DB drag drops nothing.

## 9. Data and contracts
Null title/icon become `''` (existing load semantics, `block-registry.js:112`); document icon null->default split untouched (`block-registry.js:97-99`). No schema change.

## 10. Integrations
None. Browser touch-action arbitration is the external behaviour relied on; verified via CDP real touch in Chromium.

## 11. Scope table
Must: FR-1..FR-5. Should: pointercancel cleanup in dbDrag (in FR-3). Could: favorites Library drag — Won't (dead surface, separate feature). Won't: restoring favorites sidebar section.

## 12. Risks / alternatives
Risk: mid-gesture `touch-action` change may be frozen by UA at gesture start; mitigation: armed class persists after cancelled same-gesture attempt so next gesture drags with `none` from start; CDP test verifies same-gesture path in Chromium, Android WebView device pass remains residual risk. Alternative rejected: `touch-action:none` on all `.tnode` (kills sidebar scrolling). Alternative rejected: HTML5 drag-and-drop (no touch support).

## 13. Verification traceability
FR-1/FR-2/FR-4 -> `tests/mobile-touch.test.js` (CDP real touch + null scan). FR-3 -> `tests/mobile-touch.test.js` probe or existing db tests + code inspection. FR-5 -> mobile-touch, drag-sides-peek, sidebar-folders, blocks-columns-select-drag tests.

## 14. Rollout
Static build; no migration. Rollback: revert commit.

## 15. Open questions (decided defaults)
Which drag surface did user hit? Default: fix all proven-broken surfaces (sidebar, DB board/calendar, block handle size). Which screen shows null / which icon? Default: fix every proven null-render path + gutter geometry (only candidate failing geometry audit); user screenshot can reopen if another surface.

## 16. Implementation contract
Files: `src/js/drag-sidebar.js`, `src/js/favorites.js` (contextmenu guard only), `src/js/db-drag.js`, `src/css/sidebar.css`, `src/css/db-view-board.css`, `src/css/db-view-calendar.css`, `src/js/ui-gutter.js`, `src/css/gutter-select.css`, `src/css/responsive-print.css`, `src/js/db-view-chart.js`, `src/js/block-registry.js`, `src/js/view-page-look.js`, `src/js/icons.js`, `tests/mobile-touch.test.js`. Serial writes by lead; verify before completion.
