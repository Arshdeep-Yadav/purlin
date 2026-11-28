# Target design — DB command path (Phase 4)

**What does not change:** public `PurlinDb` methods and `Result` shapes; HLC
conflict/no-op semantics; outbox emission on every mutation; idempotent
checksummed schema steps; replica convergence; 269+ green tests.

## Target shape

1. **`RemoteOpApplier`** (D-001): keep the seam `apply(op: RemoteOp): { applied, conflict }`
   exactly as callers (`SyncEngine.pull`) and tests use it. Behind it, an adapter
   map `entityType → (payload, ctx) => void`; `ctx` owns HLC staleness checks,
   conflict-row insertion and the op-log insert. Local write SQL and remote
   write SQL share one `EntityRules.normalize` implementation (D-004) so a new
   entity type edits one adapter, not four switch sites.
2. **`CommandApplier`** (D-002): keep `dispatch(command): Result<...>` as the seam.
   Internally, one adapter per command receives `ctx` with `hlc`, `recordOp`,
   `reindex` and activity insertion. Validation runs once before the transaction
   (D-010 pattern); no `loadState()` re-read for a single row.
3. **`EntityStore<T>`** (D-003): internal seam `save/get(type,id)` behind
   `PurlinDb`; row mappers (`341-450`) move inside. Callers keep their current
   `list*`/`get*` methods — no public API change.
4. **`SchemaLedger`** (D-006, left documented): constructor seam
   `open(sqlite): SchemaHealth`; deferred because no git rollback exists and
   checksum drift is a team-wide write hazard.

## Fix sequence

1. Low-risk deletions and duplicated validation (D-007…D-010) — done.
2. Renderer/main deep modules and error boundaries (separate slices).
3. `EntityRules.normalize` shared by dispatch and remote appliers.
4. `EntityStore<T>` with `get` by id (removes table rescans).
5. `RemoteOpApplier` adapter map, then `CommandApplier` adapters — each behind
   unchanged seams, verified with the existing two-replica and op-log tests.

## Deletion test

Deleting `RemoteOpApplier` would push 19 branches back into `SyncEngine.pull`;
deleting `CommandApplier` would push four switch passes into every caller.
Both earn their keep by concentrating complexity at one seam.
