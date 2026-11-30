# TDD evidence — 2026-11-28 team/agentic slices

No git repository exists, so the skill's checkpoint commits are replaced by
this evidence file. Journeys were derived during the run (no `*.plan.md` was
supplied). Every RED below was produced by executing the named test file before
production code was changed; every GREEN was produced by rerunning that same
target after the minimal fix.

| # | User journey | Guarantee | Test target | RED evidence | GREEN evidence |
|---|---|---|---|---|---|
| 1 | As a human, I want to undo a wrong approved agent write | Approving stores a before-image; revert restores exact fields, emits a compensating op, converges to a replica; invalid reverts fail | `packages/db/src/db.test.ts` → `reversible approvals` | `2 failed` — `a.listApprovalHistory is not a function`; `Cannot read properties of undefined (reading 'ok')` | `22 passed`, later `28 passed` |
| 2 | As a human, I want one ranked list of what needs me | Inbox ranks approvals → blocked agents → reviews → conflicts → stale claims; excludes routine activity | `apps/desktop/src/renderer/inbox.test.ts` | `Failed to load url ./inbox` | `3 passed` |
| 3 | As a PM, I want a weekly commitment loop | Cycles create/activate (one active), progress counts, replica convergence, invalid ranges rejected | `packages/db/src/db.test.ts` → `cycles` | `2 failed` — undefined `applyCommand` result | `24 passed` |
| 4 | As an admin, I want schema changes recorded and upgradeable | Ordered checksummed steps, idempotent reopen, legacy ledger heals without rewriting data | `packages/db/src/db.test.ts` → `schema migration ledger` | `3 failed` — `db.schemaHealth is not a function` | `27 passed` |
| 5 | As a power user, I want "my work" and a keyboard launcher | Filter matching honors open/assignee/priority/label; launcher filters deterministically and hides approve when idle | `views.test.ts`, `launcher.test.ts` | `Failed to load url ./views` and `./launcher` | `6 passed` |
| 6 | As an operator, I want hot filters to stay fast | Query planner actually uses the new covering indexes | `packages/db/src/perf.test.ts` | `1 failed` — `expected false to be true` for missing ledger step | `2 passed` |
| 7 | As a lead, I want to measure the approval loop | p50/p95 nearest-rank over decided approvals with count | `packages/db/src/db.test.ts` → `approval latency` | `1 failed` — `db.approvalLatency is not a function` | `28 passed` |
| 9 | As a lead, I want scheduled digests without autonomous writes | Pure UTC window calculation emits once per window; drafts carry no proposals; digests dedupe per `(key, window)`, resolve by human action and converge to a replica | `scheduler.test.ts`, `db.test.ts`, `main/scheduler.test.ts`, `inbox.test.ts` | `Failed to load url ./scheduler`; `Cannot read properties of undefined (reading 'ok')`; inbox ranked `['review','conflict']` | 4 files / 49 targeted, then **196 passed (28 files)** |

| 14 | As a maintainer, I want the meta/state/IPC seams untangled | `workspaceMeta.loadMeta`, `navigationReducer`, `issueFilter`, `createIpcHandler`, `createBridge` replace wide fan-out and hand-written pass-throughs | `workspaceMeta.test.ts`, `navigation.test.ts`, `issueFilter.test.ts`, `rpc.test.ts`, `bridge.test.ts` | Missing modules / failed wiring assertions | 11 new tests; full suite 304 passed |

| 15 | As a teammate, I want to see who changed what and reach a person | Changes panel, team roster, @mention→review-request routing, validated actors and workspace-scoped attribution | `ChangesPanel.test.ts`, `TeamRoster.test.ts`, `mentions.test.ts`, `actor.test.ts`, `db.test.ts` | Missing modules, leaked foreign member, bad actor accepted | 4 files / 53 targeted, then 343 passed |

| 16 | As a human, I want AI proposals I can actually judge | Explicit-confirm A2UI actions, field-level diffs, trust tiers, stable chat ids, error surfacing, real MCP failures | `guideAction.test.ts`, `assistant-state.test.ts`, `proposal-description.test.ts`, `ai-panel.test.ts`, `agent-tools.test.ts` | 5 suites failed / 8 tests, then 1 MCP false-success failure | 7 files / 38 targeted, 2/2 MCP, then 373 passed |

