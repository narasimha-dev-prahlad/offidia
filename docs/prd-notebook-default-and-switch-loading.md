# PRD — Notebook default and switch loading

## 1. Status

- Owner: Offidia maintainers. Status: **approved** (plan approved in chat; user chose synced default + most-recent fallback in the options form). Date: 2026-12-17.
- Revision log: r1 — initial PRD written from the approved plan before code (lane C: approved plan expanded into canonical PRD).
- No related issue. Plan source: preceding `/planning` turn in this session.

## 2. Problem and intent

User words (paraphrased from Bengali): on a normal open the app shows "offidia demo" as the default notebook, and there is no way to choose which notebook is the default. Also, clicking another notebook in the Notebooks popup closes the popup at once while the old notebook stays on screen with no loading indication; the popup should stay until the new notebook has fully loaded.

Evidence: boot choice is `lastDoc ∈ list ? lastDoc : embedded.docId` (`src/js/sync-mongo.js:396-397`); the embedded fallback is the "offidia demo" starter (`src/doc.json` docId `offidia-demo`). Card click closes first, then switches (`src/js/ui-more-menu.js:212`). No `offidia:default-doc` exists anywhere today.

## 3. Users and jobs

Single signed-in Offidia user across web (desktop browser + phone app, same MongoDB server). Job: pick the notebook that opens on a normal start, once, on any device; and get visible feedback while a notebook switch loads.

## 4. Goals, success metrics, non-goals, anti-goals

Goals (falsifiable):
- G1: Setting a notebook as default in the popup, switching away, and reloading (including with local storage cleared) opens that notebook. Verified by `tests/mongo-sync.test.js` §8b.
- G2: Clicking a non-current notebook keeps the popup open with a busy spinner until the switch finishes; success closes it after the new notebook renders, failure leaves it open and usable. Verified by §8b held-fetch and forced-failure tests.
- G3: With no default set and no valid last-doc, boot opens the most-recently-updated notebook, never the embedded demo (unless the server has zero notebooks).

Non-goals: per-device defaults; pagination past 100 notebooks; changing rename/delete/new-notebook flows; server changes.
Anti-goal: silently opening "offidia demo" when other notebooks exist counts as failure even if everything else works.

## 5. Appetite and constraints

Smallest change that satisfies G1–G3. Existing stack only: vanilla JS in `src/`, existing prefs sync (`localStorage` mirror + `/api/prefs/:scope`), no server edits, no new dependencies. Working tree already contains unrelated uncommitted work — preserve it, touch only listed files.

## 6. Functional requirements

