# Loops-lite — scheduled proposal digests (design, 2026-11-28)

**Status:** SHIPPED. The pure scheduler, `digests` table (schema step 9),
`digest.create`/`digest.resolve` commands, outbox/remote applier, main-process
driver, IPC and Inbox/queue UI are implemented. Source: primary-source design
pass over Linear/Jira/Slack docs and the existing Purlin seams.

Why: Linear [Loops](https://linear.app/docs/loops) run agents on schedules or
issue/project/cycle/PR/Slack events with up to eight conditions; Jira's
[governed agent loops](https://www.atlassian.com/blog/jira/governed-agent-loops)
scan unassigned work continuously but deliberately leave the merge button with
humans ([human-in-the-loop](https://www.atlassian.com/software/jira/guides/agentic-engineering/human-in-the-loop)).
Slack's non-interactive [scheduled triggers](https://docs.slack.dev/tools/deno-slack-sdk/guides/creating-scheduled-triggers)
validate the schedule shape. Purlin takes the schedule and the human gate,
refuses the autofix loop.

## 1. Schedules to support first

1. Weekly cycle digest (Mon 09:00 local): scope, completed, blocked, stale from
   `listCycles()` / `cycleProgress()` — as a draft only.
2. Daily stale-claim sweep: reuse `STALE_CLAIM_MS` and `listClaims().heartbeatAt`;
   propose `issue.release` or a handoff.
3. Daily untriaged-intake reminder: find `issues.triage = 1`; propose
   `issue.triage` accept/decline.

**Refuse:** event-driven "triage → coding session → PR autofix/merge" and
cycle-completion auto-rollover. Those require exactly the issue-write authority
Purlin withholds (ADR-023).

## 2. Output contract

One `digests` row per run per window: `id`, `kind`, `schedule_key`,
`window_start/end` (UTC), `body_md`, `proposal_json`, `status`
(pending → accepted | dismissed | expired), `created_at`, `resolved_at`, `hlc`.
It appears as an `InboxKind = 'digest'` item and in the decision queue. No
issue/doc writes occur: each `proposal_json` entry materialises into a pending
`approvals` row via `createApproval`, and only `approval.decide` mutates issues —
already reversible and attributable (ADR-023).

## 3. Minimal seams

- Pure core: `digest.create` / `digest.resolve` in `packages/core/src/commands.ts`
  and `reducer.ts`; tests in `core.test.ts`.
- Pure scheduler: `packages/core/src/scheduler.ts` with `dueDigests(state, now,
  lastRunByKey)` and `buildDigest(...)`, injected clock, **no timers**.
- DB: schema step v9 in `packages/db/src/db.ts` creating `digests` with
  `UNIQUE(schedule_key, window_start)` and `idx_digests_status`;
  `createDigest` / `listDigests` / `resolveDigest`; outbox via `recordOp`.
- Main driver: `apps/desktop/src/main/scheduler.ts` — thin `setInterval` calling
  the pure functions; renderer only displays.

## 4. Biggest failure mode

Duplicate digests across replicas and renderer timers stalling when hidden
(the 8s metadata poll is visibility-gated). Mitigations: scheduler runs in the
**main process only**; `schedule_key = hash(loopId + UTC windowStart)` with
`UNIQUE` + `INSERT OR IGNORE`; HLC for ordering, never bare `Date.now()`;
persist `lastRunAt` by schedule and derive UTC windows for deterministic
catch-up.

## 5. Recommendation

**GO next** — it reuses the approval/Inbox/HLC-outbox spine with one table and
two commands. NO-GO if scope expands to event-driven autofix.

## Recipe versioning — SHIPPED

Linear Loops' saved-template, published-version and per-run audit pattern is
implemented as schema step 12 `loop_recipes` with human-only save/activate; the
main scheduler uses the active recipe's rules and falls back to the three
defaults. `digests` rows are the per-run audit. Idempotency keys remain
mandatory for offline replay (`UNIQUE(schedule_key, window_start)` +
`INSERT OR IGNORE`).
