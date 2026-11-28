# 06 — Engineering process and delivery policy

**Status: DECIDED.** Owner: Engineering Manager.
Solo + agent dogfooding first: **M5 MCP/Skills precedes M6 Hub/Sync**.

---

## 1. Roadmap M0–M7

| Milestone | Duration | Deliverables and exit gate |
|---|---|---|
| **M0 Spikes** | 1 wk | 60fps Excalidraw (1,000 elements) · custom frame overlay · `asarUnpack` · MCP stdio round-trip · **pairing spike with audit-gated primitive (no `@cipherman/pake-js`)** · export API confirmation in 0.18.1 (`exportTo*`, `appState.exportingFrame`) · `node:sqlite` vs `better-sqlite3` · `electron-vite` + TS 7. |
| **M1 Foundation** | 2 wks | Monorepo · `core` types/HLC/`op_log` · `0001_init.sql` with `decisions`, split blobs, aliases, no `ydoc_snapshot` · Electron shell + synchronous bootstrap · backup/restore. Exit: create issue via IPC, restart, see it. |
| **M2 Core PM** | 3 wks | Inline issue detail · virtualized List/Board (10k @60fps) · cycles/modules · decisions UI · Tiptap `@tiptap/markdown` docs · FTS5 · `Cmd+K`. Exit: 500-issue workspace fully usable. |
| **M3 Board & Deck** | 2 wks | Lazy pre-warmed Excalidraw **0.18.1 exact** · scene persistence · thumbnails · dual-window presenter/audience · PDF. Exit: record and present a 10-slide deck on a second display. |
| **M4 Local & BYOK AI** | 2 wks | Ollama (`>=0.40.0`, capability check via `ollama show`; current 0.40.18) · LM Studio · opt-in BYOK · async `safeStorage` + Linux guard · redactor · egress badge · 30-payload eval. |
| **M5 MCP & Agent Skills** | 2 wks | `@purlin/mcp` stdio + stateless **2026-07-28** HTTP using **SDK v2** · `server/discover` · `skills/purlin` + `skills/purlin-board` · Cairn bridge · exports · cross-client Claude/Cursor/Codex E2E with `FORMAT-2026-R1` sentinel. |
| **M6 Hub & Sync** | 3 wks | Local/embedded hub (client and server on one machine, loopback) · audited pairing primitive · LWW + Conflicts Inbox · offline ID aliases · RBAC + audit log. No mDNS/UDP discovery. |
| **M7 Hardening & GA** | 2 wks | WCAG 2.2 AA · CI latency budgets · signing/notarization · signed updates · security checklist green. |

~17 weeks solo full-time; ~10–11 with two people (M6 critical path).

### M0 spike detail

| Spike | Question | Pass |
|---|---|---|
| S1 | 1,000-element board at 60fps in packaged app (Win + macOS) | p95 <16ms panning |
| S2 | `getCommonBounds` + `scrollToContent` frame a clean 16:9 slide | 10 frames, keyboard nav, no jump |
| S3 | `better-sqlite3` loads in packaged ASAR with `asarUnpack` | CRUD + FTS5 in built artifact |
| S4 | Claude Code calls local stdio server reading the same DB | `list_issues` returns real rows |
| S5 | Pairing over 6-digit code without an unaudited dependency | two processes pair <2s with reviewed primitive |
| S6 | Export API in 0.18.1 | per-frame export works; no `exportScene` usage |
| S7 | `node:sqlite` covers our query surface / TS 7 builds under `electron-vite` | ADR-015 decision recorded |

---

## 2. TDD seams and Definition of Done

Interfaces: `IssueStore`, `DecisionStore`, `CommandBus`, `SyncEngine`,
`AIProvider`, `WhiteboardPersistence`, `Clock`, `PolicyEngine`, `McpServer`.

**PR gate:**

1. Zero new `any` or unjustified `@ts-ignore`; strict ESLint package-boundary check.
2. Offline integration tests with network disabled; Playwright zero-loading-screen
   assertion + cold-start/palette latency budgets.
3. Supply chain: `pnpm install --frozen-lockfile`, `ignore-scripts=true`,
   `pnpm audit` + `osv-scanner` clean high/critical, CycloneDX SBOM.
4. Prompt/MCP tool changes run evals (30 injections, 40 secrets, 10 citations,
   200 fuzz inputs) and commit `packages/ai/evals/report.json`.
5. Skill changes run `skills-ref validate` and `FORMAT-2026-R1` cross-client
   sentinel fixture (explicit / clean implicit / negative / update+rollback).
6. Excalidraw stays pinned 0.18.1; any bump requires a PR with export-API diff.

### Milestone DoD

Offline green · acceptance tests reference requirement IDs · no unchecked `any` ·
latency budgets green · 90-second demo recordable · docs updated in same PR ·
`ponytail:` shortcuts carry a ceiling and upgrade trigger.

---

## 3. Risk register

| Risk | L | I | Mitigation | Trigger |
|---|---|---|---|---|
| Excalidraw perf low-end | M | H | S1, cap at 5k elements | p95 >20ms |
| Overlay fights viewport | M | M | S2; fallback read-only SVG per slide | frame off-center twice |
| Sync corruption | M | H | Property simulation, snapshot==replay | any convergence failure |
| Scope creep into Notion | H | H | Cut list is contractual | backlog +20% in a milestone |
| Bundle/startup | M | M | Lazy routes, measure from M1 | cold start >2s |
| Local model quality | M | M | Assistive positioning, deterministic actions first | acceptance <40% |
| Hub security incident | L | H | Audited pairing, TLS, rate limits, audit | any auth bypass |
| Agent writes damage plan | M | M | Scopes, proposals, attribution, undo | one bad bulk write |
| Solo burnout | M | H | Demoable milestones ≤3 weeks | two slipped milestones |

---

## 4. Incident and disclosure

90-day coordinated disclosure (7-day critical grace); contain → assess → notify
within 72h → signed patch + regression payload → blameless post-mortem in
`docs/incidents/`. See [05 Security](05-SECURITY-AND-AI-GOVERNANCE.md) §10.

## 5. Post-1.0 cadence

1.1 team polish (presence, collab, audit UI, OIDC-lite) · 1.2 intelligence (RAG,
board→spec, local embeddings) · 1.3 reach (MCP HTTP, read-only web) · 2.0
platform (sandboxed plugins, custom fields, public roadmap — only on demand).

---

## 6. Open decisions

Q1–Q5 in [`OPEN-QUESTIONS.md`](OPEN-QUESTIONS.md) unblock M0; defaults are
recorded and applied unless overridden. ADRs (including research-driven
ADR-015…020) live in [`ADRS.md`](ADRS.md).
