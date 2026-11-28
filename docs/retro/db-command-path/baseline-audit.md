# Baseline audit — DB command path

Phase 1 evidence, captured before any edits. Reviewer: parallel `codebase-design`
pass over `packages/db/src/db.ts` and its direct callers. No CodeScene MCP score:
the server is not configured in this harness, and no score was invented.

**Snapshot:** `pnpm test` 269 passed / 42 files; `typecheck`, `build`,
`check:release` and link check green. No git repo (`git rev-parse` fails), so no
diff/blame/rollback safety net.

## Findings (file:line)

1. `applyRemoteOp` is a 268-line, ~19-branch seam duplicating local write SQL and
   validation — `packages/db/src/db.ts:1906-2173`; e.g. polls `1995-1998` vs
   `1674-1676`, reviews `2004-2008` vs `1686-1688`, digests `1359-1373` vs
   `2036-2039`.
2. `dispatch` is a 509-line, three-pass switch over a 31-variant union —
   `db.ts:1340-1848`; validation `1343-1479`, writes `1518-1801`, result mapping
   `1803-1847`; `loadState()` re-read at `1555,1601,1620`.
3. Thin read helpers re-scan whole tables to fetch one row — `db.ts:748-756,
   785-793,816-850,938-945,991-1035,1080-1134,1207-1247,1271-1338`; worst
   `listDigests()` at `869,887,1839` and `listCycles()` at `1662,1836`.
4. Validation is duplicated across dispatch, remote appliers and callers —
   `db.ts:1378` vs `packages/mcp/src/tools.ts:184-186`; `db.ts:1359-1373` vs
   `2036-2039`; `db.ts:1422-1444` vs `2118-2135`.
5. Schema ledger is co-resident with domain code — `db.ts:119-270,533-614,574-591`.
   Low leverage, highest checksum-drift risk.
6. Test-only production methods: `listBoards` `db.ts:1330`, `explain` `:568`,
   `setIssueHlc` `:2175`; `createDigest` `:879` is a 3-line pass-through to
   `insertDigest`.

## Invariants held fixed

HLC conflict/no-op semantics (`1917-1921`, `1864-1867`, `2170-2171`); outbox
emission on every mutation (`1856-1860`, `871-875`, `888-890`, `1119`, `1156`,
`1172`, `1889-1903`); idempotent checksummed schema steps (`272-274`, `544-566`,
`602-614`); public `Result` shapes; 269 green tests.

## Decision

Fix-forward only. Deep-module extracts (`RemoteOpApplier`, `CommandApplier`,
`EntityStore`) are registered as P1 but sequenced after low-risk deletions and
renderer/main wins, because no git rollback exists.
