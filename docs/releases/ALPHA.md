# v0.1.0-alpha.1

Alpha for **private design partners**, not public launch. This is the state
shipped on `main`, with a Windows installer. See
[product status](../PRODUCT-STATUS.md), the
[verification map](../VERIFY.md) and the
[agent-harness org review](../team/agent-org/review-2026-11-28.md) for evidence.

## Positioning

Purlin keeps proposal drafting on your machine: AI suggests, you approve, and an
optional hub shares work by name and email.

## What is in this alpha

- Work offline from a local folder: issues, cycles, triage, inbox, decisions,
  comments, attachments, Kanban, Timeline, boards and presentations.
- AI assists with proposals only. Every suggestion needs your approval before it
  is applied; approvals carry a before-image and a human-only reversible op.
- An optional hub is available with a six-digit code and your name or email as
  your identity. It is a relay, not an account — no SSO, discovery or live
  co-editing.
- MCP agents get scoped tokens, claims, handoffs and elicitation answers, with a
  30-day token lifetime and human-only approval gates.
- First run is a skippable checklist derived from real records.

## Windows build

`release/Purlin Setup 0.1.0-alpha.1.exe` — NSIS x64, per-user install with an
uninstaller. Verified by silent install, launch of the installed executable and
a real WAL workspace. The app shows a quiet **in development** notice on the
Agents, Team hub, Providers and Guide manage-mode surfaces.

## Honest caveats

- The Windows installer is **unsigned**; a real certificate is required.
- Agents, team sync and AI are still in development and may change.
- No app CI workflow and no real E2E browser run. Verification is 523 unit and
  integration tests across 74 files plus local release gates. This Electron
  build does not expose a CDP debugging port.
- No telemetry or crash reporting, so production failures are user-reported.
- `sandbox: false` is required by the ESM preload; re-evaluate before distribution.
- The human-only gate is enforced twice but the actor type is still supplied by
  the caller; a single write-validation authority is the next hardening story.
- No measured usage, retention or revenue evidence — PMF signal is 2/10.

## Design-partner ask

We are looking for design partners to try Purlin on real proposals and tell us
where it falls short. Run one cycle with a real ≤8-person team and one coding
agent, and measure **launch → first shared win**: a teammate creates an issue,
the agent proposes a change, a human approves it, and a second replica sees it
with the cable pulled. If you work with proposals and can test an unsigned alpha
build, we would like your feedback.
