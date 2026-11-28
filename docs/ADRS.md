# Architecture decision records

ADR-001…014 carried from the original planning package; ADR-015…021 added by
the 2026-11-26 primary-source verification pass
([`research/2026-11-VERIFICATION.md`](research/2026-11-VERIFICATION.md)).
Each ADR records the rejected alternative so it is not re-proposed.

---

## ADR-001 — Local-first; hub is a relay, not authority

**DECIDED.** Every client holds a full SQLite replica and is authoritative for
its own writes. The hub stores/orders ops, serves snapshots, relays blobs;
it never applies domain rules. **Rejected:** server-authoritative (breaks
offline, hub becomes SPOF); pure P2P (no late-joiner bootstrap, no cross-network
story). **Revisit** if teams exceed ~20 people or need cross-org sharing.

## ADR-002 — Electron, not Tauri, not a browser app

**DECIDED.** Electron + `electron-vite`, TypeScript. Canvas-heavy Excalidraw
needs one rendering engine; Node in main makes SQLite, MCP stdio, and workers
boring. **Rejected:** Tauri v2 (WebKitGTK canvas risk, second language for
MCP); browser + daemon (storage quotas, no second-display window); native
(2–3 codebases). Cost ~120MB installer / ~250MB RSS accepted. **Revisit** if
binary size blocks adoption or WebKitGTK improves enough.

## ADR-003 — SQLite as the only store

**DECIDED.** `better-sqlite3` in main, WAL, hand-written SQL.
**Rejected:** IndexedDB (no joins/FTS5, trapped in browser profile); SQLite
WASM+OPFS (slower, less accessible); Postgres (server for single-user tool);
JSON files (no query engine, corruption on concurrent writes). See ADR-015.

## ADR-004 — Two sync mechanisms: LWW op-log and Yjs

**DECIDED.** Field-level LWW by HLC with a conflict row for scalar issues;
Yjs CRDT for docs and boards **from P3**. v1 uses `body_md` / `scene_json`
solely — no `ydoc_snapshot` drift. **Rejected:** CRDT for everything (heavy,
no natural field-change feed); LWW for everything (clobbers paragraphs/elements);
OT (central server, harder offline). **Revisit** if issue co-editing is requested.

## ADR-005 — Excalidraw unmodified; presentation is ours

**DECIDED.** Use published `@excalidraw/excalidraw@0.18.1` with documented props
and imperative API only; own ~400-line overlay over frames (`getCommonBounds`,
`scrollToContent`, `viewModeEnabled`, `exportToCanvas`). Verified: package types
expose frames (`frame.d.ts`, `actionFrame.d.ts`) but no presentation module.
**Rejected:** fork; `patch-package`; custom canvas. **Revisit** if upstream
exports a presentation API. See ADR-017 for the export-API pin.

## ADR-006 — AI calls proxied through main

**DECIDED.** Renderer sends intent; Main builds prompt, redacts, enforces
policy, calls provider, streams back. Keys in `safeStorage`; dev `.env`.
**Rejected:** renderer `fetch` (keys in untrusted process); local proxy port
(extra attack surface); cloud relay. **Revisit** if a provider needs a
browser-only SDK — then a worker with a narrow message protocol.

## ADR-007 — Local model by default, cloud by explicit consent

**DECIDED.** Ollama/LM Studio first-class; cloud opt-in per workspace; no silent
fallback; permanent egress badge. **Rejected:** cloud-first; BYOK-only; bundled
4GB model. **Revisit** if a <500MB model runs well on integrated GPUs.

## ADR-008 — MCP is the agent interface; no bespoke REST for agents

**DECIDED.** `@purlin/mcp` with stdio (primary) and Streamable HTTP (hub);
tools call the same repositories as UI; scoped tokens. **Rejected:** CLI only;
REST only; direct SQLite for agents. **Revisit** if MCP is superseded — the
repository layer is the port. See ADR-016 for the spec revision.

## ADR-009 — One FTS5 index maintained by application code

**DECIDED.** Single `search_index`, written in the same transaction, board text
extracted from scene JSON. **Rejected:** external-content FTS + triggers
(cannot parse JSON); LIKE queries (no ranking); separate search service.
**Revisit** if search quality needs embeddings as a second signal.

## ADR-010 — Hand-written SQL, no ORM

**DECIDED.** Typed row mappers and prepared statements. **Rejected:** Prisma,
Drizzle, Kysely (one less dependency, full control over FTS/CTE). **Revisit**
if repo CRUD exceeds ~2k lines — then Kysely for simple CRUD only.

## ADR-011 — Tailwind v4 plus CSS custom properties

**DECIDED.** Tokens as CSS variables in `packages/ui/tokens.css`; Tailwind v4
for layout; `cva` variants. **Rejected:** CSS Modules only; styled-components/
emotion; Vanilla Extract. Lint rejects hard-coded hex in class names.
**Revisit** if utility strings obscure component structure.

## ADR-012 — Hub auth via PAKE pairing and device keys; no passwords

**DECIDED.** SPAKE2+/RFC 9383 over a 6-digit code, Ed25519 device identity,
opaque bearer tokens, TLS with SPKI pinning. **Rejected:** password + JWT;
pre-shared API key; OAuth/OIDC (no IdP in target); magic links. **Revisit** if
an org with an IdP wants SSO — add OIDC, not replace. See ADR-019 for library.

## ADR-013 — Op-log compaction on hub, snapshots on client

**DECIDED.** Compact every 500 ops / 10min, retain 90 days, serve
snapshot + ops since; clients keep 30 days for outbox/undo. State-preserving
proof by replay-vs-snapshot deep equality. **Rejected:** never compact;
immediate compaction; client-only compaction. **Revisit** above ~1M ops.

