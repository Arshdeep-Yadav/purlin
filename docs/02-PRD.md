# 02 — Product requirements document

**Version 1.1 — zero-latency + schema fixes.**
Owner: PM. Status: DECIDED for v1 scope.

Corrections applied from
[`research/2026-11-VERIFICATION.md`](research/2026-11-VERIFICATION.md): Excalidraw
exact pin, Ollama floor not patch, MCP SDK v2 / stateless core,
OSI/fair-source labeling. See also [00 Brand](00-BRAND-AND-DESIGN-LANGUAGE.md)
and [01 Zero latency](01-ZERO-LATENCY-ARCHITECTURE.md).

---

## 1. Problem and thesis

Solo builders and 3–8 person teams fragment their product brain across four
tools: an issue tracker, a docs wiki, a whiteboard/deck tool, and an AI coding
assistant. Every hop drops rationale. Purlin is a **local-first, zero-latency
product workspace** — a folder on your disk unifying issues, Markdown docs,
Excalidraw boards with frame presentations, optional LAN sync, and a first-class
MCP + Agent Skills interface.

## 2. Personas and JTBD

| Persona | Profile | JTBD | Success metric |
|---|---|---|---|
| **P1 Solo Builder (primary)** | Ships alone or with 1 partner, 30–300 issues, keyboard-heavy, local LLM or BYOK | Capture in ≤2 keystrokes; sketch and present from the same board; own data offline | Time to first issue <45s; zero offline failures |
| **P2 Small Team (secondary)** | 3–8 engineers/designers on a LAN, no IT/SSO | Promote one machine to hub via 6-digit pairing; share cycles/boards; resolve offline edits | 2–8 devices converge with <2 conflicts/1k ops |
| **P3 Coding Agent (first-class)** | Claude Code, Cursor, Codex, Zed via MCP + `SKILL.md` | Get plan, acceptance criteria, linked decisions, board frame text in 1–2 calls; log evidence | Completes implement/triage loops without inventing IDs/states |

Non-users v1: 200+ seat enterprises needing SAML/SCIM, client-billing agencies,
time-tracking/payroll, mobile-only.

### Competitive gaps exploited

Linear (cloud-only, no deck, data not yours) · Notion/AFFiNE (weak issue model,
chrome) · Beads `bd`/`br` (CLI-only, no human UX) · Vibe Kanban (PR/worktree
orchestration, not unified docs/boards) · Obsidian+Excalidraw (no issue model,
no typed MCP domain).

## 3. Requirements (MoSCoW)

### Workspace, speed, ownership
- **FR-WS-1** (M) Workspace (`purlin.db`, `blobs/`, `backups/`, `exports/`) in ≤2 clicks, no signup, zero loading screens.
- **FR-WS-2** (M) Instant switching; `.purlin` archive export/import with SHA-256 manifest.
- **FR-WS-3** (M) Daily integrity-checked backup (7 retained) + `purlin backup`.

### Issues, decisions, planning
- **FR-IS-1** (M) Title-only quick create (`C`); inline property edits; soft delete 30-day trash.
- **FR-IS-2** (M) Stable human IDs (`PUR-142`) with deterministic offline collision handling and `issue_aliases` redirects.
- **FR-IS-3** (M) First-class Decision Records (`context`, `decision`, `alternatives`, `status`, links) queryable by humans and agents.
- **FR-IS-4** (M) Relations (`blocks`, `blocked_by`, `relates_to`, `duplicates`, `implements`, `supersedes`, `discovered_from`) with cycle/self-block prevention.
- **FR-PL-1** (M) Cycles with rollover; Modules with rollup; fractional-index ordering.

### Views, search, docs
- **FR-VW-1** (M) Virtualized List/Board, filter DSL (`AND`/`OR`), grouping, sorting, saved views, `Cmd/Ctrl+K`.
- **FR-VW-2** (M) FTS5 across issues, decisions, docs, comments, extracted board text.
- **FR-DC-1** (M) Tiptap + `@tiptap/markdown`; `body_md` is sole canonical store in v1 (no `ydoc_snapshot`); `#PUR-142` backlinks, callouts, code, tables.

