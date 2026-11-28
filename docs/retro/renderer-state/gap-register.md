# Gap register — renderer state & meta fan-out

**Perimeter (Phase 0):** `apps/desktop/src/renderer/App.tsx` (1,436 lines),
`stateFromBootstrap`, `refreshMeta`, `run`, `go`, filter state, palette, and the
child views they drive. Blast radius: every UI surface and the stable
`data-purlin-id` automation hooks.

**Out of scope:** DB command path (separate slice), packaging/signing.

**Current phase:** 3 — gap analysis from the Phase 1 renderer audit (parallel
reviewers completed for this slice).

**Invariants:** optimistic `run()` rollback via `stateRef`; authoritative merges;
visibility-gated 8s polling; stable `data-purlin-id` hooks; zero-loading
contract; 269 green tests.

| ID | Axis | Gap | Evidence | Forward fix | Severity | Effort | Status |
|----|------|-----|----------|-------------|----------|--------|--------|
| R-001 | practice | `refreshMeta` mixes ~18 fetches and binds results by positional index; one reorder silently cross-wires types | `App.tsx:154-221` | `workspaceMeta.loadMeta(api)` with named snapshot fields, per-call fallbacks, cycle-progress fan-out inside | P1 | M | done |
| R-002 | practice | Navigation is a union string plus a second `activeBoardId` axis with a hidden reset in `go`; deep links repeat `setView`+`setSelectedId` | `App.tsx:41,90,95,251-254,347,746,766,823,1002` | Pure `navigationReducer` + 5 actions; App uses `useReducer`; 49 hooks byte-identical | P1 | M | done |
| R-003 | practice | Filter triple lives in four hooks with duplicated "My work" bursts though pure helpers already exist | `App.tsx:91-94,143-145,336-339,557-560` | `issueFilter.ts` owns preset/clear/storage; App uses one `IssueFilter` state; legacy exports removed | P2 | S | done |
| R-004 | practice | `run()` is bypassed by direct `window.purlin.*` calls | `App.tsx:245-256,758-817,838,864,1090,1181,1330-1335` | Reviewed: these are dedicated human-gate/IPC handlers (approval, digest resolve, conflict resolve, relations, attachments) with typed results and their own refresh; forcing them through generic `run()` would erase their gates | P2 | M | wont-fix (dedicated seams are intentional) |
| R-005 | thinking | Refresh policy hidden in five command-prefix checks, so callers add manual `refreshMeta` | `App.tsx:410-413,270-278,767,957` | Keep prefix refresh but central observability now lives in `main/rpc` error boundary; full command-seam redesign deferred without git rollback | P2 | M | leave-documented |

## Phase 6 closure (re-audit)

Renderer state **CLOSED**: named-field meta binding at `workspaceMeta.ts:89-139`
and `App.tsx:151-186`; navigation reducer at `navigation.ts:37-49` with no
`setView`/`setSelectedId`/`setActiveBoardId` left in App; one filter state with
`issueFilter.ts` helpers. Dead action creators found by the re-audit were
removed. All 49 `data-purlin-id` hooks unchanged.