## ADR-014 — pnpm workspaces, no build orchestrator yet

**DECIDED.** pnpm + TS project references; no Turborepo/Nx/Lerna.
**Rejected:** Turborepo/Nx (configuration for a <1min build); single package
(loses dependency-direction enforcement). **Revisit** if CI >5min.

---

## ADR-015 — `node:sqlite` vs `better-sqlite3` (PROPOSED)

**Context.** Node 24 (bundled by Electron 45.5.0) ships `node:sqlite` as stable;
`better-sqlite3@13.2.0` is mature but needs native rebuilds and `asarUnpack`.
**RESOLVED (2026-11-27): use `node:sqlite`.** `better-sqlite3` packaging failed
because `electron-rebuild` needs Visual Studio and a path without spaces. A
small `Sqlite` facade (`packages/db/src/sqlite.ts`) covers `exec`, `prepare`,
`pragma`, named parameters and transactions; all 68 tests pass and the packaged
Electron binary creates a real WAL workspace. The hub stays on `better-sqlite3`
because it runs in plain Node. **Rejected:** shipping a Node-built native
binary with an Electron ABI mismatch.

## ADR-016 — MCP `2026-07-28` with SDK v2, stateless core

**DECIDED.** Target `2026-07-28` using `@modelcontextprotocol/server` +
`@modelcontextprotocol/client` (v2). Implement `server/discover`, no sessions,
no `initialize`, MRTR for elicitation, `resultType`, `ttlMs`/`cacheScope`.
Do not use deprecated Roots/Sampling/Logging or removed `ping`.
**Rejected:** v1 `@modelcontextprotocol/sdk` (legacy; only 6 months of fixes
after 2026-07-27); sessionful design; custom protocol.

## ADR-017 — Excalidraw exact pin `0.18.1`; no `exportScene` in v1

**DECIDED.** Pin `@excalidraw/excalidraw@0.18.1` exactly. `exportScene` appears
under `## Unreleased` on master (2026-10-18) and **is not in 0.18.1**; use
`exportToCanvas`/`exportToBlob`/`exportToSvg` and `appState.frameRendering`.
**Rejected:** `>=0.18.1` range (silently crosses the breaking rename); coding
against unreleased APIs. **Revisit** on 0.19 release with an export-API diff PR.

## ADR-018 — Async `safeStorage` only

**DECIDED.** `isAsyncEncryptionAvailable` / `encryptStringAsync` /
`decryptStringAsync` exclusively; handle `shouldReEncrypt` and Linux
`basic_text` refusal. **Rejected:** sync API (deprecated, removed in Electron 46).
Do not name Electron 46 as current — stable is 45.5.0 as of 2026-11-26.

## ADR-019 — No unaudited PAKE library in the trust path

**DECIDED.** Do not depend on `@cipherman/pake-js@0.1.1` (single maintainer,
published 2026-04, no audit/test vectors). v1 pairing uses TLS 1.3 + SPKI pin
+ one-time high-entropy code with HKDF. Any PAKE requires a reviewed
implementation, RFC 9383 test vectors in CI, and a named owner. **Rejected:**
shipping a 0.1.x crypto dependency because it cites the right RFC.

## ADR-020 — TypeScript 7 adoption gated by build spike

**PROPOSED.** Registry latest is 7.0.2 (Go-native compiler, released
2026-07-08). Validate `electron-vite`, lint, and type-check under TS 7 in M0;
if green, adopt; if not, pin 5.9 with a written reason. **Rejected:** leaving
"5.9" in a 2026 document as if current, or adopting a compiler rewrite untested.

## ADR-021 — SPDX `FSL-1.1-ALv2`

**DECIDED.** `package.json` `license` fields use `FSL-1.1-ALv2`; the long name
`FSL-1.1-Apache-2.0` stays in prose. Conversion is to Apache-2.0 two years
after each release. **Rejected:** treating the long name as an SPDX identifier.

## ADR-022 — Ordered, checksummed schema steps with an in-place forward path

**DECIDED.** After `0001_init.sql`, schema changes are an ordered list of
idempotent steps in `SCHEMA_STEPS` (db.ts). Each step is applied in a transaction,
recorded in `schema_migrations` with a SHA-256 checksum, and advances
`user_version`. Reopening an older database applies every unrecorded step
idempotently without rewriting data; a recorded checksum that differs from this
build is reported via `schemaHealth()` and Settings rather than blocking writes.
**Rejected:** ad-hoc `CREATE TABLE IF NOT EXISTS` / `ensureColumn` calls in the
constructor (no history, no forward path, silent replica drift); hard failure on
checksum mismatch (one upgraded member could brick a team's write path); a
full migration framework with down-migrations (unused, more surface). **Revisit**
if a step ever needs a destructive table rebuild — then introduce explicit
versioned rebuild steps with a backup first.

## ADR-023 — Approved writes are reversible through compensating ops

**DECIDED.** `approval.decide` captures a full before-image plus the human
approver id. `approval.revert` restores those exact fields, bumps the issue
version, and emits an `approval.revert` op through the existing op-log/outbox so
every replica converges. Revert is human-only in UI and MCP; pending, rejected
and already-reverted approvals are refused in the pure reducer. **Rejected:**
local row delete (desyncs replicas); trusting the approval patch alone (loses
unpatched fields); letting agents revert their own work (breaks the human
approval key). **Revisit** if partial-field approval patches need field-level
conflict rows — the current compensating op is whole-issue LWW by HLC.
