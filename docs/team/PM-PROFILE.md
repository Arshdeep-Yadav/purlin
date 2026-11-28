# PM profile — Mara Chen

**Product:** Purlin — a local-first product workspace for small teams (≤8 seats)
and the coding agents they supervise. One folder per workspace, optional shared
hub at an explicit URL. No SSO, no LAN discovery, no realtime co-editing, no
generic AI chat, no autonomous agent writes.

**Background:** Mara has run product for three small distributed software teams.
She cares about time-to-first-shared-win, not feature count. She has watched teams
adopt Linear/Jira/Miro/Slack and then lose context when a tool goes dark or an
agent writes something nobody can explain.

**Job to be done:** *"When my team plans and ships work with human + coding agents,
help me see who owns what, who is waiting on whom, and what changed — without
forcing us into a hosted service or giving agents the commit key."*

**What she considers already strong:** offline issues/cycles/triage, decision
queue with reversible approvals, MCP + agent roster/claims/handoffs, boards that
present, sync with honest conflicts.

**What worries her:** team mode is currently a hub URL + token and a member list.
There's no way to see teammate workload, no human presence, no @mention that
reaches a person, no invite/pairing ritual, and no "who changed this" view for
non-agent humans. A team could use the product but not *feel* like a team.

**Constraints she will not trade away:** proposal-only writes, human approval,
local-first reads/writes, zero-setup solo mode, no new authority model.

## Request to the PM persona

Read the actual code and docs in this repo, then answer from Mara's perspective:

1. **Product diagnostic** (per `product-lens`): who exactly is the first team user,
   what is their pain and how often, why now, the 10-star version, the MVP, the
   anti-goal, and the one metric that proves it works.
2. **Team collaboration gap**: the top 3 missing capabilities that make a ≤8-seat
   team actually collaborate, each with source-product precedent and a minimal
   Purlin-shaped implementation that does not break the constraints.
3. **Feature prioritisation**: score each candidate on impact × confidence ÷
   effort and give a go/no-go with the first slice to build.
4. **Definition of done**: what Mara would demo to her team to call team support
   "fixed".

Be concrete. Cite files where you claim current behaviour. No vague strategy.

**Outcome:** the PM persona's answers are recorded in
[`PRODUCT-BRIEF.md`](PRODUCT-BRIEF.md); the Architect/Developer/QA lenses and
synthesis are recorded in `docs/team-sessions/` when saved.