- FR-1 (Set default): each notebook card has a star button (`.nb-defbtn`, `svgIcon('star')`, title/aria `tt('Set as default')`). Clicking it writes `offidia:default-doc` = that docId via `lsSet` (syncs to global prefs, `src/js/prefs-sync.js:24-36`), shows a `Default` badge (`tt('Default')`, `.nb-badge.def`) and the active star on that card only, without switching notebooks and without closing/reopening the modal. Works on the current card too.
- FR-2 (Boot order): `mongoBootDoc` peeks `GET /api/prefs/global` for `offidia:default-doc` after the auth gate and before doc choice (raw `mongoApi`, not `prefsSeed`, which needs a docId at `src/js/sync-mongo.js:398`). Choice = first of [default, last-doc] present in `/api/docs`, else `docs[0]` (server sorts `updatedAt:-1`, `server/src/index.ts:434`), else embedded import (empty list only, existing path lines 402-405). A stale default (deleted notebook) must never trigger importing embedded content under the default id.
- FR-3 (Switch independence): switching (`mongoSwitchDoc`), creating (`mongoCreateForNewDoc`), and booting write `offidia:last-doc` only, never the default key. Deleting the default notebook clears the key (`lsSet(DEFAULT_DOC_KEY, null)`, both branches of `deleteNotebookFlow`, after the DELETE succeeds); the server then deletes the key (`server/src/index.ts:643`).
- FR-4 (Switch loading UX): clicking a non-current card (or Enter/Space) does not close the popup. The clicked card gets `.busy` + `aria-busy` + spinner (`.ai-spin`) + `tt('Opening {name}…')`; all card buttons, `.nb-new`, and the Close action are disabled; Escape/backdrop dismissal is blocked via a new optional `canDismiss` guard in `modal()` (`src/js/ui-dialog.js`) that blocks only Esc/backdrop, never programmatic close. On `mongoSwitchDoc` success the popup closes; on failure it stays open, busy state clears, and all controls re-enable. Clicking the current card still just closes.
- FR-5 (Failed-switch integrity): if `mongoSwitchDoc` fails after flipping (`sync-mongo.js:493-501`), the catch restores `S.doc`, `S.pageId`, `S.expanded`, `S.rev`/`S.savedRev`, and `last-doc` from the pre-switch snapshot, in addition to the existing `MONGO` fields. Today only `MONGO` fields are restored, leaving the new doc writable under the old notebook id.
- FR-6 (Modal compatibility): `canDismiss` is optional; all existing `modal()` callers (none pass it today) behave exactly as before.
- FR-7 (i18n): reuse existing keys `Default`, `Opening {name}…`, and `Set as default` — no new strings, no i18n catalog changes (avoids regroup churn in the already-dirty `i18n-en.js`).

## 7. Quality bar

Accessibility: star button has an accessible name; busy card exposes `aria-busy`; focus-visible outlines unchanged (`.nb-card:focus-visible`, `popups.css:30`); spinner slows to 2.4s under `prefers-reduced-motion:reduce` (matching `.ai-spin` precedent, `src/css/ai-chat.css:164`). Responsive: no horizontal overflow at 375px; card buttons 40px targets at ≤760px (existing `responsive-print.css:5`); popup verified at 375/768/1440/1920 in light and dark via headless screenshots. Offline: boot peek failure falls back to the locally cached default/last-doc chain; no new failure mode when Mongo is down.

## 8. Surfaces and flows

Notebooks popup (`openNotebookModal`, `src/js/ui-more-menu.js:194-206`): states — loading list (existing), loaded (cards + New notebook), switching (busy card, controls disabled, Esc/backdrop inert), switch-failed (back to loaded). Rename/delete/new flows keep their current close-first sequencing. No other surface changes.

## 9. Data and contracts

New localStorage/prefs key `offidia:default-doc`: string docId, global prefs scope (key contains no `:<docId>` substring, `prefs-sync.js:27`). No schema change, no migration. Backward compatible: older builds ignore the key (their boot still reads last-doc only), so a downgrade opens the last notebook instead of the default — cosmetic, no data risk.

## 10. Integrations and dependencies

`/api/prefs/:scope` GET/PUT and `/api/docs` list (existing, verified `server/src/index.ts:433-441,633-660`). Failure modes: peek GET fails → catch, continue with local chain; prefs PUT fails → swallowed by existing `prefsEnqueue` catch, local value still applies on this device; list >100 → default outside the list falls back to most-recent (accepted, see §12).

## 11. Scope (ambition pass)

| Candidate | Class | Reason |
|---|---|---|
| Star set-default in popup + synced key + boot peek | Must | The request |
| Most-recent fallback instead of embedded demo | Must | User-chosen; kills the demo-default complaint on fresh devices |
| Popup stays open with card spinner during switch | Must | The request |
| Failed-switch `S.doc`/last-doc restore | Must | FR-4 failure path exposes the pre-existing flip bug |
| Unset-default toggle on starred card | Won't (this time) | Set another notebook or delete it to clear; add if asked |
| Per-device separate defaults | Won't | User chose synced |
| Fetch default by id when beyond 100-doc list | Won't | List-limit edge; consistent with last-doc validation pattern |
| Focus restore after switch, prefs-pending flush before seed | Won't | Pre-existing behaviors, unchanged by this work |
| Restructure `deleteNotebookFlow` error conflation | Won't | Pre-existing (DELETE+list share one try); out of plan scope |

