# Competitive team & agentic gap analysis (2026-11-28)

**Status:** research + multi-persona synthesis. Drives the next implementation slices.

Method: primary-source web pass on 2026-11-28 (official docs/blogs only), followed by
six independent persona reviews (CEO, CTO, CPO, COO, senior PM, new intern) of the
existing Purlin docs and code. Every claim below is either sourced or labelled as a
review judgement.

---

## 1. What the four products actually do now

### Linear — planning rhythm and agent loops

- **Cycles** are repeating 1–8 week timeboxes with auto-created upcoming cycles, a
  start day, optional cooldown, automatic rollover of unfinished issues, and
  auto-add of active issues ([Linear: Cycles](https://linear.app/docs/use-cycles)).
  A cycle is a planning contract, not just a label.
- **Triage** is a dedicated inbox for unreviewed incoming work with four fast
  actions — accept (1), decline (2), duplicate (3), snooze (H) — and rotating
  *triage responsibility* ([Linear: Triage](https://linear.app/docs/triage),
  [unplanned work guide](https://linear.app/docs/triage-manage-unplanned-work)).
- **Triage Intelligence** is agentic but *suggestion-only*: it proposes assignee,
  labels, team, related issues and duplicates; a human accepts or declines each
  suggestion ([Linear: Triage Intelligence](https://linear.app/docs/triage-intelligence)).
  This is the same shape as Purlin's proposal-only rule.
- **Loops** run the native agent on a schedule or on issue/project/cycle/PR/Slack
  events, with up to eight conditions; the docs warn that deleting a loop is
  permanent and recommend disabling instead ([Linear: Loops](https://linear.app/docs/loops)).
- **Linear Agent** operates inside the caller's existing permissions and supports
  team-shared skills ([Linear Agent](https://linear.app/docs/linear-agent)).

### Jira — agent visibility and governed loops

- **AMP (Agentic Multiplayer Protocol)** gives every agent its own identity and
  places it on the board, list and work item; humans see what agents are doing and
  review it ([Jira Autumn 2026](https://www.atlassian.com/blog/development/jira-autumn-release)).
- **Agent sessions** are grouped by what needs attention first — stuck, waiting for
  review, complete ([Jira AI-native SDLC](https://www.atlassian.com/blog/company-news/ai-sdlc)).
- **Governed agent loops** continuously scan unassigned, well-defined work and open
  ready-to-review PRs — *"you stay in control of the merge button but stop being the
  bottleneck"* ([governed loops](https://www.atlassian.com/blog/jira/governed-agent-loops)).
- **Agent usage dashboard** ties agent activity to cycle time, throughput and
  shipped work; **standards** map quality guardrails to repositories for every
  agent and developer ([Jira Autumn 2026](https://www.atlassian.com/blog/development/jira-autumn-release)).
- **Jira Planner** turns intent into one spec that is readable by a human and useful
  to an agent ([AI-native SDLC](https://www.atlassian.com/blog/company-news/ai-sdlc)).

### Miro — agents on the canvas, with attribution

- **Intelligent Canvas 2.0** makes the board readable and writable by third-party
  agents over MCP (boards, frames, comments, shapes, code widgets, diagrams, docs,
  tables) and emits agent-native formats — Mermaid, Markdown, HTML
  ([Miro Canvas 26](https://miro.com/canvas), [MCP server](https://miro.com/ai/mcp),
  [Intelligent Canvas 2.0](https://help.miro.com/hc/en-us/articles/39972686949266-Intelligent-Canvas-2-0-overview)).
- **AI attribution** in the info panel shows who created an object, who last edited
  it, when Miro AI last edited it, and *who requested that edit*
  ([What's New, Aug 20 2026](https://miro.com/whats-new/)).
- **Flows** can update only what changed instead of regenerating, and can act in
  other tools (Slack message, Jira ticket) via Connectors. Presentation/prototype
  links open one deck without the rest of the board ([What's New](https://miro.com/whats-new/)).

### Slack — approval design rules, not a chat feature to copy

- Official agent-design guidance: show tool calls inline; **require explicit
  confirmation for outbound/irreversible actions** but *not* for cheap reversible
  ones; batch updates and offer an *approval set* for multiple proposals; close the
  loop with a task recap; agents must be visibly agents
  ([Slack agent design](https://docs.slack.dev/concepts/agent-design),
  [human-in-the-loop](https://docs.slack.dev/.well-known/skills/block-kit/references/human-in-the-loop.md)).
- Bounded autonomy: give an agent a goal with boundaries, restrict defaults, and
  earn more autonomy over time ([Slack: building agents](https://docs.slack.dev/ai/agents)).
- Workflow Builder automatically inserts a **review step after an AI step** before
  content reaches another app ([Slack blog, Nov 18 2026](https://slack.com/blog/news/agents-in-workflow-builder)).

---

## 2. Convergent persona judgements

Six independent reviews produced the following overlap (count = personas that
raised it):

| Theme | Raised by | Judgement |
|---|---|---|
| **Reversible, auditable agent writes** | CTO, COO, intern, CEO (4) | The wedge is the human approval key. Today `approval.decide` patches an issue with no stored before-image, no approver binding to the emitted op, and no undo. A wrong *approved* change is permanent across replicas. Undo must be a compensating op, not a local delete. |
| **Actionable Inbox** | CPO, COO, PM, intern, CEO (5) | One ranked "needs me" list: approvals, blocked/crashed agents, stalled claims, conflicts, direct review requests. Explicitly *not* a message stream: no routine activity, votes, presence or informational notes. The PM adds that awareness is currently scattered across Queue, Agents, Meetings and header pills. |
| **"My work" landing view + real command palette** | PM (1) | Persist the filter triple and pin one default "My work" view (assignee = me, open states, priority sort). Make Ctrl-K a launcher with arrow/Enter selection and a `>` action mode; surface the `c` capture shortcut in-app. Small effort, large perceived-speed win. |
| **Cycle + triage loop** | COO, CPO, CEO (3) | Issues have `cycle_id`/`module_id` columns but no `cycles` table, no commands, no UI. There is no intake state or weekly commitment step. This is the largest structural team gap. |
| **Approval-loop latency as the metric** | CEO, CTO (2) | p50/p95 from proposal to approved change visible on every replica. It is the one number that proves the wedge and justifies perf work. |
| **Schema evolution risk** | CTO (1, blocking) | `migrate()` runs one script then returns; all later tables/columns are bolted on in the constructor. Adding team features on top without a forward path risks replica divergence. |
| **Refuse: live co-editing, generic AI chat, SSO/discovery** | all six | Unanimous. These break the settled topology or the proposal-only contract. |

---

## 3b. Follow-on backlog (2026-11-28 re-scan, all four prior priorities shipped)

A second primary-source pass found four remaining substantive gaps:

1. **Persistent agent memory + standing guidance** — Miro [AI Memory](https://help.miro.com/hc/en-us/articles/40288054246034-AI-Memory-BETA)
   and Linear [agent skills](https://linear.app/docs/linear-agent). Local versioned
   guidance plus a source-attributed memory ledger, with proposal-only
   remember/forget. Risk: stale or poisoned facts — needs expiry and attribution.
2. **Typed agent activity + evolving plan** — Linear [agent interaction](https://linear.app/developers/agent-interaction)
   defines session states and typed activities (`thought`, `elicitation`,
   `action+result`, `response`, `error`) with a mutable step plan. Purlin's claims
   record ownership, not silent-vs-stuck. Append-only, claim-bound records only;
   elicitation routes to the decision queue, never generic chat.
3. **Diagram source-of-truth round-trip** — Miro [Mermaid diagrams](https://help.miro.com/hc/en-us/articles/7004628130962-Create-Mermaid-diagrams)
   keeps DSL authoritative with a change legend. Attach Mermaid source to a
   frame, propose patches only, restrict to flowcharts.
4. **Versioned automation recipes with run history** — Linear [Loops](https://linear.app/docs/loops)
   template/save/restore and per-run audit. Digest loops ship; recipe versioning
   does not. Idempotency keys are mandatory offline.

Screened out as already covered: assign-to-agent, Teamwork Graph/MCP, agent
session status/artifacts. **This is not a polish-only backlog.**

## 3. Prioritized backlog

| Priority | Slice | Why now | Blocking edge |
|---|---|---|---|
| **P0** | **R — Reversible approvals + field-level audit** | Restores the core promise: a human can undo an approved agent write, and every replica converges. Smallest change with the largest trust payoff. | Blocks team-mode launch; blocks "trust agents" story |
| **P0** | **I — Actionable Inbox** | Turns the decision queue from a page you must remember to open into a pull. Built from existing approvals/claims/conflicts/reviews — no mentions engine needed first. | Depends on R for trustworthy approve/revert history |
| **P1** | **C — Cycles + triage** | The weekly team loop. Needs a real `cycles` table, commands, MCP tools and a view; reuse existing `issues.cycle_id`. | Independent of R/I but larger; do after the trust layer |
| **P1** | **S — Schema migration hardening** | Convert ad-hoc constructor DDL into ordered, checksummed migrations before adding C's new table. | Should precede C, not R/I (which only add columns defensively) |
| **P2** | **A — AI attribution on board objects** | Miro's cheapest high-trust borrow; Purlin already stores actor/session on activities. | After I |
| **P2** | **D — Scheduled proposal digests (Loops-lite)** | Linear Loops/Jira governed loops, but *proposal-only*: a schedule creates proposal cards, never direct writes. | After R (revert must exist before automation) |
| **Cut** | Live multi-cursor editing, generic chat/RAG with cloud fallback, SSO/SCIM, LAN discovery, docs editor (F-12) | Unanimous persona rejection; collides with topology, wedge, or effort. | — |

---

## 4. What Purlin should deliberately *not* borrow

- **Live cursors / real-time co-editing.** Miro's own research in the prior feature
  plan notes 1–3s lag collapses collaboration; the hub is a relay, not an authority.
  Async frame comments are the right substitute.
- **Autonomous agent writes.** Slack says confirm outbound/irreversible actions and
  insert review steps after AI; Linear's triage AI is suggestion-only. Purlin's
  proposal-only rule is the same industry direction, not a limitation.
- **Notifications for routine activity.** Inbox = actionable only; everything else
  stays in the activity feed. No DMs or threads.
- **A second content surface (docs editor).** Decisions, Markdown, board-frame text
  and attachments already carry rationale (CPO: cut F-12).

---

## 5. Next slices (TDD, agreed seams)

1. **R — Reversible approvals.** Red tests at the DB command path: approve stores a
   before-image; `approval.revert` restores it, emits a compensating op, converges to
   a second replica, and refuses to revert a pending/rejected/ twice-reverted
   approval. Then UI action in the Decision queue and an MCP tool.
2. **I — Actionable Inbox.** Red tests for a pure `inbox.ts` selector that ranks
   approvals, blocked agents, stale claims and conflicts; renderer view with deep
   links and no routine-activity rows.
3. **C — Cycles + triage.** Ordered migration first (S), then `cycle.*` commands,
   MCP tools, and a planning view with commitment/progress counts.

Status after this analysis: **R shipped** (before-image capture, human-only
`approval.revert` command + MCP tool, compensating op with replica convergence,
Decision queue "Recent approvals" + Revert button); **I shipped** (pure ranked
`buildInbox` selector over existing fetches, sidebar badge, stable DOM hooks,
deep links; routine activity deliberately excluded); **C shipped** (cycles table,
`cycle.create`/`cycle.update` commands with outbox + remote applier, one active
cycle, progress view and open-issue commitment, three MCP tools); **S shipped**
(six ordered checksummed schema steps with an in-place forward path, divergence
reporting in Settings, `schemaHealth()` IPC); **PM slice shipped** (persisted
filter triple, pinned "My work" view, `>` command launcher with arrow/Enter,
decision hits navigate); **perf indexes shipped** (seven covering indexes as
schema step 7 with a query-plan assertion in `perf.test.ts`); **approval-loop
metric shipped** (p50/p95 decision latency over the ledger, shown in the queue);
**triage intake and board attribution shipped** by parallel agents. Loops-lite
**shipped** (pure UTC scheduler, schema step 9, commands with outbox and replica
convergence, main-process driver, Inbox/queue proposals with human-only resolve);
**typed agent activity shipped** (claim-bound typed feed, bounded plan,
elicitation to queue, three MCP tools); **diagram source-of-truth, agent memory/guidance and versioned loop recipes
shipped** by parallel agents. All identified P0–P2 gaps are closed; remaining
work is QA/coverage/signing. 268 tests green.
