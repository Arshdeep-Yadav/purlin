# Purlin

> Hold the roof up.

Purlin is a local-first product workspace: issues, cycles, docs, and an
Excalidraw whiteboard that becomes a presentation — with AI that runs on your
machine or on your own key, and an MCP server that lets coding agents work
inside the same plan.

Plan, draw, present, and hand it to your agent — offline on your disk.

**Status: alpha — `v0.1.0-alpha.1`.** v1 and the team/agentic slices are
implemented and verified; not yet production-signed.
Research baseline: [competitive team & agentic gap](docs/research/2026-11-COMPETITIVE-TEAM-GAP.md).

---

## Read in this order

| # | Document | Answers |
|---|---|---|
| 00 | [Brand & design language](docs/00-BRAND-AND-DESIGN-LANGUAGE.md) | Mark, wordmark, tokens, type, motion, UX flows |
| 01 | [Zero-latency architecture](docs/01-ZERO-LATENCY-ARCHITECTURE.md) | Latency budgets, bootstrap snapshot, optimistic writes, prefetch |
| 02 | [PRD](docs/02-PRD.md) | Personas, JTBD, MoSCoW requirements, release gates |
| 03 | [Architecture & codebase](docs/03-ARCHITECTURE-AND-CODEBASE.md) | Processes, monorepo, sync, Excalidraw, MCP `2026-07-28` |
| 04 | [Database design & security](docs/04-DATABASE-DESIGN-AND-SECURITY.md) | Full DDL, collision aliases, decisions, split blobs, invariants |
| 05 | [Security & AI governance](docs/05-SECURITY-AND-AI-GOVERNANCE.md) | 18 threats, async `safeStorage`, OWASP ASI01–10, tool tiers |
| 06 | [Engineering process](docs/06-ENGINEERING-PROCESS-POLICY.md) | M0–M7 with MCP/Skills before Hub, TDD seams, PR gates |
| 07 | [Privacy policy](docs/07-PRIVACY-POLICY.md) | Local-only data map, BYOK processors, GDPR + DPDP |
| 08 | [Open-source policy](docs/08-OPENSOURCE-POLICY.md) | Apache-2.0 / MIT / `FSL-1.1-ALv2`, DCO, SBOM |
| — | [Agent skills](skills/purlin/SKILL.md) · [board skill](skills/purlin-board/SKILL.md) | Cross-client `agentskills.io` bundles |

Canonical status: [slice ledger](docs/PRODUCT-STATUS.md).

AI setup: [custom providers](docs/CUSTOM-PROVIDERS.md).

Design & first run: [design system](docs/DESIGN-SYSTEM.md) ·
[onboarding](docs/ONBOARDING.md) · [persona set](docs/personas/PERSONAS.md) ·
[persona gap review](docs/research/2026-11-28-PERSONA-GAPS.md).

Supporting: [ADRs](docs/ADRS.md) · [open questions](docs/OPEN-QUESTIONS.md) ·
[feature backlog](docs/FEATURE-BACKLOG.md) ·
[research plan](docs/RESEARCH-PLAN.md) ·
[2026 verification](docs/research/2026-11-VERIFICATION.md) ·
[brand assets](assets/brand/) · [feature icons](docs/FEATURE-ICONS.md) ·
[agent-native feature plan](docs/FEATURE-PLAN-AGENTS.md) ·
[TDD evidence](docs/TDD-EVIDENCE.md) · [growth log](docs/LEARNINGS.md) ·
[competitive gap analysis](docs/research/2026-11-COMPETITIVE-TEAM-GAP.md) ·
[Loops-lite design](docs/LOOPS-LITE-DESIGN.md).

---

## Research corrections applied

Primary-source pass on 2026-11-26
([findings](docs/research/2026-11-VERIFICATION.md)):

- **Excalidraw:** `exportScene` is unreleased; pin **`0.18.1` exactly** and use
  `exportToCanvas`/`exportToBlob`/`exportToSvg`. Presentation remains a custom
  overlay (no presentation module in the OSS package).
- **MCP:** target `2026-07-28` with **SDK v2** (`@modelcontextprotocol/server`
  + `/client`); stateless core, `server/discover`, MRTR; no Sampling.
- **Electron:** stable is **45.5.0**; sync `safeStorage` removal in 46 is
  scheduled, not released → use async API now.
