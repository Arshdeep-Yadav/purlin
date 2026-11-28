# 03 — Architecture and codebase design

**Status: DECIDED.** Owner: Architect.
Corrections applied from [`research/2026-11-VERIFICATION.md`](research/2026-11-VERIFICATION.md):
Excalidraw `exportScene` is unreleased, MCP SDK v2 / stateless core, no unaudited
PAKE dependency, `node:sqlite` ADR.

---

## 1. Topology

```
Electron main + preload + renderer
  Renderer  React 19 · Tiptap · Excalidraw · optimistic store · zero FS/net
     │ typed contextBridge IPC          │ direct MessagePort
  Main      CommandBus · PolicyEngine · async safeStorage · AI proxy · windows
     │                                   UtilityProcess  SQLite read pool · FTS5 · PDF · embeddings
     ▼
Local workspace folder (0700): purlin.db (WAL, 0600) · blobs/ · backups/
     │                                   │
Coding agents (stdio / HTTP)      Optional Team Hub (LAN)
Claude / Cursor / Codex / Zed     stateless op relay + seq · loopback · MCP edge
     │
Optional Cairn (peer, never a dependency)
```

Three statements:

1. **Every client is a full replica.** Killing the hub does not stop work.
2. **Hub is a relay and sequencer, not authority.** It never owns an issue.
3. **Mesh is an optimization, not a second protocol.** Same `OpBatch`, minus
   `hub_seq`; dedupe by `op_id`.

## 2. Process boundaries

| Process | Responsibility | Never |
|---|---|---|
| Renderer | UI, Excalidraw, Tiptap, local view state, optimistic updates | Touch filesystem, hold keys, open sockets |
| Main | Sole write authority, command validation, RBAC, AI proxy, keychain (async `safeStorage`), presentation windows | Render product UI |
| UtilityProcess | Heavy reads, FTS5, PDF, local embeddings | Own data |
| Hub (separate app) | Relay, auth, audit, presence, blob store | Interpret domain rules |

`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, strict CSP.
The renderer is treated as semi-trusted: it can request commands; Main validates
every command against schema + capability. A compromised renderer yields no DB
access, no keys, no arbitrary sockets.

`electron-builder` must unpack native modules:

```yaml
asarUnpack:
  - "node_modules/better-sqlite3/**"
```

Enable ASAR integrity checks.

## 3. Monorepo and dependency DAG

pnpm workspaces + TypeScript project references. No Turborepo/Nx until CI >5min.

```
apps/desktop/src/main/        lifecycle, IPC router, AI proxy, safeStorage, windows
apps/desktop/src/preload/     frozen contextBridge + synchronous bootstrap injection
apps/desktop/src/workers/     sqlite-reader, pdf-export, embedder
apps/desktop/src/renderer/    React 19 UI, store, routes, Excalidraw/Tiptap hosts
apps/hub/src/                 LAN relay, pairing, snapshot compactor, MCP edge
packages/core/                types, Zod commands, reducers, HLC, ULID — no I/O
packages/db/                  migrations, pragmas, parameterized SQL repositories, FTS5
packages/ai/                  Ollama/LMStudio/BYOK adapters, PolicyEngine, Redactor, evals
packages/mcp/                 MCP 2026-07-28 tools/resources, stdio + Streamable HTTP
packages/ui/                  OKLCH tokens, primitives, keyboard manager, logo SVGs
skills/purlin/                core workspace skill
skills/purlin-board/          board/presentation skill
```

Enforced edges (ESLint boundary rules): `core → nothing` (only Zod + ULID/HLC);
`db|ai|ui → core`; `mcp → core, db` (repositories only); `renderer → ui, core`
(**never** `db`, `ai`, `mcp`, or Node built-ins); `main → db, core, ai, mcp`;
`hub → db, core`.

## 4. Write path

```
keypress → typed Command (zod) → IPC cmd:dispatch
  → main: authorize(capability) → validate → BEGIN IMMEDIATE
      → reducer → entity rows → op_log(op_id, hlc, payload) → outbox
  → COMMIT → IPC reply {ok, entity, version} → renderer reconciles optimistic state
