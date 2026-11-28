# Product brief — Team support (2026-11-28)

Source: `PM-PROFILE.md` and the PM persona's `dev-team` response. Go recommendation:
**GO** on the three slices below, **NO-GO** on pairing ritual, live cursors,
notification-triggered writes, and any new authority model.

## 1. Product diagnostic

- **Who:** the lead of a 4–8 person distributed software team who already runs
  Purlin solo and has enabled a hub.
- **Pain (daily; acute whenever an agent patch lands):** "who owns this, who is
  waiting on me, what changed?" is reconstructed from memory or Slack because
  the app shows agents but not humans.
- **Why now:** v1 and the 2026 agent slices are shipped (309 tests at session
  start); the collaboration layer is the last mile.
- **10-star:** Monday morning one pane shows every human and agent, what each is
  on, and a ranked "waiting on you" list; any write can be explained and undone;
  all of it works with the cable pulled.
- **MVP:** Changes panel (human-readable activity), Team roster (humans + agent
  presence), and person-addressed requests that land in the right Inbox.
- **Anti-goal:** SSO, LAN discovery, realtime co-editing, generic chat, autonomous
  writes, new authority model.
- **Metric:** share of Inbox items resolved by a human other than the proposer
  within one business day (proxy for time-to-first-shared-win).

## 2. Ranked gaps (ICE = impact × confidence ÷ effort)

| Gap | Precedent | Minimal Purlin shape | ICE | Status |
|---|---|---|---:|---|
| "Who changed this" | Linear/Jira activity history | Read-only Changes panel over existing `activity()` IPC; no new writes | 8×9÷2 = 36 | shipped |
| Team roster / presence | Linear presence, Atlassian AMP | Humans from `members()`, agents from `presence()` with 90s staleness; no realtime channel | 8×8÷3 ≈ 21 | shipped |
| @mention → right person's Inbox | Linear/Slack notifications | Parse `@name` in comments into a review request routed to that member's Inbox; no chat surface | 9×7÷3 = 21 | shipped |
| Trust foundation | Arch + Dev review | Validate actor at `cmd:dispatch`, workspace-scope `resolveUser`/`listMembers`, applier completeness test | — | shipped (prerequisite) |

## 3. Constraints and risks

- The hub is optional: humans on offline replicas must still be attributable.
- `applyRemoteOp` records unknown entity types as applied with no domain row —
  a completeness test is required before adding team entity types.
- `resolveUser()` currently falls back to the first member, collapsing
  attribution; fix before any person-addressed request.

## 4. Definition of done

Two replicas plus a loopback hub, cable pulled: a teammate creates and assigns
an issue, an agent proposes a patch, the lead sees it in Inbox and approves, and
Changes reads "teammate created → agent proposed → lead approved". Lead reverts
and the peer converges. A `@name` request appears in that person's Inbox and the
roster shows humans and agents with stale states.

## 5. Explicit refusals

Pairing-ceremony UI, live cursors, notifications that auto-apply writes, a
generic chat surface, and any move to a hosted authority.

## 6. Delivery status

All four rows above shipped via two product-engineer agents with TDD:
`ChangesPanel`, `TeamRoster`, `@mention` routing and the trust foundation
(actor validation, workspace-scoped attribution, applier-completeness test).
Full suite 343 tests / 51 files with all gates green. The two-replica live demo
in section 4 still needs a CDP-exposed build for browser verification; the
underlying convergence is covered by unit/integration tests.
