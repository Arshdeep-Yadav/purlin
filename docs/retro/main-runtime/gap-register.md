# Gap register — main process & IPC

**Perimeter:** `apps/desktop/src/main/index.ts`, `main/scheduler.ts`, `preload/index.ts`,
`shared.ts`, `packages/mcp/src/cli.ts`.

**Current phase:** 3 — gap analysis from the parallel main-process audit.

**Invariants:** locked workspace rejects non-auth channels;
`bootstrap-sync` stays synchronous; `cmd:dispatch` returns `Result` and never
throws; digests remain proposal-only; dedupe per `(scheduleKey, windowStart)`;
timer `unref()`; exactly one active recipe.

| ID | Axis | Gap | Evidence | Forward fix | Severity | Effort | Status |
|----|------|-----|----------|-------------|----------|--------|--------|
| M-001 | practice | IPC handlers had no shared error boundary; failures were invisible | `main/index.ts:234-238` | `main/rpc.ts:createIpcHandler` — one lock check, await, log-and-rethrow boundary for 64 gated channels; auth channels and bootstrap-sync unchanged | P1 | M | done |
| M-002 | practice | `PurlinApi` was a 72-method hand-written pass-through with duplicated types | `preload/index.ts:11-88`; `shared.ts:5,14` | `preload/bridge.ts:createBridge` over a 70-entry channel map; `Cycle` re-exported from core; method/channel counts unchanged | P2 | M | done |
| M-003 | correctness | Recipe/default schedule keys used different prefixes, allowing duplicate digests on source switch | `main/scheduler.ts:30-66` | Prefix defaults with `default-`; version-prefix recipes | P1 | S | done |
| M-004 | thinking | Startup and `loadURL`/`loadFile` have no rejection handling; DB lifecycle split across activate/close | `main/index.ts:42-44,546-566` | Logged rejection handlers at both sites now; full `WorkspaceRuntime` deferred (no rollback without git) | P2 | M | done (partial) |
| M-005 | selection | Dead `cairn.ts` MCP bridge; duplicated avatar allowlist; `width: audience ? 1280 : 1280` | `mcp/src/cairn.ts:1`; `main/index.ts:372,389`; `main/index.ts:66` | Bridge deleted, ternary collapsed; avatar allowlist already single-sourced in tools.ts | P3 | S | done |

## Phase 6 closure (re-audit)

Main runtime **CLOSED**: one error boundary at `rpc.ts:14-29` with 64 gated
channels and separate auth/bootstrap-sync paths; typed 70-channel map at
`bridge.ts:10-81`; startup and renderer-load rejection handlers present;
schedule keys prefixed consistently. No new tangles found.