- **Pairing:** `@cipherman/pake-js` rejected (unaudited 0.1.x) → ADR-019.
- **Licensing:** SPDX for the fair-source apps is **`FSL-1.1-ALv2`**.
- **Stack:** React 19.3.1, TypeScript 7.0.2 (Go-native), Ollama 0.40.18;
  `node:sqlite` vs `better-sqlite3` recorded as ADR-015.
- **CVE-2025-54881:** Mermaid XSS; declared range already patched, CI gate
  `mermaid >= 11.10.0`.

---

## Stack at a glance

| Layer | Choice | Why |
|---|---|---|
| Shell | Electron 45.x + `electron-vite` | One Chromium for Excalidraw, Node in main for MCP/SQLite |
| UI | React 19 + TypeScript 7 + Vite | TS 7 build gated by M0 spike S7 |
| Style | Tailwind v4 + CSS custom properties (OKLCH) | Token discipline |
| Storage | SQLite WAL (`better-sqlite3@13.2.0`, `asarUnpack`) | One file, FTS5, portable |
| Sync | LWW op-log + HLC for issues; Yjs from P3 for docs/boards | Correct merges where it matters |
| Whiteboard | `@excalidraw/excalidraw@0.18.1` **exact** | Latest stable; MIT; React 17/18/19 peer |
| Presentation | Own frame overlay | Upstream does not export presentation |
| AI | `AIProvider`: Ollama / LM Studio / BYOK | Local default, cloud by consent |
| Secrets | async `safeStorage` (prod), `.env` (dev) | Keys never reach the renderer |
| Agents | `@purlin/mcp` (stdio + stateless HTTP) + two skills | MCP `2026-07-28`, scoped tokens |

---

## v1 implementation — running slice

Scaffolded M1 + part of M2. Commands (pnpm is available through `corepack` on
this machine):

```
corepack pnpm install
corepack pnpm --filter @purlin/core build
corepack pnpm --filter @purlin/db build
corepack pnpm test          # 503 tests green
corepack pnpm typecheck
corepack pnpm build
corepack pnpm dev           # Electron dev window
```

To run the built app with a throwaway workspace:

```
$env:PURLIN_WORKSPACE = "$env:TEMP\purlin-dev"
& apps\desktop\node_modules\electron\dist\electron.exe apps\desktop\out\main\index.js
```

**Implemented:** `@purlin/core` (types, ULID, HLC, Zod-free command reducer),
`@purlin/db` (migration 0001, WAL pragmas, decisions, split blobs, aliases
schema, FTS5, op-log/outbox, backup), Electron main with synchronous bootstrap
snapshot via `additionalArguments` + frozen preload bridge, renderer with real
data on frame 1, virtualized issue list, inline edit, quick create, decision
records, command palette (FTS), theme toggle, feature icons from the candidate
library. Zero spinner/skeleton selectors.

**M3 added:** boards list, lazy-loaded unmodified Excalidraw `0.18.1`, 400ms
debounced `scene_json` persistence, frame detection/slide order, presenter
overlay (index/title/timer/notes/prev/next/Esc) and audience window via Main.

**M4 added:** `@purlin/ai` with local/BYOK providers, deterministic policy gate
(local-only, host allowlist, sensitivity), 40-secret redaction corpus, fenced
`<untrusted-context>` prompts, proposal-only diff cards, egress badge, async
`safeStorage` keychain with Linux `basic_text` refusal and re-encrypt handling,
and an in-app Settings panel.

**M5 added:** `@purlin/mcp` on MCP `2026-07-28` with SDK v2 — 48 tools, stdio
and stateless HTTP (`/mcp`, `/mcp/readonly`), scoped bearer tokens, `server/discover`-era
`_meta` envelope (`resultType`, `ttlMs`, `cacheScope`, `serverInfo`), proposal-only
writes, attributed comments/decisions, and an optional Cairn bridge. Both
`agentskills.io` skills are in `skills/` and validate with `skills-ref`.

**M6 added:** `apps/hub` (headless relay with one-time pairing codes, scoped
device tokens, monotonic `hub_seq`, op push/pull/snapshot, presence, audit,
optional TLS cert/key) and `@purlin/sync` (push outbox → hub → pull/apply
remote ops, deterministic offline identifier renumbering with `issue_aliases`,
conflict rows). Two replicas converge through a real HTTP hub in tests. Desktop
has hub settings, status, and a manual "Sync now" action.