| 17 | As a new user, I want a first win and to know who holds the commit key | Record-derived onboarding status, trust signals, design token contract, designed empty stage | `onboarding.test.ts`, `OnboardingPanel.test.ts`, `design-tokens.test.ts` | Missing modules / 7 design-contract failures | 18 + 9 targeted, then 395 passed |

| 18 | As each persona, I want the product to respect my job | 8 persona gaps fixed: onboarding flag, LLM approval tool, atomic claims, actor names, Inbox focus, capture toast, mention copy, roster ownership | `db.test.ts`, `manageTools.test.ts`, `OnboardingPanel.test.ts`, `inbox.test.ts`, `ChangesPanel.test.ts`, `TeamRoster.test.ts` | 13 renderer failures + claim/approval regressions | 66 targeted, then 409 passed |

| 19 | As Sam/Kai/Dana, I want handoff, a calm nav and a real team entry | One claim clock, elicitation resolve, in-app pairing/devices/revoke, copy handoff, More nav, heartbeat age, plain copy | `claim-liveness.test.ts`, `elicitation-tools.test.ts`, `hub.test.ts`, `main/hub.test.ts`, `main/sync.test.ts`, `agent-activity.test.ts` | Missing modules, 60/90s mismatch, dead elicitation, hook-count regressions | 18+18 targeted, then 442 passed |

| 20 | As an operator, I want safe AI with scoped, attributable agents | Main-side sensitivity classification, bounded provider retry, nonce fence, MCP tool catalog/scope/actor binding, second confirm, stalled-claim recovery | `ai.test.ts`, `a2ui.test.ts`, `tool-catalog.test.ts`, `auth-actor.test.ts`, `tools-context.test.ts`, `manageTools.test.ts` | 17+7 RED failures across AI/MCP suites | 49+40 targeted, then 474 passed |

| 21 | As a desktop user, I want no native chrome and a crisp UI | `Menu.setApplicationMenu(null)`, theme-swap transition suppression, press scale, tokenised card shadow, concentric kanban radius, 2px icons | `app-contract.test.ts`, `design-tokens.test.ts`, `actor.test.ts` | Electron mock lacked Menu (4 skipped) | 21 targeted, then 479 passed |

| 22 | As a user with my own model endpoint, I want to add it safely | Validated custom providers in Main, Settings form, policy host gate, key redaction | `custom-providers.test.ts` (main + renderer), `ai.test.ts` | Policy host test + missing module RED | 83 targeted, then 501 passed |

## Agent-produced slices (2026-11-28, parallel pass)

| # | Journey | Guarantee | Test target | RED | GREEN |
|---|---|---|---|---|---|
| 8 | As a teammate, I want to know who created a board object | Starter frames carry `customData.purlinAttribution`; helpers tolerate malformed data, preserve existing keys, do not mutate inputs, dedupe for display | `board-attribution.test.ts`, `board-tools.test.ts` | `Cannot find module './board-attribution.js'`; `expected [null, null] …` | 6 renderer files / 26 tests passed |

| 10 | As a triage captain, I want a place for unformed incoming work | Triage state persists, converges to a replica, and the four actions are validated; MCP exposes it | `core.test.ts`, `db.test.ts`, `mcp.test.ts` | `3 failed / 18`, `8 failed / 36`, `3 failed / 12` — missing triage fields/tool | 3 files / 66 tests passed |
| 11 | As a human supervising agents, I want to see what an agent is doing | Typed feed + bounded plan persist through schema step 10, outbox and replica appliers; elicitation routes to queue | `agent-activity.test.ts` (core/db/renderer), `agent-tools.test.ts` | 4 files / 14 failed — missing reducer cases, schema, tool, hooks | 5 files / 23 passed; related 78 passed |
| 12 | As a team lead, I want memory and rules to survive sessions | Attributed, expiring, human-approved memory; versioned guidance; no auto-promotion | `agent-memory.test.ts` (core/db/renderer), `memory-tools.test.ts` | 4 failed suites / 12 failed tests + blocked renderer file | 17 passed; consolidated 10 files / 105 passed |
| 13 | As a maintainer, I want loop recipes I can version and restore | Schema step 12, human-only save/activate, scheduler uses active rules, digests keep run history | `recipe.test.ts` (core/db), `recipe-tools.test.ts`, `recipe-settings.test.ts`, `main/scheduler.test.ts` | 5 files failed / 14 tests failed | 5 files / 18 passed |
| 12 | As a teammate, I want conventions and settled facts to survive across sessions | Every memory is attributed, sourced and expiring; proposals stay inert until a human decides; guidance is human-authored and versioned; tools omit authority | `agent-memory.test.ts` (core/db/mcp), `workspace-memory.test.ts` | 12 failed tests + 1 failed suite (17 blocked) — missing reducer cases, v11 schema, DB methods, tools, panel | 4 files / 17 passed; 10 targeted files / 105 passed; workspace typecheck clean |

