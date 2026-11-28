# Persona set — Purlin (2026-11-28)

**Method:** `ux-research-suite` user-persona + JTBD. Grounded in the repo's own
product decisions, earlier persona reviews, PM profile and code evidence — **not
in real user interviews**. Confidence is therefore *medium/low*; each profile
ends with the research gap that would raise it. Treat them as design lenses, not
research findings.

**Profiles already in the repo:** PM — [`../team/PM-PROFILE.md`](../team/PM-PROFILE.md)
(Mara Chen); team roles — PM/Architect/Developer/QA via the `dev-team` skill;
product direction — [`../team/PRODUCT-BRIEF.md`](../team/PRODUCT-BRIEF.md).
This document adds the *user* personas those roles design for.

---

## 1. Sam — Solo builder (primary)

**Quote:** "I want the plan and the drawing in the same folder, and I want it to work on a plane."

**Context:** Independent developer or tiny studio, mostly offline, one machine,
no account. Tech comfort high. Uses `apps/desktop` directly, skips signup.

**Goals:** capture an issue without ceremony; keep decisions next to the plan;
present a board to a client; hand a well-scoped task to a local coding agent.

**Frustrations:** hosted trackers that need a login; losing context between
agent sessions; tools that turn a small plan into an admin surface.

**Behaviors:** presses `c`, uses Ctrl-K, avoids configuration screens, reads the
Guide once then never again.

**JTBD:** *When I'm between meetings or offline, I want one local place for the
plan, the sketch and the agent handoff, so I can pick up exactly where I left off.*

**Design implications:** zero-setup must stay zero; every feature must work
offline; first win is an owned issue (see `../ONBOARDING.md`).

**Research gap:** no interview with a solo user about the moment they abandon a
tool. Need 5 sessions on first-run and offline recovery.

---

## 2. Dana — Team lead, 4–8 seats

**Quote:** "I don't need more features. I need to know who owns what and what's waiting on me."

**Context:** Leads a distributed software team; runs a hub on one machine or a
small always-on box. Comfortable with a URL and a token, not an admin console.

**Goals:** weekly cycle commitment; review agent proposals; resolve conflicts;
onboard a teammate without email/SSO.

**Frustrations:** approvals scattered across PRs and chat; "who changed this"
lost after further edits; agent work invisible until it blocks.

**Behaviors:** opens Inbox first, checks Changes, syncs manually when a peer
reports divergence, uses My work as a landing page.

**JTBD:** *When my team and agents work in parallel, I want one ranked waiting
list and an explainable history, so I can keep the commit key without being the
bottleneck.*

**Design implications:** presence strip must not claim fake human liveness;
team entry stays hub URL + out-of-band token; Changes must stay read-only.

**Research gap:** no data on whether a second device actually pairs in practice.
Need a two-replica diary study.

---

## 3. Kai — Agent operator

**Quote:** "Let the agent work, but show me the diff and give me the undo button."

**Context:** Engineer running 3–6 coding agents via MCP tokens. Reads logs,
trusts scopes, distrusts autonomy.

**Goals:** claim work atomically; recover handoff context in one call; see stuck
vs waiting-for-review; revert a wrong approved write.

**Frustrations:** duplicate claims, stale heartbeats, opaque patches, agents
that self-approve, missing remote appliers.

**Behaviors:** checks roster, decision queue and approval latency; uses
`revert_approval`; inspects `data-purlin-id` hooks for computer-use agents.

**JTBD:** *When several agents touch one plan, I want scoped tokens and visible,
reversible writes, so I can supervise without micromanaging.*

**Design implications:** keep human-only gates; typed activity feed and plan;
applier completeness; no generic chat surface.

**Research gap:** no measurement of approval-loop p50/p95 in a real team.

---

## 4. Ren — First-week teammate

**Quote:** "Tell me the next thing to click, then get out of the way."

**Context:** New to the team and to Purlin. Sees 20 views and an approval banner
on day one; low patience for configuration.

**Goals:** find their assigned work; understand why an agent changed something;
respond to a mention; register their own agent.

**Frustrations:** empty shell after signup, jargon ("triage", "cycle", "HLC"),
not knowing whether a write already happened.

**Behaviors:** follows the onboarding checklist, asks the Guide once, uses deep
links from Inbox rather than navigating.

**JTBD:** *When I join a workspace, I want one guided first win and plain status
language, so I can contribute without learning the whole model.*

**Design implications:** record-derived checklist, skippable; trust signals on
first screen; readable verbs in Changes; no loading chrome.

**Research gap:** no usability test of the new onboarding panel. Need 5–8
moderated sessions with first-click and time-to-first-record metrics.

---

## How to use these

- Each lens gets one agent in a persona review; ask "what does this user notice
  first, and where does the product lag for them?"
- Cross-persona agreement = strong signal; single-persona findings are hypotheses.
- Keep findings in `../research/` as tagged insights (segment, topic, sentiment).