**M7 added:** focus-visible/skip-link/live-region accessibility, reduced-motion
collapse, `perf.test.ts` (boot/query/search budgets on 300 issues), a static
zero-loading-screen test, `scripts/check-release.mjs` (`pnpm check:release`),
and `electron-builder` packaging config.

**ADR-015 resolved:** the desktop DB now uses built-in `node:sqlite` through a
small better-sqlite3-shaped adapter - no native module, no `electron-rebuild`,
no Visual Studio requirement. `apps/hub` still uses `better-sqlite3` (plain Node).

**Accounts + views:** optional local account (scrypt-hashed password in the local
SQLite file; no server, no email verification; "Use Purlin without an account"
keeps zero-setup solo mode) gates workspace data behind an unlock screen. Issues
carry `startAt`/`dueAt`, `labels`, `estimate`, assignee, sub-issues and typed
relations. Views: issue list, **Kanban** board (drag between states), **Timeline**
(calendar-safe start→due bars, today line, snap-drag and keyboard reschedule,
week/weekend grid, overdue and partial-date markers, zoom, collapsible state
groups with totals, create-and-schedule, and “needs dates” bulk scheduling),
filters (state/priority/label).
MCP `create_issue`/`update_issue` accept the same fields.
Feature research on Linear/Miro/Jira lives in `docs/FEATURE-PLAN-AGENTS.md`.

**v1 completion pass:** human comments and attachments are now in the issue
detail. Comments carry attribution and session ids; `comment.add` is a
first-class command. Attachments are content-addressed (SHA-256, stored once in
`blobs/`), capped at 25 MB, attached to issues/docs/boards/comments/decisions,
and opened through the OS with a safe file picker — user filenames are display
only, never filesystem paths.

**Agent-native slices (plan: [FEATURE-PLAN-AGENTS](docs/FEATURE-PLAN-AGENTS.md)):**
atomic claims + heartbeat + release with a `ready` filter; handoff packets with
`get_work_context`; decision queue with approvals and conflicts; agent roster;
frame comments; actor-filtered activity; `data-purlin-id` on actionable elements;
`purlin mcp permissions` listing. MCP now exposes 48 tools.

**Agent reliability pass:** `agent_status` publishes working/blocked/done/idle to
the roster; heartbeats refresh presence and 90-second-old activity is marked
stale; the renderer polls the roster, claims, approvals and conflicts, refreshes
the queue as soon as you open it, and offers a one-click claim release. Approving
an item reloads the workspace so the issue view matches SQLite; logged decisions
are merged back from the authoritative response so ids stay aligned. Agent status changes go through a real approval row
instead of bypassing the human gate, and agents cannot self-approve — decisions
are made in the Decision queue. Blocked agents are ranked first in the queue. `PURLIN_AGENT_ID`/`PURLIN_AGENT_SESSION` distinguish stdio agents.

**Guide assistant:** a scoped, offline-first help chat (sidebar **Guide**). Curated
answers link to the exact view and list the steps; an optional local-model toggle
only rephrases the curated excerpt through a configured local provider — no cloud,
no autonomous writes. Feature icon `#9` marks the entry point.

**A2UI + collaboration:** the Guide renders official A2UI v1.0 surfaces
(`@a2ui/web_core` + `@a2ui/react`, basic catalog) from locally curated message
definitions — never from model-generated UI. Polls (one vote per actor, up to
eight options), review requests with human-only approve/changes, and local
meetings with notes are first-class commands, stored in SQLite, exposed over
MCP, and visible in issue detail, the Decision queue and the new Meetings view.
Meeting notes never touch an external calendar.

**Integrity pass:** bootstrap now loads the whole workspace through a synchronous
IPC seam instead of a command-line payload; conflicts use HLC comparison, show
local/remote values, and actually apply the chosen resolution without cascade-
deleting issue children; every mutating command (polls, reviews, meetings,
approvals, claims, frame comments, MCP comments) now records an outbox op and
has a remote applier.

