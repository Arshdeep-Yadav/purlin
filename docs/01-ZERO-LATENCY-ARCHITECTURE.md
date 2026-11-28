# 01 — Zero-lag and zero-loading-screen architecture

**Status: MANDATORY ENGINEERING CONTRACT.**
Owner: Perf Lead. Applies to every surface in every milestone.

> **Guarantee:** no full-page loading screen, no blocking spinner, no skeleton
> flasher on any local interaction. Every screen renders real data immediately
> from local memory and native SQLite. `--m-route` is **0ms** by contract
> ([00-BRAND](00-BRAND-AND-DESIGN-LANGUAGE.md) §3.3).

---

## 1. Latency budgets (CI-enforced)

| Interaction | Hard target (p95) | Failure trigger |
|---|---|---|
| Cold launch → interactive first paint | ≤ 800ms warm / ≤ 1,400ms cold | PR blocked if > 1,500ms |
| Route switch (List ↔ Board ↔ Detail ↔ Docs) | **0ms** loading state (≤16ms one frame) | Any spinner component rendered |
| Local write | **0ms** perceived / ≤ 8ms SQLite commit | UI blocks on IPC |
| Command palette open + keystroke filter | ≤16ms open / ≤8ms per keystroke (10k issues) | Dropped frame >16.6ms |
| FTS5 search (10k issues + docs + boards) | ≤25ms query | >50ms |
| List scroll (10k issues) | 60/120fps, frame ≤8ms | Any jank >16ms |
| Whiteboard open (500 elements) | ≤150ms warm / ≤280ms first | Blocking splash overlay |
| Slide switch (`→`/`←`) | ≤16ms viewport lock + optional 160ms crossfade | Canvas re-layout jump |

Enforcement: Playwright DOM assertion (zero spinner/skeleton selectors during
local navigation) plus a frame-time trace on every renderer-touching PR.

---

## 2. Six rules that eliminate loading screens

### Rule 1 — Synchronous bootstrap snapshot before `ready-to-show`

Electron never reveals a blank window or "Loading workspace…".

1. Main reads a compact **Bootstrap Payload** (workspace metadata, sidebar
   counts, pinned views, profile, top 100 rows of the last route) directly from
   native SQLite (~3–8ms) before showing `BrowserWindow`.
2. Preload injects it synchronously into `window.__PURLIN_BOOTSTRAP__` **before**
   `createRoot().render()`.
3. React mounts with populated state on frame 1; `show()` happens on
   `ready-to-show`. The first visible frame is the live workspace.

### Rule 2 — Optimistic write pipeline, zero network blocking

- Renderer applies the pure `@purlin/core` reducer in memory (0ms) and dispatches
  `cmd:dispatch` over IPC asynchronously.
- Main validates, writes entity + `op_log` + `outbox` in one `BEGIN IMMEDIATE`
  transaction (~2–5ms), emits a patch to all windows.
- Validation/disk-full failure rolls the optimistic state back deterministically
  and shows a non-blocking toast with the exact error code.

### Rule 3 — Native read/write separation and pragmas

SQLite lives in a dedicated Electron `UtilityProcess` with a direct
`MessagePort` for hot read streams; Main mediates privileged writes and security
gates. One serialized write connection + read-only pool (`PRAGMA query_only=ON`).

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
PRAGMA cache_size = -32000;          -- 32 MB/connection
PRAGMA temp_store = MEMORY;
PRAGMA mmap_size = 1073741824;       -- 1 GB mmap
PRAGMA journal_size_limit = 67108864;
PRAGMA foreign_keys = ON;
```

Driver is `better-sqlite3@13.2.0` (pinned major). `node:sqlite` is stable in
Node 24 / Electron 45 and removes native rebuild risk — evaluated as
**ADR-015**; do not swap silently during implementation.

### Rule 4 — Speculative prefetch and idle pre-warm

- Hover/arrow-key on a row, doc link, or sidebar view starts a read (~2ms); by
  `mousedown` (~60–120ms later) the entity is in the renderer LRU (250 entities).
- Excalidraw is excluded from the startup bundle and dynamically imported via
  `requestIdleCallback` 1.5s after first paint. `/board/:id` opens a parsed
  module in <100ms.
- Keep-alive cache: last 2 boards and active list scroll positions stay mounted
  offscreen / serialized so Board → Issue → Board is 0ms.

### Rule 5 — Fine-grained reactivity, strict virtualization

No large arrays in one Context. Entity-normalized `Map<Id,Entity>` with per-row
atomic subscriptions; editing `PUR-142` re-renders only that 36px row. All lists,
boards, feeds, and palette results use fixed-height virtualization
(`@tanstack/react-virtual`, `overscan: 12`) with keyset cursor pagination —
never `OFFSET`.

### Rule 6 — Progressive background work, never modal

Only external async work exceeds 50ms, and none of it blocks:

- AI streams tokens inline into a live draft card; `Esc` cancels. (AI proxy is
  in Main; see [05-SECURITY-AND-AI-GOVERNANCE](05-SECURITY-AND-AI-GOVERNANCE.md).)
- Hub sync runs in background; a 12px sidebar pill reads `Synced` or
  `Offline · 4 queued`.
- PDF export / embeddings run in a `UtilityProcess`; renderer stays ≥60fps.

---

## 3. Acceptance gates

1. Playwright: zero spinner/skeleton selectors on 20 local navigation paths.
2. Frame trace: p95 ≤16ms for route switch, palette keystroke, slide switch.
3. Cold/warm launch budgets measured on a 2019-class laptop.
4. Full suite passes with OS network interfaces disabled.
5. A board with 500 elements opens within the budget with no splash overlay.

Every exception to these budgets requires an ADR and a named user request.
