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

## Known gaps

- **No numeric coverage.** `@vitest/coverage-v8` is unavailable offline and no
  `test:coverage` script exists. Do not quote a coverage percentage.
- **No live browser QA.** This Electron build does not expose
  `--remote-debugging-port`; UI verification uses compiled-bundle hook checks
  and source-contract tests, not CDP interaction.
- **No code signing.** No certificate is configured; installers are unsigned.
- **No app CI workflow.** Gates are local commands, not a hosted run.
- **Scheduler noise in full suite.** Under parallel load the main-process
  scheduler can log `db busy`; rerun before treating it as a regression.

## Order of operations

```sh
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
corepack pnpm check:release
node <temp>/check-links.mjs
```