A read-only `silent-failure-hunter` pass found eight issues; the digest sync
gap got a regression test (`db.test.ts` → `emits outbox ops even when the
scheduler calls DB methods directly`, RED via missing ops, GREEN 39/39 in that
file). App/main fixes were handed to the owning agent.

A read-only `click-path-audit` pass over the new UI found five real state-flow bugs
(bulk cycle commit clobbered by a stale ref; `guide` view dead path; misleading
approve label; `activeBoardId` suppressing issue detail; Revert ignoring its
IPC Result). Fixes were split between the renderer files and App.tsx per file
ownership; see `docs/LEARNINGS.md` for the transferable pattern behind the
stale-ref bug.

## Agent self-confirmation gate (2026-11-28, `f418002`)

RED: `packages/mcp/src/mcp.test.ts` called `create_issue` with
`arguments: { title: 'From agent', confirm: true }` through an agent actor and
expected `isError === true` with `HUMAN_REQUIRED` and zero issues in the DB. It
failed with `Expected: true, Received: undefined` — the tool wrote directly.

GREEN: one registration wrapper in `packages/mcp/src/tools.ts` rejects
`confirm: true` for any non-user actor before the tool handler runs. The
`update_issue` state-change path is exempted because it queues a human approval
rather than writing. A shared `seed-fixture.ts` moves test setup to the human
command path. Tool descriptions, the catalog suffix and the skill docs now
describe the enforced flow. Full suite: 503 passed / 70 files.

Test seams agreed before implementation: MCP tool/HTTP boundary, DB command
path, and the test-only human-actor seed helper.

## Agent feedback loop (2026-11-28, starting at `8a7daa7`)

RED: a `issue.heartbeat` from a different session succeeded, left the original
claim untouched and published a reassuring `working` presence; a stale blocked
agent vanished from `list_decisions_pending`. RED: an agent had no tool to read
a human's answer to its elicitation, and `get_work_context` omitted answers.

GREEN: `dispatch` returns `CLAIM_LOST` with the holder and heartbeat age, the
reducer skips presence when zero rows changed, and stale blockers stay ranked
first in the queue with `staleForMs`. DB `getElicitation` / `listResolvedElicitations`
plus the MCP `get_elicitation` tool and `answeredElicitations` in work context
close the loop. The catalog guard caught the unregistered new tool before merge.

Test seams: DB dispatch pre-check, MCP decision projection, DB read methods and
MCP tool surface. Full suite: 506 passed / 70 files.

## Approval-invariant eval (2026-11-28, story alpha-hardening-1)

RED: the end-to-end eval applied a human-approved state change to a fresh
replica and compared the named workflow state. It failed because replicas have
workspace-local state ids and `localStateId` fell back to the default state.
RED: there was no pure seam for a rejected dispatch; rollback and notification
lived inside a React callback and were only checked by a source regex.

GREEN: the approval op now carries the state name, `localStateId` resolves by
id then name then default, and both approval and revert remote paths use it.
`failedDispatch` is a tested pure helper used by both rejection branches in
`App.tsx`. Seams: MCP tool boundary, `db.dispatch`, replica `applyRemoteOp`,
and the pure dispatch outcome. Full suite: 514 passed / 72 files.

## Integrations and meeting notes (2026-11-30)

RED: no integration module or bridge surface existed; the new module import
failed. GREEN: `integrations.ts` owns validation, payload builders and the
HTTP/SMTP executors; IPC handlers run them in Main with egress events; the
renderer adds Settings → Integrations and a richer Meetings notes panel. Tests
cover validation, RFC822/chat/GitHub payloads, fake-fetch executors, bridge
wiring and UI hooks. Full suite: 539 passed / 79 files.

SMTP supports implicit TLS on 465 only — STARTTLS is refused with an explicit
error rather than downgrading. UI hooks are source contracts, not rendered QA.

## End-to-end encrypted chat (2026-11-30)