**Timeline labels & presentations:** Timeline now shows numbered days, weekend
shading, week ticks, exact due dates on bars and overdue markers. Whiteboards
have **Create presentation**: it opens a dedicated window with a manual slide
builder and an AI draft action grounded in board frames, issues and decisions.
Drafts are review-before-save; **Present** opens the audience window with one
generated slide at a time (frame-based decks still work). Board saves flush on
navigation. Frame-based presenting follows the Excalidraw+ pattern in miniature:
frames are slides ordered by `customData.slidesOrder`, with a bottom presenter
bar showing current/next slide, start/pause/reset timer, arrow-key navigation,
and speaker notes stored in `customData.presenterNotes`. Step reveals are stored on elements as `customData.presentationAnimation`
(fade/fly + step), created with **Animate selection** from the presenter bar;
arrow keys advance steps before slides and the audience window reveals only
elements up to the current step. **Export PPTX** works for both board frames and
AI/manual text decks via lazily loaded PptxGenJS. QR phone control, voice
hangouts and laser pointer remain out of scope.

**Create presentation** now creates slides on Excalidraw itself: it adds three
ordered starter frames to the open board and activates the frame tool. **New deck
board** opens a fresh Excalidraw board with starter frames; **Text / AI deck**
keeps the separate text-slide builder as a secondary option.

The whiteboard has a visible left **tool palette** (select, draw, shapes, arrow,
text, frame, eraser) plus a **＋ Frame** button in the board bar; presentation
view flags are stripped from saved scenes so the toolbox never disappears after
presenting.

Hot-path perf: Timeline drag now writes the transform directly to the DOM
(no React render per pointer move), metadata polling is visibility-gated at 8s,
and Excalidraw/PPTX code loads only when used.

**Sync follow-through:** conflict resolutions now carry a fresh HLC so peer
replicas converge; comments, claims, handoffs and frame comments have remote
appliers and a two-replica test; MCP adds `resolve_conflict`; HTTP agents keep a
stable per-token session so heartbeat works after claim; FTS queries are escaped;
poll votes keep distinct agent identities; toast timers are cleaned up.

**Agent registration + chat state:** agents can be registered from the Agents
view (name, icon, state, issue, message) through local IPC, so the roster works
without an external MCP client. The chat shows the active provider and keeps its
conversation in local storage across reloads, with a Clear chat action.

**Profile + scoped LLM control:** the Profile view stores display name, role,
timezone, avatar icon and preferred LLM provider locally. Icons from the
existing A–H / 1–12 library now mark profile, agents and sidebar quick actions.
The Guide has a **Manage with LLM** mode: the configured provider picks one tool
from a bounded 20-tool catalog (issues, decisions, comments, polls, reviews,
meetings, handoffs, claims, approvals, relations, frame comments, profile,
sync, lock and navigation), and every write is a proposal card that a human must
approve. Unknown tools and invalid arguments are rejected in the renderer; if no local
model is running, a deterministic offline intent matcher proposes the same
actions. Cloud use still requires explicit Settings opt-in and shows the egress badge.

**Reversible approvals (team/agentic gap slice R):** approving an agent patch now
captures a full before-image plus the human approver id. The Decision queue keeps a
"Recent approvals" list where any approved write can be **Reverted**; revert restores
the exact fields, bumps the issue version and emits a compensating `approval.revert`
op so every replica converges (including resolving state ids per replica). Agents
cannot revert — `revert_approval` is a human-only MCP tool and pending/rejected/
already-reverted approvals are refused by the pure reducer.

**Actionable Inbox (gap slice I):** the sidebar has a ranked **Inbox** that shows
only what needs a human — approvals, blocked agents, requested reviews, sync
conflicts and claims whose heartbeat is older than 90 seconds — in that order.
Routine activity, votes, presence refreshes and meeting notes are deliberately
excluded. It is a pure `buildInbox` selector over data already fetched by the
shell, with stable `data-purlin-id` hooks and deep links into the queue or issue.

**Cycles (gap slice C):** a timeboxed planning loop — create named cycles with a
start/end, activate one at a time (activation closes the previous active cycle),
see done/total and estimate progress per cycle, and commit open unplanned issues
into the active cycle. `cycle.create`/`cycle.update` persist through the same
command path with outbox ops and a remote applier; MCP adds `list_cycles`,
`create_cycle` (proposal-only) and human-only `activate_cycle`.

**Schema migration ledger (gap slice S):** the constructor's ad-hoc DDL is now
six ordered, idempotent, checksummed steps recorded in `schema_migrations`, with
`user_version` tracking the last applied step. Any older database heals in place
without rewriting data; a replica whose recorded checksum differs from this
build is reported in Settings → Workspace schema instead of silently drifting.
`schemaHealth()` is exposed over IPC for diagnostics.

