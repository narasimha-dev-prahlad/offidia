---
title: Offidia DB table frame, calc row, row checkboxes
status: approved
date: 2026-12-19
project: offidia
spec: docs/plans/offidia-db-table-frame-calc-checkboxes.md
---

# PRD — DB table frame, calc row, row checkboxes

## 1. Status

Approved plan from planning turn (user screenshots 1–5, voice note). Revision 1, 2026-12-19. Plan: `docs/plans/offidia-db-table-frame-calc-checkboxes.md`.

## 2. Problem and intent

User screenshots of a `WiFi Passwords` database table (mobile + desktop) show: no divider at table start/end, horizontal line not completed across empty trailing space, an unwanted `Calculate` row under a single data row, row checkboxes far from where the user expects control, `+` add-column control, and a bent/broken line on desktop. User words (translated): dividers first and last, complete the line; Calculate row only when calculation is needed, otherwise absent; checkbox controlled from the `...` menu at the last corner; keep `+`, add row/column also available from `...`; when one row exists show only that row; desktop table always starts and ends with a divider even when side space is empty; fix the bent line.

## 3. Users and jobs

Owner editing a database table on mobile and desktop. Job: read a clean table, add rows/columns, optionally select rows, optionally show calculations.

## 4. Goals, non-goals, anti-goals

Goals: FR-1..FR-5 below pass in browser at 375/768/1440/1920 light+dark. Non-goals: no redesign, no new view types, no change to calc math, selection logic, export markup. Anti-goal: removing the ability to set a calculation or select rows.

## 5. Appetite and constraints

Offidia `src/` single-scope build (AGENTS.md assembly rules). Minimal surgical edits. No new dependencies.

## 6. Functional requirements

- FR-1 Outer frame: every table row has a left divider at start and right divider at end, even with empty trailing space; horizontal bottom line completes across the row width. Verified by screenshot + computed border in tests.
- FR-2 Calc row: footer Calculate row (and its placeholders) renders only when `view.calc` has an entry (`hasCalc(view)`, `src/js/db-calc.js:32`). With a calc set, footer and grouped foots render as today. Calc remains settable from column header menu (`src/js/db-popovers.js:439-443`).
- FR-3 Row checkboxes: hidden by default; `view.rowChecks===true` (absent = off) shows the existing checkbox column in table edit mode. Toggle lives in table `...` menu (`openBarMenu`, `src/js/db-render.js:79-100`). Toggling off clears live selection.
- FR-4 Add controls: visible `+` header cell kept (`src/js/db-view-table.js:17`); `...` menu gains `Add property` (reusing `addProp`) for table views; `New` row item already exists (`db-render.js:82`).
- FR-5 Bent line: desktop repro screenshot before/after; vertical dividers continuous across header/body/calc rows (`.db-tf` gets `border-right` parity, last-child exception mirrors cells).

## 7. Quality bar

Existing test suite for affected files passes; build `--check` passes; no console errors in harness. Responsive 375–1920, light+dark (theme tokens only, no hardcoded colors).

## 8. Surfaces and flows

Database table view only (full page + inline block, mobile + desktop). Empty/single-row/multi-row/calc-set/checkbox-on/grouped/frozen states covered in verification. Other views (board/list/calendar) unchanged except shared `...` menu items gated to `view.type==='table'`.

## 9. Data and contracts

New optional view field `rowChecks: true` only; normalization in `normalizeViewExtras` (`src/js/db-colorder.js:24-34`): delete unless `===true`. Documented in `src/index.html` DB format line. Backward compatible: old docs lack field = checkboxes hidden (intended behaviour change per FR-3).

## 10. Integrations

None. Export/print markup separate (`src/js/export.js`), unchanged.

## 11. Scope (ambition pass)

| Candidate | Decision | Why |
|---|---|---|
| Outer frame on rows | Must | FR-1/FR-5 |
| Calc gate | Must | FR-2 |
| Checkbox toggle in `...` | Must | FR-3 |
| Add property in `...` | Must | FR-4 |
| Container border frame | Won't | Stays fixed during horizontal scroll, doubles cell lines (reviewer finding) |
| Move checkbox column to right end | Won't | User said control from `...`; toggle satisfies, column stays left when on |
| Separate boxed rows/gaps | Won't | Redesign, out of plan |
| Persist toggle as screen state only | Won't | Per-view field matches wrapCols/pinnedCols pattern |

## 12. Risks and alternatives

Risk: calc discoverability drops (entry point becomes column menu only) — accepted, footer hint was hover-only. Risk: sticky gutter/add cells cover frame segments mid-scroll — inherent, unchanged. Risk: existing tests assuming footer/checkboxes — fixtures preset `calc`/`rowChecks`. Alternative rejected: gate calc row in view mode only — user said row absent unless needed, edit included.

## 13. Verification and traceability

| FR | Files | Check |
|---|---|---|
| FR-1, FR-5 | `src/css/db-view-table.css`, `src/css/db-filter-group-calc.css` | `tests/db-table-dividers.test.js` + screenshots 1440/375 |
| FR-2 | `src/js/db-view-table.js` | `tests/db-group-calc-filter.test.js`, `tests/db-subitems.test.js` |
| FR-3 | `src/js/db-multiselect.js`, `src/js/db-colorder.js`, `src/js/db-render.js` | `tests/db-rows-linked.test.js`, `tests/cross-db-views.test.js` presets |
| FR-4 | `src/js/db-render.js` | build + browser menu check |

## 14. Rollout

Single commit on `main`, no migration (absent field = off). Rollback = revert commit.

## 15. Open questions (decided defaults)

Checkbox placement: default taken = toggle in `...`, hidden by default (plan recommendation; user proceeded to implementation). Visible `+`: kept plus menu item. Ctrl-click row selection when checkboxes off: unchanged (column-only gate).

## 16. Implementation contract

1. CSS: `.db-tr` left/right border, `.db-thead` top border, `.db-tf` right border + last-child 0.
2. JS: gate `calcRow` append on `hasCalc(view)`; gate `decorateDbBody` on `view.rowChecks`; normalize `rowChecks`; `...` menu Add property + Row checkboxes (table views, edit mode).
3. Docs/i18n: `src/index.html` line, `node tools/i18n.mjs --sync`.
4. Tests: preset fixtures, run focused suite, build, screenshots.
