# v0.1.0-alpha.1

Alpha for **private design partners**, not public launch. See the
[persona gap review](../research/2026-11-28-PERSONA-GAPS.md),
[product status](../PRODUCT-STATUS.md) and PR body for the reasoning.

## What is in this alpha

- **Workspace:** issues, cycles, triage, inbox, decisions, comments, attachments,
  Kanban, Timeline, labels, estimates, relations and sub-issues.
- **Boards:** embedded Excalidraw, frames as slides, presenter view, step reveals,
  PDF/PPTX export, board-spec export and attribution on created objects.
- **Agents:** MCP tools with scoped tokens, atomic claims + heartbeats, handoff
  packets, typed activity/plan, elicitation answers, agent roster and presence.
- **Trust:** every AI/agent write is a human-approved proposal; approvals carry a
  before-image and can be reverted with a compensating op that converges to peers.
- **AI:** local providers by default, BYOK and custom OpenAI-compatible endpoints,
  policy/redaction gates in Main, egress badge, bounded provider retry.
- **Team:** optional hub at an explicit URL with pairing, push/pull, conflicts,
  connected-device list and a revoke path. No SSO, discovery or live co-editing.
- **First run:** a skippable checklist that derives from real records and states
  the approval boundary, local folder and scoped-token rules.

## Known limits

- Installers are **unsigned**. A real certificate is required.
- No app CI workflow and no real E2E browser run; verification is 501 unit and
  integration tests plus local release gates.
- No telemetry or crash reporting, so production failures are user-reported.
- `sandbox: false` is required by the ESM preload; re-evaluate before distribution.
- No measured usage, retention or revenue evidence — PMF signal is 2/10.

## Design-partner ask

Run one cycle with a real ≤8-person team and one real coding agent. Measure
**launch → first shared win**: a teammate creates an issue, the agent proposes a
change, a human approves it, and a second replica sees it with the cable pulled.