**My work + command launcher (PM slice):** a pinned **My work** view (open issues
assigned to you) sits at the top of the sidebar. The filter triple now persists
across reloads, the Issues header shows the `c` capture shortcut, and Ctrl/⌘-K is
a real launcher: `>` switches to a bounded action list (view jumps, quick create,
approve-next) with arrow/Enter selection; plain text keeps FTS and decision hits
now navigate to Decisions instead of dead-ending.

**Hot-path indexes:** migration step 7 adds covering indexes for state/priority
filters, assignee+state, cycle, project, approvals, actor activity and frame
comments. `perf.test.ts` asserts the query planner actually uses them, alongside
the existing 300-issue boot/query/search budgets.

**Board attribution:** starter frames carry `customData.purlinAttribution`
(actor type/id/session/createdAt), and the board shows a compact deduplicated
"who created these objects" line. Malformed customData is tolerated and scene
text is never copied into the attribution record.

**Approval-loop metric:** the Decision queue shows p50/p95 decision latency
(proposal created → human decision) over the approval ledger, exposed as
`approvalLatency()` over IPC. It is a local proxy for the loop, not a measurement
of propagation time to peers.

**Triage intake + board attribution (agent slices):** incoming work can be sent
to triage from quick-create and reviewed in a Triage view with Accept / Decline /
Snooze / Duplicate; triage state is a checksummed schema step, flows through the
command path and outbox, and converges on replicas. Starter board frames carry
`customData.purlinAttribution` with a compact visible summary.

**Loops-lite (scheduled proposal digests):** a main-process scheduler generates
one digest per UTC window for a weekly cycle summary, a daily stale-claim sweep
and a daily triage reminder. Digests are deduplicated by `(scheduleKey, window)`
and stored as checksummed schema step 9 with outbox ops; they appear in the
Inbox and Decision queue as proposals with human Approve/Dismiss actions. The
scheduler has **no issue-write authority** — nothing is applied without a human.
Renderer timers are not used; replicas derive identical windows and ordering.

**Typed agent activity:** claims now carry an append-only, claim-bound feed
(`thought` / `elicitation` / `action` / `result` / `error` / `response`) and a
bounded plan checklist (12 steps). Elicitations route to the human decision
queue, never a generic chat; feed and plan persist through schema step 10,
outbox ops and replica appliers. MCP adds `log_agent_activity`,
`set_agent_plan` and `list_agent_activity`.

**Agent memory + guidance:** a local, attributed memory ledger stores proposed
facts with a source reference, expiry and human-only accept/reject/forget; a
versioned guidance document can be saved by a human only. Active memories and
guidance are injected into the bounded manage-mode context, never promoted into
authoritative decisions automatically.

**Versioned loop recipes:** digest schedules are now stored as human-saved,
versioned recipes (schema step 12) with an active version and run history in the
`digests` table. The main scheduler uses the active recipe's rules and falls
back to the three defaults; saving/activating is human-only over MCP and in
Settings, and digests stay proposal-only.

**Verified at scale:** a 2000-issue workspace boots in ~12ms, filtered queries
in ~8ms and FTS search in ~2ms (asserted budgets: 150/100/100ms).

**Structure pass (brownfield retros):** `workspaceMeta`, `navigationReducer`
and `issueFilter` deep modules replace the renderer's positional fetch fan-out,
union-string navigation and four-hook filter state. `WorkspaceRpc` and
`createBridge` put one error/logging boundary behind the 70 IPC channels.
Indexed point lookups replace whole-table scans; dead code and duplicated
validation were removed. Registers live in `docs/retro/`.

**Team support:** a PM profile (`docs/team/PM-PROFILE.md`) and product brief
drive four shipped slices: a read-only **Changes** panel (human-readable
activity), a **Team** roster (humans + agent presence), **@mention** in a comment
routing a review request to that member's Inbox, and the trust foundation
(validated actors at the IPC seam, workspace-scoped attribution, remote-applier
completeness). No chat surface, no new authority model.