RED: no crypto module, no hub chat relay and no chat view existed. GREEN:
X25519 identity keys sealed in `safeStorage`, ECIES-style direct messages with
fresh ephemeral keys, per-recipient wrapped broadcast keys, and AES-GCM
authentication bound to context. The hub stores ciphertext only. Tests cover
crypto failure modes, hub storage and a real HTTP end-to-end exchange between
two paired devices. Full suite: 549 passed / 82 files.

Limits are documented in [E2EE-CHAT](E2EE-CHAT.md): no double ratchet, no
post-compromise secrecy, no cryptographic sender authentication on direct
messages, and no group revocation cryptography.

## Wiring and silent-failure fixes (2026-11-30)

Four read-only audits found broken connections in the newest features. Fixed:
notes are awaited before an external action (no stale send) and not
double-saved; "Structure notes" no longer overwrites existing notes; the GitHub
issue URL is rendered; chat surfaces key-publish and undecryptable-message
failures instead of dropping them; integration actions now honour the Enabled
flag and local-only mode; SMTP rejects non-465 ports up front; SMTP sockets
have error/close handling and a timeout; public GitHub uses `api.github.com`;
transcription can store a key; hidden windows refresh on visibility change;
startup failure shows a dialog. Full suite: 550 passed / 83 files.

The scheduler `db busy` log under parallel load remains a known flake.

## Feature interconnection (2026-11-30)

Three cross-feature gaps were closed. Meetings can extract the Decisions and
Action items sections into real local decisions and issues through the existing
`run` seam. Paired hub devices are imported as non-local roster members on
device sync, so chat recipient ids, assignee and @mention share one identity.
Migration 1 now writes a `backups/pre-migrate-*.db` snapshot before DDL. Tests
cover the note parser, roster import and the full suite: 553 passed / 83 files.

## Brand icon and interface polish (2026-11-30)

The packaged app previously used the default Electron icon. `purlin-app-icon.svg`
is rasterised to a 512px PNG by `scripts/render-app-icon.cjs` using the bundled
Electron/Chromium, copied to the renderer tab, used for all BrowserWindows, and
declared in electron-builder for NSIS/DMG/AppImage. Interface polish adds a
global keyboard focus ring, press feedback on secondary buttons, a hairline
under page headers, consistent h2 rhythm and the real mark in the topbar. Full
suite: 556 passed / 84 files.

## CI pipeline fix (2026-11-30)

RED: reproducing the workflow's command order from a clean state failed —
`typecheck` ran before `build`, so `@purlin/core` and other workspace types were
missing; a fresh checkout would fail CI. GREEN: `ci.yml` now builds first, then
typechecks, lints, tests and runs release gates; a clean-state replay of the
full sequence passes. The root Vitest config excludes the vendored `cairn/`
tree, whose tests depend on a separate build and are absent from CI. A tag or
manual dispatch packages the Windows installer and uploads it as an artifact.
Full suite: 521 passed / 81 files.

## Core journey hardening (2026-11-30)

Four findings were verified and fixed. Human authority is now derived in Main
from the unlocked session and workspace local member; a renderer-supplied user
actor is replaced on `cmd:dispatch`, while MCP agent tokens still reach
`db.dispatch` through their own scoped tools. A replicated approval with an
unknown workflow state now preserves the current state and records a `state`
conflict instead of assigning `states[0]`. Onboarding completion requires
self-assignment, a persisted claim, a stored hub token and a successful sync
timestamp. Drafts for issues, comments and sub-issues survive failed saves via
the tested `clearDraft` seam. A new sync test drives the full journey — human
creates issue, agent proposes, human approves, second device receives via the
real hub HTTP relay. Full suite: 528 passed / 82 files.

Untested: renderer interaction in a real browser (no CDP port), live credential-
backed integrations, and code signing. The scheduler `db busy` log remains a
known flake.

## Coverage and known gaps

- Vitest was run without a coverage provider; the project has no `test:coverage`
  script. The 80% numeric threshold from the skill is therefore **not verified**;
  behavioural coverage is asserted through the tests above and the release gate.
- No Playwright E2E runner is configured. Live CDP smoke was attempted but this
  Electron build did not expose `--remote-debugging-port`, so UI verification
  used compiled-bundle hook checks instead of browser automation.
- Triage intake and board-object attribution were delegated to parallel agents
  at the time this file was written; their evidence should be appended when
  their work is merged.

## Final gate commands (run after all slices)

```
corepack pnpm build
corepack pnpm typecheck
corepack pnpm test          # 528 passed (82 files) after core-journey hardening
corepack pnpm check:release
node <temp>/check-links.mjs
```