```

One transaction per command; optimistic UI with reconciliation; idempotent by
`command_id`. Read path: keyset pagination, view queries (not tables), normalized
pages + facets, FTS5 `bm25()` with snippets, renderer LRU invalidated by change
feed. No ORM.

## 5. Sync

Op envelope `{opId, deviceId, hlc, entity, entityId, kind, fields?, snapshot?,
baseVersion?, schema}`; HLC `[wall_ms, counter, device_id]` lexicographically
sortable, clamps to max observed + 1.

Hub endpoints: `POST /v1/pair`, `POST /v1/sync/push`, `GET /v1/sync/pull?since=`,
`GET /v1/sync/snapshot?since=`, `WS /v1/sync/live`, `POST /v1/blobs`,
`GET /v1/blobs/:sha256`, `GET /v1/presence`. Hub assigns `hub_seq`; clients keep
`last_hub_seq` per peer. Compaction every 500 ops / 10min, snapshot + 90d ops,
provably state-preserving (replay-vs-snapshot deep-equality test).

Conflict rules: scalar issues → LWW by HLC with loser row in `conflicts`;
labels/relations → set union with tombstone removal; comments → append-only;
docs/boards → Yjs **from P3** (v1 `body_md`/`scene_json` sole authorities, no
`ydoc_snapshot`); deletions → 90-day tombstones. Conflicts Inbox: field, local,
remote, timestamps, keep-local/remote/merge. Nothing silently lost.

**No LAN discovery in v1 (YAGNI).** Hub and mesh were examples of a topology,
not a requirement to connect over a LAN. A small team — or a single user — runs
the hub on the **same machine** over `127.0.0.1`: the app is client and server
at once, with no discovery, no mDNS and no UDP broadcast. The hub binds
loopback by default; an operator who explicitly wants other devices points them
at a URL and pairs with a one-time code. Skip mDNS/UDP until a real multi-device
LAN user asks.

## 6. Whiteboard — verified API surface

**Pin `@excalidraw/excalidraw@0.18.1` exactly.** Registry (2026-11-26): latest
stable is 0.18.1, MIT, peers React 17/18/19. Package root exports
`Excalidraw`, `getSceneVersion`, `restore*`, `serializeAsJSON`,
`exportToCanvas`, `exportToBlob`, `exportToSvg`, `exportToClipboard`.

- `exportScene` is **on master under `## Unreleased` (2026-10-18)** and **is not
  in 0.18.1**. It replaces `exportToCanvas`/`exportToBlob`/`exportToSvg` and
  moves `appState.frameRendering` → `config.frames`. **Do not code against it.**
  Add a migration ticket for 0.19.
- In 0.18.1 use the `exportTo*` functions and confirm `appState.exportingFrame`
  / `appState.frameRendering` in the pinned `@excalidraw/utils@0.1.8` declarations
  during the M0 spike.
- Open-source package has **no presentation module** (types expose `frame.d.ts`
  and `actionFrame.d.ts` only). Presentation is ours.
- Unmodified component, documented props + imperative API only. No fork, no
  `patch-package`. Scene-level persistence, 400ms debounce, flush on blur/unload.
- Mermaid XSS: `@excalidraw/mermaid-to-excalidraw@2.2.2` declares `mermaid@^11.12.1`
  (≥11.10.0 fixed CVE-2025-54881). CI gate: fail if any resolved `mermaid < 11.10.0`.
- Sanitize imported/exported board assets: 4MiB SVG cap, raster MIME allowlist,
  reject `image/svg+xml` and external network URLs.

Presentation engine: Main owns `activeSlideIndex`, broadcasts to presenter and
audience windows. Slide = frame via `getCommonBounds(frame.children)`,
`viewModeEnabled: true`, `scrollToContent(frameElements, { fitToContent: true,
animate: false })`; overlay chrome in React; 160ms crossfade on overlay only;
`Esc` exit restores exact prior viewport; `B` blackout, `L` laser, `F` fit/fill,
`N` notes. PDF: per-frame `exportToCanvas` at 2× DPR → `pdf-lib`, one page/frame.

## 7. AI

```
renderer {action, threadId, contextRefs[], providerId}
  → main/AIProxy: PolicyEngine → ContextBuilder → Redactor → Provider → ToolBroker
  → stream tokens + citations + proposal cards
```

