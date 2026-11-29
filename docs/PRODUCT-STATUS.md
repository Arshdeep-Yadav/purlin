# Product status — canonical slice ledger

One table for what shipped and what is next. Research detail lives in
[`research/2026-11-COMPETITIVE-TEAM-GAP.md`](research/2026-11-COMPETITIVE-TEAM-GAP.md);
RED/GREEN evidence lives in [`TDD-EVIDENCE.md`](TDD-EVIDENCE.md).

| Slice | Shipped | User-visible result |
|---|---|---|
| Core workspace, sync, AI, MCP, boards, presentations | v1 | Offline issues/decisions/boards, proposal-only AI, 40 MCP tools |
| R — reversible approvals | ✅ | Before-image + `approval.revert`, human-only, converges to replicas |
| I — actionable inbox | ✅ | Ranked "needs a human" list; no routine activity |
| C — cycles | ✅ | One active timebox, progress, open-issue commitment |
| S — schema ledger | ✅ | Ordered checksummed steps, in-place upgrades, drift reported |
| PM — My work + launcher | ✅ | Persisted filters, pinned My work, `>` command launcher |
| Perf — hot indexes | ✅ | Seven covering indexes with query-plan assertions |
| Metric — approval latency | ✅ | p50/p95 in Decision queue |
| Triage (agent) | ✅ | Intake state, four actions, MCP, replica convergence |
| Board attribution (agent) | ✅ | `customData.purlinAttribution` + visible summary |
| Click-path fixes (agent + owner) | ✅ | Five state-flow bugs found and fixed |
| Loops-lite | ✅ | Scheduled proposal digests, main-process only, human resolve |
| Typed agent activity | ✅ | Claim-bound typed feed + 12-step plan, elicitation to queue |
| Mermaid diagram source | ✅ | Flowchart DSL on frames with change legend, proposal-only local apply |
| Agent memory + guidance | ✅ | Attributed, expiring memory proposals; human-only accept/forget; versioned guidance |
| Versioned loop recipes | ✅ | Human-saved/activated rule versions; scheduler uses active recipe; run history kept |
| Accessibility pass | ✅ | Contrast token ≥4.5:1, `aria-current`, combobox/listbox + focus restore, live counts, labels, focus rings |
| Simplicity pass | ✅ | Removed dead optional params/fallbacks from five pure helpers; 7 files / 44 targeted tests green |
| Final review fixes | ✅ | Deferred palette focus restore, Esc guard, malformed-rule warnings, version-scoped schedule keys, settings error handling, run() success signal |
| Silent-failure audit fixes | ✅ | Digest sync, `run()` rollback, settled meta fetch, DB reopen |
| Code signing | ❌ | Needs a real certificate |

**Verification:** `corepack pnpm build`, `typecheck`, `test` (521 passed / 81
files), `lint`, `check:release`, and markdown link check all green. The root
Vitest config excludes the vendored `cairn/` tree, so local and CI discover the
same tests.

**AI + UI pass:** proposal-gated A2UI actions, field-level diffs, trust tiers,
chat-state fixes, error propagation, and restrained app-shell motion (toast,
newest bubble, Applied pill, cycle progress, empty states). **Dead-code pass:**
unused IPC method, saved-view CRUD, duplicate helpers/CSS/exports, dead config
fields, and two dependency cleanups removed; lockfile regenerated offline.
**Design + onboarding:** AA-safe token contract, single-CTA hierarchy, grouped
nav, designed empty stage, record-derived skippable first-run checklist. At 2000 issues:
boot ~12ms, filtered query ~8ms, FTS ~2ms.

**Coverage note:** `@vitest/coverage-v8` is unavailable offline, and Node's
built-in V8 coverage does not see Vitest's in-memory transformed modules, so no
misleading 0% summary script is kept.

**Not applicable:** target/browser acceptance — this Electron build does not
expose `--remote-debugging-port`, so UI verification used compiled-bundle hook
checks and unit tests, not a live browser pass. Numeric coverage is also
unmeasured: `@vitest/coverage-v8` is not installed and no `test:coverage` script
exists. Browser CDP attempts confirmed this Electron build does not open a
debugging port even with `--remote-debugging-port`.

**Next:** no planned feature gaps remain. Use the time for real browser QA once
a CDP-exposed build is available, numeric coverage measurement, and code-signing
with a real certificate.

**Team support:** PM profile + recommendations in `docs/team/`; shipped Changes
panel, team roster, @mention→Inbox routing and the actor/attribution trust fixes.
**Structure work:** brownfield retros for the DB command path, renderer state
and main runtime live under `docs/retro/`. Shipped: `workspaceMeta`, `navigationReducer`, `issueFilter`, indexed
single-row lookups, dead-code cuts, schedule-key dedupe, `WorkspaceRpc` and
typed `createBridge` (70 channels, methods unchanged), `applyRemoteOp` adapter
map (20 entity types). Open: `CommandApplier`, shared `EntityRules`. CodeScene MCP structural scores
are skipped: the server is not configured in this harness, and no scores are
invented.
