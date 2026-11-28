# Growth log — transferable patterns

Distinct root causes only. Titles name the pattern, not the event.

## Workspace packages resolve to `dist`, so rebuild before testing dependents

### Context
Added `approval.revert` to `@purlin/core` source, then ran DB tests. The reducer
case was visibly present in source, yet `dispatch` returned `undefined` from
`applyCommand` and tests failed with `Cannot read properties of undefined (reading 'ok')`.

### Root Cause / Core Insight
Vitest resolves `@purlin/core` through `package.json` `main: dist/index.js`, not
`src/`. Editing core source changes nothing the DB tests import until
`corepack pnpm --filter @purlin/core build` regenerates `dist`.

### The Pattern (transferable)
Next time a test behaves as though a workspace package change does not exist,
rebuild that package before rerunning the dependent tests. **Signal:** a new
discriminated-union command type is "unknown" in a consumer even though the
source switch case is present.

### Related
- ADR-020 (TypeScript build gating)

## Every remote-applied foreign key must be resolved against local lookup tables

### Context
The approve→revert convergence test failed with `FOREIGN KEY constraint failed`
when a second replica restored a before-image: the `state_id` came from the
first replica's `states` table and did not exist locally.

### Root Cause / Core Insight
Replicas are independent databases with independently generated ULIDs. Any
payload that carries a foreign-key value (state, user, relation target) is only
meaningful in its origin replica. The existing issue applier already did this
resolution; new appliers did not.

### The Pattern (transferable)
Next time adding a `applyRemoteOp` branch or restoring a snapshot on a replica,
map every FK column through a local existence check with a documented fallback.
**Signal:** `FOREIGN KEY constraint failed` inside `applyRemoteOp`, especially
only in two-replica tests.

### Related
- ADR-001 (each client is authoritative for its own writes)

## Validate before the transaction, return typed errors, never throw

### Context
Cycle creation validation was placed inside `this.db.transaction(...)` in
`dispatch`. An invalid range threw `Error: invalid cycle range` out of the
transaction instead of returning `err(...)`, breaking the command-result contract.

### Root Cause / Core Insight
`dispatch` returns `Result`; the reducer is the normal validation seam. For
commands whose state is not in `DomainState` (cycles, approvals, frame comments),
validation must still happen before opening the transaction so callers get a
typed error rather than an exception.

### The Pattern (transferable)
Next time adding a DB command that is not represented in the pure reducer,
validate all inputs at the top of `dispatch` and return `err({code,...})` before
`this.db.transaction`. Keep the in-branch check only as a defensive invariant.
**Signal:** a test expecting `result.ok === false` instead gets a thrown Error
with a stack pointing into `sqlite.ts` transaction handling.

### Related
- ADR-022 (ordered schema steps)

## A ref that is refreshed only during render is stale between sequential awaits

### Context
A "commit open issues to cycle" handler looped `await run(command)` for many
issues. Each `run()` read `stateRef.current`, but the ref was assigned only in
the component body during render. React did not re-render between await
continuations, so every optimistic update replaced state from the same stale
base and only the last issue appeared in the renderer, though SQLite had all.

### Root Cause / Core Insight
Render-time ref assignment keeps a ref current for event handlers, not for a
sequence of async operations inside one handler. The ref must be advanced by
the mutation itself, not by a later render.

### The Pattern (transferable)
Next time an async helper reads a mutable ref and is called repeatedly from one
handler, update that ref synchronously at the mutation point as well as during
render. Also check whether a "refresh" call actually refreshes the state slice
in question — a metadata-only refresh will not show issue changes.
**Signal:** N dispatches succeed but only the last result is visible in the UI.

### Related
- ADR-001 (each client is authoritative for its own writes)

## Every write path must emit its sync op, not just the command dispatcher

### Context
Scheduled digests were created by calling `db.createDigest()` directly from the
main-process scheduler, and resolved by a direct IPC handler. Both methods
looked correct and local state updated, but a second replica never saw the
decisions because only `dispatch()` emitted outbox ops.

### Root Cause / Core Insight
Outbox emission was attached to the dispatcher, not to the mutation. Any caller
that bypasses `dispatch` silently loses sync — which is invisible in single-DB
tests.

### The Pattern (transferable)
Next time adding a DB write that any non-renderer caller can invoke, put
`recordOp` inside the method that performs the mutation and let `dispatch` call
that method, rather than emitting ops from the dispatcher. Also add a test that
calls the method directly and asserts an outbox row.
**Signal:** local UI updates but a two-replica test (or a user on another device)
never sees the change.

### Related
- ADR-001 (hub relays ops)

## Replica-generated ids make natural-key UNIQUE constraints a convergence trap

### Context
Two replicas proposed a memory with the same workspace-scoped key but different
ULIDs. The remote applier used `ON CONFLICT(id)`, so the second insert hit
`UNIQUE(workspace_id, key)` and threw instead of converging.

### Root Cause / Core Insight
`ON CONFLICT(id)` only handles the same id. When a natural key is also unique,
two replicas can independently create different ids for the same logical row.

### The Pattern (transferable)
Next time a table has both a generated primary key and a natural UNIQUE key,
remote appliers should `INSERT OR IGNORE` and then `UPDATE ... WHERE` the natural
key, so both conflict shapes converge. Add a two-replica same-key test.
**Signal:** a two-replica test throws on a UNIQUE constraint only when both
sides create the same logical record.

### Related
- ADR-001 (each client is authoritative for its own writes)

## Simulated legacy state must match what the real legacy build produced

### Context
The ledger-healing test dropped all `schema_migrations` rows and expected an
empty ledger. Real legacy databases always retain the v1 `initial` row, because
`migrate()` records it in `0001_init.sql`'s transaction.

### Root Cause / Core Insight
A test fixture that over-deletes state can make the implementation look wrong.
The observed mismatch was in the simulation, not the healing logic.

### The Pattern (transferable)
Next time simulating an older schema/database version, derive the fixture from
what that version actually wrote, not from "empty everything". **Signal:** a
`toEqual([])` assertion fails with exactly one surprising row left over.

### Related
- ADR-022 (ordered schema steps)