## 12. Risks, rabbit holes, mitigations; alternatives considered

- Synced default is last-writer-wins across devices (prefs has no conflict check, rev unused). Accepted: single-user app; matches all other synced prefs.
- 700ms debounce loss window if the tab closes right after setting the default. Pre-existing for every synced pref; test polls the server instead of assuming instant sync.
- `prefsSeed(target)` during a switch can overwrite a just-set local default with the older server value within the debounce window. Narrow race, self-heals on the pending PUT; accepted.
- Pre-existing (not introduced here): a switch that fails after `mongoFinishLoad` has cleared the target notebook's server/local draft discards that draft. The trigger window is a throw between load and return (render/flush); accepted for this change — a full fix defers draft-clearing until after successful adoption.
- Pre-existing: deleting the current notebook when the server dies between the DELETE and the follow-up switch restores the deleted notebook in-session (snapshot restore); the next boot still falls back correctly via the docs-list guard. Accepted narrow window; a full fix needs an offline fallback-notebook decision.
- Alternatives rejected: reuse `offidia:last-doc` as the default (switching would silently move the default — user explicitly separated default from current); whole-popup overlay spinner (plan specifies card spinner); server-side default field on the document (no per-user document store exists; prefs global is the established home).

## 13. Verification and traceability

| FR | Files | Verification |
|---|---|---|
| FR-1, FR-3 | `src/js/ui-more-menu.js`, `src/js/sync-mongo.js:32` | `tests/mongo-sync.test.js` §8b: star click → badge + `/api/prefs/global` poll |
| FR-2 | `src/js/sync-mongo.js:390-410` | §8b: reload boots default over last-doc; cleared local keys still boot synced default; §8 line 199 updated to most-recent fallback |
| FR-4, FR-6 | `src/js/ui-more-menu.js`, `src/js/ui-dialog.js` | §8b: route-held fetch asserts busy modal, disabled Close, Escape blocked, close after load |
| FR-5 | `src/js/sync-mongo.js:471-523` | §8b: forced `mongoPreloadAssets` failure asserts doc unchanged + modal stays + retry succeeds |
| FR-7 | existing keys in `src/js/i18n-en.js` | grep keys present; build `--check` |
| Quality | `src/css/popups.css`, `src/css/responsive-print.css` | `tests/mobile-touch.test.js` fixture update; headless screenshots 375/1920 light/dark |

## 14. Rollout

No migration, no flag. Rollback = revert the src changes; the synced `offidia:default-doc` key remains in prefs harmlessly. Measure: §8b tests + screenshots on the demo server.

## 15. Open questions

Decided (no TBD): scope = synced (user choice); fallback = most-recent (user choice); star button sits before Rename, test selector updated to `[aria-label="Rename"]`; spinner reuses `.ai-spin`. Blocking questions: none.

## 16. Implementation contract

1. `sync-mongo.js`: add `DEFAULT_DOC_KEY`; peek global prefs in `mongoBootDoc`; boot chain default → last → `docs[0]` → embedded; snapshot-restore `S.doc` fields + last-doc in `mongoSwitchDoc` catch.
2. `ui-dialog.js`: optional `canDismiss` guarding Esc/backdrop only.
3. `ui-more-menu.js`: `paint()` re-render of the list; star set-default; busy switch flow (no close-first); clear default on delete of the default notebook.
4. CSS: `.nb-defbtn.on` star fill/color, `.nb-card.busy` + spinner spacing, mobile badge grouping in `responsive-print.css:5`.
5. Tests first (RED), then code (GREEN): `tests/mongo-sync.test.js` §8/§8b, `tests/mobile-touch.test.js` fixture.
6. No new i18n strings (existing keys reused); keyed build + `--check`; screenshots; one `AGENTS.md` bullet recording the contract.
