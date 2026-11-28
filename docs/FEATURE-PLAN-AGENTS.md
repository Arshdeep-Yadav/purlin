# Feature plan — agent-native workspace, solo and team modes

**Status: SHIPPED in slices A1–A11; reliability pass + Guide assistant added.**
(Original research and the proposed feature matrix are kept below as the source of truth.)
Purpose: decide which Linear/Jira/Miro features to borrow, and how to reshape
them for agents using **MCP** or **direct computer use**, plus what "team mode"
actually needs. Two modes only: **Solo** (one user is both client and hub on the
same machine, loopback) and **Team** (optional shared hub, explicit URL, no
discovery).

Research pass: 2026-11-27, via agent-reach / Exa web search. Sources below.

---

## 1. Pain points found (and the shape of the fix)

| Pain point (source) | Why it hurts | Shape of the Purlin fix |
|---|---|---|
| Every agent session starts from nothing; `TODO.md` drifts; handoffs are fragile ([swarmvia](https://swarmvia.com/solutions/issue-tracking-for-ai-agents), [#29930](https://github.com/anthropics/claude-code/issues/29930)) | Rebuilt context, wrong work, lost rationale | A **handoff packet** stored on the issue: tried / failed / next / open questions, read by `workspace_brief` at session start |
| Two agents pick the same task; `blocks`/`blockedBy` exist but no visibility or dispatch ([swarmvia](https://swarmvia.com/solutions/issue-tracking-for-ai-agents), [#29930](https://github.com/anthropics/claude-code/issues/29930)) | Duplicate work, silent conflicts | **Atomic claim + heartbeat + release**, and a **ready** filter derived from dependency graph |
| "Running 4–6 agents blind is the #1 friction" — no alive/idle/crashed view ([#29930](https://github.com/anthropics/claude-code/issues/29930)) | Humans cannot supervise | **Agent roster** in both UI and MCP: identity, state, current issue, last message |
| Everything waits on a human decision, scattered across PRs, comments, blocked tasks ([Effigate](https://effigate.com/features)) | Bottleneck invisible | One **decision queue**: ranked list of "waiting on you" across agent questions, approvals, conflicts, stalled reviews |
| Team knowledge lives in individual agent memory; handoffs lose it ([#38536](https://github.com/anthropics/claude-code/issues/38536)) | New engineer/agent starts blank | **Shared decisions** (already first-class) + handoff packets in team sync, not private memory files |
| Memory goes stale or gets poisoned by MCP/web output ([llm-tools research](https://llm-tools.chenrui.dev/agents/mcp-skills-memory/)) | Wrong facts replayed every session | Keep durable facts as **versioned, attributed decision records** with `updated_at`, never auto-promoted from tool output |
| MCP permission lists explode; wildcards don't work ([#29930](https://github.com/anthropics/claude-code/issues/29930)) | Setup pain, over-broad grants | Our scopes are already small (`read`, `write:issues`, `write:docs`, `write:boards`); add a human-readable `purlin mcp permissions` listing |
| Agents need identity, presence, scoped permissions, audit — "AMP" ([Atlassian](https://www.atlassian.com/platform/agentic-multiplayer-protocol), [Jira Autumn 2026](https://www.atlassian.com/blog/development/jira-autumn-release)) | Trust and governance | Already have `actor_type/session_id` on writes; extend with **agent presence** and **approval transitions** |
| Whiteboards "rot" without durable, versioned, human-diffable artifacts ([Miro study](https://app.askditto.io/organization/studies/shared/xNKaA56shgzcAEJduoYXwd7lkEqeoJbsezl9psCSw8c)) | Work doesn't count outside the canvas | **Board → Markdown/Mermaid/frame spec export**, linked to an issue, stored in git-friendly files |
| Even 1–3s cursor lag collapses collaboration; multi-user cursor chaos forces single-facilitator mode ([Miro study](https://app.askditto.io/organization/studies/shared/xNKaA56shgzcAEJduoYXwd7lkEqeoJbsezl9psCSw8c)) | Real-time co-editing is a trap | **Async spatial comments on frames** + presenter-follow in presentation mode; no live multi-cursor in v1 |
| Permission/SSO friction kills sessions; admin models confusing ([Miro study](https://app.askditto.io/organization/studies/shared/xNKaA56shgzcAEJduoYXwd7lkEqeoJbsezl9psCSw8c), [TrustRadius](https://www.trustradius.com/products/miro/reviews/department/product-management)) | Adoption drop | Small roles (`owner/admin/member/viewer/agent`), local pairing code, no accounts in Solo |
| AI output often needs refinement; willingness to pay is conditional on ROI and governance ([TrustRadius](https://www.trustradius.com/products/miro/reviews/department/product-management), [Miro study](https://app.askditto.io/organization/studies/shared/xNKaA56shgzcAEJduoYXwd7lkEqeoJbsezl9psCSw8c)) | Trust gap | In-app AI stays **proposal-only**; human confirms every write (already true) |

---

## 2. The two modes

| | **Solo** (default) | **Team** (opt-in) |
|---|---|---|
| Topology | One process pair: desktop client + local hub on `127.0.0.1` | Same app + a shared hub at an explicit URL |
| Setup | None. No account, no server, no discovery | One pairing code; hub runs on someone's machine (desktop toggle or headless) |
| Data | `purlin.db` in one folder | Each device is a full replica; hub relays ops, never owns issues |
| Agents | Local MCP stdio + direct computer use | Same, plus scoped HTTP tokens and shared decisions/handoffs |
| Permissions | OS user is the principal | Roles + per-device tokens + audit log |

Out of scope on purpose: mDNS/UDP discovery, SSO, multi-tenant cloud, live
multi-cursor canvas editing, plugin marketplace.

---

## 3. Candidate features (borrowed, reshaped for agents)

Already built (not re-planning): MCP 33 tools with proposals, decisions,
comments, attachments, FTS, boards + presentation, local/BYOK AI with redaction,
offline sync with aliases/conflicts, packaging, zero-loading contract.

| # | Feature | From / new | Pain solved | MCP surface | Computer-use surface | Mode |
|---|---|---|---|---|---|---|
| **A1** | **Atomic claim / heartbeat / release** with `ready` filter | Jira claim idea + swarmvia | Two agents on one task; blocked work looks ready | `claim_issue`, `heartbeat`, `release_issue`, `list_ready` | Card badge "claimed by <agent> · 2m", "Release claim" action | Both |
| **A2** | **Handoff packet** on issue (tried / failed / next / open) + `get_work_context` | swarmvia, #38536 | Session amnesia | `get_work_context`, `write_handoff` | "Copy handoff" button on issue; prompt preselected in palette | Both |
| **A3** | **Decision queue** — one ranked "waiting on you" list | Effigate | Bottleneck invisible | `list_decisions_pending` | Sidebar item with count; each row jumps to issue/approval | Both |
| **A4** | **Agent roster + presence** (identity, state, current issue, last message) | AMP, #29930 | 4–6 agents blind | `list_agents`, `agent_status` | Agent panel; attributed activity already stored | Team |
| **A5** | **Approval gate on status transitions** (field snapshots, visible decision) | ONES, AMP | Agents move work without human check | MRTR elicitation on `update_issue` | Diff card + "Approve / Reject" in decision queue | Team |
| **A6** | **Board → durable artifact** (Markdown + Mermaid + frame list) | Miro study | Boards rot, not diffable | `read_board` already; add `export_board_spec` | "Export spec" writes a linked doc + copies to clipboard | Both |
| **A7** | **Async spatial comments on frames** | Miro wireframe guide | Cursor chaos; feedback loses context | `comment_on_frame(frameId, text)` | Click frame → comment; resolve; no live cursors | Team |
| **A8** | **Computer-use affordances** — stable `data-purlin-id` on every actionable element, accessible names, copy-as-MCP-command, deterministic keyboard order | #29930 + our own a11y work | Agents clicking the app break on re-render | N/A (this *is* the GUI contract) | `<button>`/role attributes, focus ring, palette command for every action | Both |
| **A9** | **MCP permissions listing + scoped token UI** | #29930 | Setup pain / over-broad grants | `purlin mcp permissions` CLI | Settings → "Agent access" shows scopes, expiry, revoke | Team |
| **A10** | **Conflicts inbox UI** | our DB already has `conflicts` | Silent divergence | `sync_status` already reports | Sidebar count + resolve row (local/remote/merge) | Team |
| **A11** | **Activity feed filtered by actor** (human vs each agent) | AgentTask/AMP | Attribution hard to audit | `list_activity(actor?)` | Detail view toggle "All / Agent" | Team |

**Lazy shortlist (highest value per line of code): A1 + A2 + A3 + A8.**
They reuse existing `issues`, `decisions`, `activities`, `commands`, and the
renderer store — no new process, no new protocol, no real-time engine.

---

## 4. Build order (one slice per round)

1. **Slice 1 — Claims + handoff (A1, A2, A8-min)**: `issue_claims` table,
   `claim/heartbeat/release` commands, `ready` filter in `list_issues`, handoff
   fields on issues, `get_work_context` tool, `data-purlin-id` on list/detail.
   Exit: two agents claim the same issue and exactly one wins; a fresh session
   recovers the handoff in one tool call.
2. **Slice 2 — Decision queue + approvals (A3, A5, A9)**: ranked sidebar view,
   approval on `update_issue` via MRTR, permissions listing.
3. **Slice 3 — Team collaboration (A4, A7, A10, A11)**: agent roster, frame
   comments, conflicts inbox, actor-filtered activity. All through the existing
   hub; no discovery.
4. **Slice 4 — Durability & computer-use polish (A6, A8)**: board spec export,
   full `data-purlin-id` coverage, copy-as-MCP-command.

Each slice keeps the zero-loading contract and proposal-only writes.

---

## 5. Non-goals (say no)

- Real-time multi-cursor editing (latency + chaos per Miro study).
- mDNS/UDP discovery, SSO, public cloud hosting (user's clarification).
- Autonomous agent writes without human confirm in v1.
- A generic, unconstrained "AI chat" surface. The Guide is a scoped assistant: curated help answers with deep links, optional local-model phrasing, and a bounded tool-calling mode where every write is a human-approved proposal. AI remains named actions only.
- Plugin marketplace, custom fields, Gantt.

---

## 6. Sources

- https://swarmvia.com/solutions/issue-tracking-for-ai-agents
- https://github.com/anthropics/claude-code/issues/38536
- https://github.com/anthropics/claude-code/issues/29930
- https://llm-tools.chenrui.dev/agents/mcp-skills-memory/
- https://www.atlassian.com/platform/agentic-multiplayer-protocol
- https://www.atlassian.com/blog/development/jira-autumn-release
- https://effigate.com/features
- https://www.agent-task.com/product
- https://miro.com/wireframe/collaborative-wireframing/
- https://app.askditto.io/organization/studies/shared/xNKaA56shgzcAEJduoYXwd7lkEqeoJbsezl9psCSw8c
- https://www.trustradius.com/products/miro/reviews/department/product-management

Note: Exa free-tier rate limit blocked two of four queries; the above is enough
to rank the slices but is not an exhaustive Linear/Jira feature survey.
