# Gap register — DB command path

**Perimeter (Phase 0):** `packages/db/src/db.ts` (schema steps, `bootstrap`,
`loadState`, `dispatch`, `applyRemoteOp`, list/get helpers), its migration SQL,
and direct callers `apps/desktop/src/main/index.ts`, `packages/mcp/src/tools.ts`,
`packages/sync/src`. Blast radius: every read/write, sync, and MCP tool.

**Out of scope:** renderer state management (separate slice), presentation/board
renderer, packaging/signing.

**Current phase:** 3 — gap analysis from `baseline-audit.md`.

**Invariants that must not change:** proposal-only writes and human approval;
HLC conflict handling; outbox emission on every mutation; idempotent checksummed
schema steps; replica convergence; zero-loading contract; all green gates.

| ID | Axis | Gap | Evidence | Forward fix | Severity | Effort | Status |
|----|------|-----|----------|-------------|----------|--------|--------|
| D-001 | practice | `applyRemoteOp` duplicated write SQL across ~19 branches | `db.ts:1906-2173` | Internal null-prototype adapter map, one entry per entity type; shared HLC/conflict/op-log path unchanged; 20-type matrix test | P1 | L | done |
| D-002 | practice | `dispatch` was a three-pass 509-line switch over a 31-variant union | `db.ts:1340-1848` | Internal null-prototype command adapter map; validation, HLC, transaction, activity insert and result mapping stay shared; all 31 variants test-dispatched | P1 | L | done |
| D-003 | practice | Read helpers rescan whole tables for one row | `db.ts:869,887,1662,1836` | Point lookups `getCycle`/`getDigest` and public `findIssueByRef(id|identifier)` replace `list().find()`; MCP uses the indexed lookup | P2 | M | done (partial) |
| D-004 | practice | Validation duplicated across dispatch, remote apply and MCP tools | `db.ts:1378,1359-1373,1422-1444`; `tools.ts:184-186` | After D-001/D-002, remaining duplication is defensive coercion of untrusted remote payloads vs local command validation — different trust levels | P2 | M | wont-fix (sharing would weaken remote hardening) |
| D-005 | practice | Test-only methods and pass-throughs in production class | `db.ts:1330,568,2175,879` | `explain`/`setIssueHlc`/`listBoards` still used by tests that need private DB internals; `createDigest` already a bare pass-through | P2 | S | wont-fix (deleting would force weaker index/conflict tests; no private SQL seam) |
| D-006 | thinking | Schema ledger co-resident with domain dispatch, no rollback path | `db.ts:119-270,533-614` | `SchemaLedger` module at constructor seam; keep checksums | P2 | M | leave-documented (no git; migration risk) |
| D-007 | selection | Dead Cairn MCP bridge and its dependency | `packages/mcp/src/cairn.ts:1` | Bridge file and re-export deleted; dep retained because four MCP tests import `Client` | P3 | S | done (partial) |
| D-008 | practice | `FEATURE_TRACE` and `isValidUlid` exported but only used by tests | `core/src/trace.ts:3`, `ids.ts:22` | Exports and test-only consumers removed | P3 | S | done |
| D-009 | practice | `resolveIdentifierCollision` duplicates inline collision logic | `sync/src/index.ts:80` | Export and dedicated test removed; inline logic kept | P3 | S | done |
| D-010 | correctness | Cycle update validated twice; in-transaction re-check threw instead of returning typed error | `db.ts:1343,1625` | Pre-transaction validation for create+update now covers both; typed errors preserved | P1 | S | done |
| D-011 | practice | `CommandContext` exposes ~26 fields + 9 setters to every adapter, recreating coupling | `db.ts:527-559` | Narrowing would reintroduce repeated derivation in 31 adapters and risk behaviour drift; no git rollback | P2 | M | wont-fix (deliberate locality trade-off) |

## Phase 6 closure (re-audit)

DB command path **CLOSED**: adapter maps verified at `db.ts:513-518,582-849` and
`521-524,1170-1172`; shared HLC/conflict/op-log at `2346-2371`; point lookups in
use. All `done` rows verified in code; no regression found. One redundant
ternary (`db.ts:2268`) found by the re-audit and removed. Baseline was 269 tests;
closure is 309 tests / 47 files, all gates green.
