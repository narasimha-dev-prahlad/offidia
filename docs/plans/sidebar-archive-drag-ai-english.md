---
title: Sidebar archive removal, desktop sidebar drag, AI English-only default — implementation plan
status: done
date: 2026-12-22
project: offidia
spec: docs/plans/sidebar-archive-drag-ai-english-prd.md
---

# Plan

1. `src/js/sidebar-sections.js`: skip `archived` in `renderSideSecs`; exclude `archived` from visible-section filters in `moveSideSec` and `openSideSecMenu`.
2. `src/js/view-shell.js`: remove `archived` from `ui.sideSec` initialization.
3. `src/js/library.js`: hide the sidebar pin for the Archived tab and update its comment.
4. `src/js/drag-sidebar.js`: allow `onTreePointerDown` outside edit mode; remove edit-mode gate from `treeCanDropInBody`; on drop, await `enterEdit()` when needed, then apply `dropPageInBody` or `movePageTo`. Keep touch long-press behavior.
5. `src/js/ai-chat.js`: replace same-language prompt with English-default rule and explicit-request exception covering replies, tool arguments, note titles/content, comments and summaries.
6. Update tests: `tests/sidebar-archive.test.js` (no sidebar Archived section; Library tab keeps it; unarchive via Library/topbar), `tests/sidebar-sections.test.js` (Archived pin hidden / tab remains), `tests/drag-sides-peek.test.js` (view-mode mouse drag), `tests/ai-chat.test.js` (English prompt assertion).
7. Verify: `OFFIDIA_FAST=1 node tools/build.mjs --keep-doc`; targeted tests via `NODE_PATH=~/offidia-pw/node_modules node tools/test.mjs drag-sides-peek sidebar-archive sidebar-sections ai-chat mobile-touch`.
