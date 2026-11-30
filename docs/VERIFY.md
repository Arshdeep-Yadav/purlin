# Verification map

What each gate proves, how to run it, and what it cannot prove. For agent
reviewers: run these before claiming a change is done.

| Gate | Command | Artifact / evidence | Proves | Does not prove |
|---|---|---|---|---|
| Package boundaries + no `any` | `corepack pnpm lint` | `PASS  package boundaries…` | Every `@purlin/*` import is declared; no new `any` annotations | Runtime correctness |
| Types | `corepack pnpm typecheck` | tsc exit 0 | Type safety across workspace packages | Behaviour |
| Unit + integration tests | `corepack pnpm test` | `N passed / M files` | Seam-level behaviour, approval boundary, sync, AI policy | UI behaviour; full coverage percentage |
| Build | `corepack pnpm build` | `apps/desktop/out/**` | Bundles compile | Packaged runtime |
| Release gates | `corepack pnpm check:release` | `All release gates passed.` | CSP, no key material in bundle, no `eval`, no loading selectors, SPDX | Signed installer, browser QA |
| Links | `node <temp>/check-links.mjs` | `All relative markdown links resolve.` | Relative doc links resolve | External links |
| Packaged app | `corepack pnpm --filter @purlin/desktop dist` | `release/Purlin Setup <version>.exe` | NSIS installer builds | Installation on a clean machine |

## Automation

- `.github/workflows/ci.yml` runs on pushes, PRs, tags `v*` and manual dispatch.
  The `gates` job installs with `--frozen-lockfile`, then runs **build →
  typecheck → lint → test → release**. Build must come first: workspace packages
  publish types into `dist/`, so a clean checkout without `dist/` fails
  typecheck (this was reproduced and fixed).
- The `package` job runs only on tags or manual dispatch. It builds the Windows
  NSIS installer and uploads it plus its blockmap as the
  `purlin-windows-alpha` artifact.
- `vitest.config.ts` excludes the vendored `cairn/` tree (absent from CI
  checkouts), so local and CI test discovery match: 521 tests / 81 files.
- `corepack pnpm hooks:install` points `core.hooksPath` at `scripts/hooks`, so
  the same lint/typecheck/test gate runs before each local commit. No Husky or
  lint-staged dependency: neither is available offline, and native git hooks
  do the job. No formatter is installed, so formatting is not enforced.

## Known gaps

- **No numeric coverage.** `@vitest/coverage-v8` is unavailable offline and no
  `test:coverage` script exists. Do not quote a coverage percentage.
- **No live browser QA.** This Electron build does not expose
  `--remote-debugging-port`; UI verification uses compiled-bundle hook checks
  and source-contract tests, not CDP interaction.
- **No code signing.** No certificate is configured; installers are unsigned.
- **No app CI workflow.** Gates are local commands, not a hosted run.
- **Scheduler noise in full suite.** Under parallel load the main-process
  scheduler can log `db busy`; a full run once showed three failures that did
  not reproduce. This is triaged as a known flake, not a fixed bug — a real
  regression could still be dismissed as noise.
- **Human authority is still caller-declared.** The IPC seam shape-checks the
  actor and gates on `actor.type`, so a semi-trusted renderer could claim a user
  actor. Story `alpha-hardening-6` (one write-validation authority) is open; see
  `docs/team/agent-org/review-2026-11-28.md` and the architecture review.
- **Replica state fallback.** `localStateId` resolves by id, then name, then
  defaults to the first state; an unknown state name still moves an issue to
  the wrong state without a conflict record.
- **UI assertions are source contracts.** Approval surface and dev notices are
  checked by source strings, not by rendered interaction. Do not quote the test
  count as browser-level confidence.
- **Renderer authority is Main-controlled.** `cmd:dispatch` replaces any
  renderer-supplied user actor with the workspace's local member and requires an
  unlocked session for human-only commands. MCP agents use scoped tokens on
  their own path and are unaffected.
- **Unknown replicated workflow states** are not mapped to the first state; the
  current state is preserved and a `state` conflict is recorded for resolution.

## Order of operations

```sh
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
corepack pnpm check:release
node <temp>/check-links.mjs
```