**AI trust + vitality pass:** A2UI cards now require an explicit confirmation and
route through the same proposal gate; proposal cards show field-level before/after
diffs and a risk label; chat ids no longer collide after reload and Clear chat
tears down surfaces; bounded trust tiers and argument limits; AI failures surface
as alerts instead of unhandled rejections; MCP `release_issue` reports real errors.
The UI gained restrained, reduced-motion-safe life: toast enter/exit, newest-chat
bubble entrance, Applied pill, a GPU-friendly cycle-progress fill, and useful
empty states / readable status language — no command-palette or route motion.

**Dead-code sweep:** removed the unused `saveGuidance` IPC surface, saved-view
CRUD that had no production caller, duplicated `isRecord` helpers, dead CSS
rules, a dead default export, unused `apiKeyEnv`/`onCode` config fields, and
barrel-only exports. `@purlin/core` was dropped from `@purlin/ai` and
`@modelcontextprotocol/client` moved to devDependencies; the lockfile was
regenerated offline. Shared activity/schedule/digest kind lists now have one
source each. Product-promised `backup` and migration test seams were kept.

**Design + onboarding:** a locked design-system direction
([docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md)) gives the app shell one accent,
AA-safe button contrast, visible control borders, grouped navigation, a designed
Issues header/empty stage, and type tokens synced with the brand source. First
run now has a skippable checklist that derives from real records and shows the
approval boundary, local folder and scoped-token trust signals
([docs/ONBOARDING.md](docs/ONBOARDING.md)).

**Persona review:** four repo-grounded personas (solo builder, team lead, agent
operator, first-week teammate) audited the product. Fixed: inverted onboarding
flag, LLM self-approval tool, duplicate issue claims, raw ids in Changes, Inbox
deep-link dead-ends, missing capture confirmation, jargon mention copy and
roster ownership counts. See `docs/research/2026-11-28-PERSONA-GAPS.md`.

**Agents + team integration:** one `CLAIM_LIVE_MS` clock now governs claims,
ready lists, inbox and digests; agent elicitations can be answered by a human
through a real resolve command and MCP tool. The hub's existing `/v1/pair` is
exposed in Settings (`pair()` + `syncDevices()` + `lastError`), with a CLI
revoke path. Issue detail has one-click **Copy handoff**, the sidebar has a
`More` disclosure that keeps every existing hook, and the roster shows
heartbeat age. No new authority model, SSO or discovery.

**AI agent hardening:** sensitivity is classified in Main from context-ref type
(no renderer-supplied downgrade); providers have an 8s timeout and one bounded
retry with a clear `PROVIDER_ERROR`; egress clears per call. Prompts use a
nonce-bound fence with escaped sources and bidi/zero-width stripping; redaction
covers configured BYOK literals. MCP now has one 49-tool catalog driving scopes
and CLI permissions, token-bound actor identity with override rejection,
human-only gates, and a fuller `get_work_context`. High-impact LLM tools need a
second named confirm; stalled claims are actionable in the queue.

**Native chrome & polish:** the default File/Edit/View/Window menu is removed
(`Menu.setApplicationMenu(null)`); theme switches suppress transitions for one
frame instead of smearing; primary/send buttons get `scale(0.96)` press feedback;
icon strokes match 500-weight nav text; one hairline shadow token gives card
surfaces depth; kanban columns use concentric radius.

**Custom providers:** Settings → Providers can add OpenAI-compatible endpoints
(label, kind, base URL, model), store BYOK keys through `safeStorage`, and remove
them. Main validates loopback-only local providers and explicit cloud opt-in;
custom hosts are policy-checked against the stored base URL, keys join the
redaction set, and no provider failover is silent.

**Verified:** packaged Windows build launches and creates a real WAL workspace;
503 tests pass; all release gates pass. Signing needs a real certificate (skipped
here). mDNS/UDP discovery is deliberately **out of scope** — a single user can
run client and hub on the same machine over loopback. Deck PDF export is in:
each frame renders via `exportToCanvas` and `pdf-lib` assembles one page per
frame. Only code signing remains (needs a real certificate).

---

## Non-negotiables

1. Works with the network cable pulled. Every read and write path is local.
2. Zero loading screens, zero blocking spinners, zero skeleton flashers.
3. One folder to back up: `purlin.db` + `blobs/` + `backups/`.
4. No telemetry by default. No analytics SDK in the binary.
5. Keys never reach the webview; AI is proxied through main.
6. Agents get scoped, attributed tokens — never ambient filesystem or shell.
7. AI is proposal-only in v1; a human confirms every write.