### Whiteboard and presentation
- **FR-WB-1** (M) Embedded **unmodified** `@excalidraw/excalidraw@**0.18.1**` (**exact pin**, not `>=`), lazy-loaded, with `@excalidraw/mermaid-to-excalidraw@2.2.2` (mermaid `^11.12.1` → patched for CVE-2025-54881); 400ms `scene_json` persistence; 320px thumbnails; PNG/SVG/`.excalidraw` export.
- **FR-PR-1** (M) Custom frame presentation (`Alt+Shift+P`): presenter (current/next/notes/timer) + clean audience window; `→/←/Space/Home/End/Esc`, `N`, `B`; PDF export (Should).
- **Note:** `exportScene` is **unreleased** on Excalidraw master; do not code against it. Use `exportToCanvas`/`exportToBlob`/`exportToSvg` in 0.18.1.

### AI, MCP, Skills
- **FR-AI-1** (M) Ollama / LM Studio / opt-in BYOK OpenAI- or Anthropic-compatible. `>=0.40.17` was the prior recommendation; **0.40.18 is current (2026-11-24)** — require `>=0.40.0` with capability detection, never a patch pin. Local-only hard-blocks all cloud egress; no silent fallback.
- **FR-AI-2** (M) In-app AI strictly proposal-only; every cloud call shows a non-dismissible egress badge.
- **FR-AG-1** (M) `@purlin/mcp` stdio (v1 P0) and stateless **MCP `2026-07-28`** Streamable HTTP (v1.1/Hub) using SDK v2 (`@modelcontextprotocol/server` + `/client`), `server/discover`, MRTR elicitation, scoped tokens, `actor + session_id` attribution. Sampling/Roots/Logging are deprecated — do not use them.
- **FR-AG-2** (M) `skills/purlin/` and `skills/purlin-board/` conforming to `agentskills.io`.

### Sync and team (P1 — after solo + MCP)
- **FR-SY-1** (M for P1) Offline op-log + HLC + durable outbox; hub toggle + headless CLI; SPAKE2+ RFC 9383 pairing (implementation gated by audit — see [05](05-SECURITY-AND-AI-GOVERNANCE.md)); field-level LWW with **Conflicts Inbox**; RBAC `owner/admin/member/viewer/agent`; audit log.

## 4. NFR and release gates

Latency budgets are in [01](01-ZERO-LATENCY-ARCHITECTURE.md) and are CI-gated.

1. **Zero loading screens:** Playwright DOM assertion + <16ms p95 frame trace.
2. **Offline:** full suite with OS network interfaces disabled.
3. **Security/red-team:** 30-payload injection = 0 unauthorized writes; 40-secret redaction = 0 leaks; Linux `safeStorage` `basic_text` refusal green.
4. **Agent E2E:** Claude Code, Cursor, Codex complete W1–W4 via MCP + skill with sentinel markers.
5. **Backup/restore:** export → wipe → import asserts byte-identical logical state across all entity tables.

## 5. Non-goals

Gantt scheduling · time tracking/invoicing · CRM/support · public roadmap voting · native mobile · plugin marketplace · SSO/SAML/SCIM · multi-tenant cloud by us · real-time co-editing of issues.

## 6. Metrics (opt-in only; local-only builds report nothing)

Time to first issue <60s · WAU/installed >40% · ≥8 issues/active week · ≥1 board/active month · ≥0.5 presentations/active month · AI acceptance >55% · crash-free >99.5% · conflicts <2/1k ops · 7-day uninstall <25%.

## 7. Release criteria v1.0

Every Must has an acceptance test · offline suite green · 500 randomized ops converge with zero loss · backup restore byte-identical · 30-payload injection suite clean · zero critical/serious axe findings on six core screens · cold start and palette budgets on 2019-class laptop · signed installers macOS arm64/x64, Windows x64, Linux AppImage/deb.

**License note:** `packages/*` and `skills/*` are OSI open source (Apache-2.0 /
MIT); `apps/desktop` and `apps/hub` are fair-source under `FSL-1.1-ALv2`. See
[08 Open Source Policy](08-OPENSOURCE-POLICY.md).