Keys never cross the bridge (`{configured, provider, last4}` only). Context is
explicit, never "whole DB". Writes are proposals. Local-only makes cloud
providers unselectable and blocks non-loopback egress. No MCP Sampling — call
provider APIs directly (Sampling is deprecated in `2026-07-28`).

## 8. MCP — `2026-07-28`, SDK v2

Use `@modelcontextprotocol/server` + `@modelcontextprotocol/client` (v2, stable
line implementing `2026-07-28`), not the legacy v1 `@modelcontextprotocol/sdk`.

- **Stateless core:** no `initialize` handshake, no `Mcp-Session-Id`. Every HTTP
  request is an independent `POST /mcp` carrying `MCP-Protocol-Version:
  2026-07-28`, `Mcp-Method`, `Mcp-Name`; optional `x-mcp-header` mirrors into
  `Mcp-Param-{Name}`. Implement mandatory `server/discover`. Version mismatch →
  `UnsupportedProtocolVersionError` (`-32022`).
- `tools/list` deterministic order with `ttlMs` + `cacheScope`. Business failures
  return `{isError:true}`; MRTR returns `resultType:"input_required"` with
  `inputRequests`, client retries with `inputResponses`. Never use removed
  `ping`, `logging/setLevel`, roots, SSE resumability.
- Read-only mirror `/mcp/readonly` for unattended agents; scoped `/mcp` for
  writes. **No `delete_workspace`, `admin`, shell, path, or arbitrary URL tools.**
- Bind loopback; validate `Origin` (403 on mismatch → DNS-rebinding defense);
  RFC 8707 canonical URI audience on OAuth 2.1 tokens.

### Tool surface (shared by both transports)

| Tool | Tier | Scope | Purpose |
|---|---|---|---|
| `workspace_brief` | read | `read` | Active projects, cycle, my issues, recent decisions, risks |
| `list_issues` | read | `read` | Filter by project/state/assignee/cycle/label/text; paginated |
| `get_issue` | read | `read` | Issue + comments + relations + linked docs/boards + activity |
| `search` | read | `read` | FTS ranked with snippets |
| `list_projects` | read | `read` | Projects, modules, cycles with counts |
| `read_board` | read | `read` | Board metadata + frame list + extracted text |
| `get_decision` | read | `read` | Decision record by id |
| `sync_status` | read | `read` | Pending ops, last sync, conflicts |
| `create_issue` | propose | `write:issues` | Draft; creates only with `confirm:true` |
| `update_issue` | propose | `write:issues` | Field patch; returns diff |
| `create_doc` | propose | `write:docs` | Draft spec doc; confirm to persist |
| `create_frame` | propose | `write:boards` | Scratch-layer frame proposal |
| `add_comment` | write | `write:issues` | Append-only, attributed |
| `link_entities` | write | `write:issues` | Issue↔issue/doc/board frame |
| `log_decision` | write | `write:docs` | Decision + rationale + alternatives |

Resources: `purlin://workspace/brief`, `purlin://project/{id}/board`,
`purlin://issue/{id}`, `purlin://decision/{id}` — read-only, ETag from
`updated_at`. Tokens `purlin_pat_<32B>` stored as SHA-256, shown once, 30-day
default, `admin` never issued to agents. Rate limits 60 calls/min, 500
writes/day/token.

## 9. Failure modes

Hub unreachable → work continues, outbox grows, `Offline · N pending` · Disk
full → reject before commit, banner, no partial op · Corrupt SQLite → read-only
+ restore offer · Newer schema → refuse write · Clock skew → HLC clamps ·
Provider timeout → stream aborts · Invalid model JSON → show raw + retry, never
apply · Excalidraw error → boundary on board route only · MCP disconnect → clean
exit, no orphan writes · Two devices, same field → LWW + conflict row.

## 10. Test seams (TDD contract)

`IssueStore`, `DecisionStore`, `CommandBus`, `SyncEngine`, `AIProvider`,
`WhiteboardPersistence`, `Clock`, `PolicyEngine`, `McpServer`. If a component
cannot be tested through one of these, it is too coupled. Build: `electron-vite`
+ `electron-builder`; signed updates staged verify→apply-on-quit.
