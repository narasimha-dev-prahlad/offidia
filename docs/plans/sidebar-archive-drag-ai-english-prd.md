---
title: Sidebar archive removal, desktop sidebar drag, AI English-only default
status: done
date: 2026-12-22
project: offidia
spec: user request 2026-12-22 (three tasks) + approved planning-turn plan
---

# Sidebar archive removal, desktop sidebar drag, AI English-only default

## 1. Status
Owner: build agent. Status: approved. Plan: `docs/plans/sidebar-archive-drag-ai-english.md`.

## 2. Problem and intent
User asked for three changes: (1) remove the Archived section from the sidebar; (2) make sidebar note dragging work with a mouse on desktop, matching touch; (3) make AI always work in English unless the user explicitly asks for another language.

## 3. Users and jobs
Desktop and mobile note users managing notes in the sidebar; AI chat/agent users expecting English output by default.

## 4. Goals / non-goals / anti-goals
Goals: no Archived section in sidebar; mouse drag starts in view mode and applies after entering edit; AI system prompt defaults all output to English with explicit-request exception. Non-goals: removing archive data or Archive/Unarchive actions; changing touch drag; changing AI tool schemas or translation suggestions. Anti-goal: mirroring the user's language by default.

## 5. Constraints
Existing stack and files only. No new dependencies. Keep Library Archived tab and archive data.

## 6. Functional requirements
- FR-1: Sidebar never renders `.side-sec[data-sec="archived"]`; Library keeps Archived tab; Library pin hidden for Archived; visible-section move/hide logic ignores Archived. Verify: sidebar-archive and sidebar-sections tests.
- FR-2: Mouse drag of a sidebar page works in view mode and edit mode; drop reorders or drops into body after entering edit; touch long-press unchanged. Verify: drag-sides-peek test with view-mode mouse drag.
- FR-3: `aiSystemPrompt` instructs English default for every reply, tool argument, note title/body, comment and summary, with exception only for an explicit user request for another language. Verify: ai-chat test asserts prompt text.

## 7. Quality bar
No console errors; existing sidebar, drag, AI tests pass; no unrelated UI change.

## 8. Surfaces and flows
Sidebar `.side-scroll`, Library tabs, sidebar tree drag, AI chat/agent system prompt.

## 9. Data and contracts
No schema or API change. Archived flag and Library tab remain.

## 10. Integrations and dependencies
None.

## 11. Scope
Must: FR-1..FR-3. Won't: archive feature removal, AI prompt redesign, mobile touch changes.

## 12. Risks and alternatives
Risk: view-mode drag enters edit mode on drop; same pattern as row-menu Archive/Trash. Alternative rejected: persist edit mode on desktop web (wider behavior change).

## 13. Verification and traceability
FR-1 -> `src/js/sidebar-sections.js`, `src/js/view-shell.js`, `src/js/library.js` -> sidebar-archive, sidebar-sections tests. FR-2 -> `src/js/drag-sidebar.js` -> drag-sides-peek, mobile-touch tests. FR-3 -> `src/js/ai-chat.js` -> ai-chat test.

## 14. Rollout
Static build; rollback by reverting commit.

## 15. Open questions
None blocking; sidebar-only archive removal is the decided default.

## 16. Implementation contract
Files: `src/js/sidebar-sections.js`, `src/js/view-shell.js`, `src/js/library.js`, `src/js/drag-sidebar.js`, `src/js/ai-chat.js`, `tests/sidebar-archive.test.js`, `tests/sidebar-sections.test.js`, `tests/drag-sides-peek.test.js`, `tests/ai-chat.test.js`.
