---
title: Offidia DB table frame, calc row, row checkboxes — implementation plan
status: approved
date: 2026-12-19
project: offidia
spec: docs/plans/offidia-db-table-frame-calc-checkboxes-prd.md
---

# Plan

Spec: `offidia-db-table-frame-calc-checkboxes-prd.md` (FR-1..FR-5).

## Steps

1. `src/css/db-view-table.css`: `.db-tr` add `border-left/right:1px solid var(--line)`; `.db-thead` add `border-top`. Nothing else (sticky/frozen/mobile/print untouched).
2. `src/css/db-filter-group-calc.css`: `.db-tf` add `border-right:1px solid var(--line)`; `.db-tr>.db-tf:last-child{border-right:0}`.
3. `src/js/db-view-table.js:33`: append calc row only `if (hasCalc(view))`.
4. `src/js/db-multiselect.js:14`: gate on `view.rowChecks`.
5. `src/js/db-colorder.js` `normalizeViewExtras`: `if (out.rowChecks !== true) delete out.rowChecks`.
6. `src/js/db-render.js` `openBarMenu` edit block, table views only: `Add property` item (`addProp(dbp.id, btn, view.id)`), `Row checkboxes` toggle item (`checked: !!view.rowChecks`, dbCommit toggle, `clearRowSel()` when turning off).
7. `src/index.html` DB format line: document `views[].rowChecks`.
8. `node tools/i18n.mjs --sync` for new `tt('Row checkboxes')`.
9. Tests: preset `calc`/`rowChecks` in fixtures (`tests/lib/db-full-env.js` v1 calc, `tests/db-group-calc-filter.test.js` v1 calc, `tests/cross-db-views.test.js` rowChecks+lv1 calc, `tests/db-rows-linked.test.js` rowChecks, plus any `.db-ck` consumers found). Run focused tests, build check.
10. Visual QA: harness screenshots 1440 + 375, no-calc single row + calc set; confirm frame, no bent line.

## Verify

- `NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs db-table-dividers db-group-calc-filter db-rows-linked cross-db-views db-subitems db-lock-view-mode`
- `node tools/build.mjs --check`
- Browser screenshots desktop + mobile.
