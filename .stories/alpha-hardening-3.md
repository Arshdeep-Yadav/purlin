# Story: Make PR gates executable

**ID:** alpha-hardening-3
**Epic:** alpha-hardening
**Sprint:** 1
**Status:** review
**Points:** 3

## Context

The chief-of-staff review found three gates in the process policy with no executable counterpart, so an agent can pass a gate nobody runs.

## Acceptance Criteria

- [x] `CODING_STANDARDS.md` states agent-observable coding rules for this repo.
- [x] A `lint` script enforces package boundaries and rejects new `any`, and `check:release` runs it.
- [x] `docs/VERIFY.md` maps every gate to its command, artifact and known gaps.

## Technical Notes

**Evidence:** `checkPackage` is tested against a temporary fake package with an undeclared import and an `any` annotation. `corepack pnpm lint` passes on the real workspace, and `check:release` now runs it first. No new dependency. 518 tests / 73 files green.

## Definition of Done

- [x] Tests written first cover the acceptance criteria
- [x] Code review and verification loop passed
- [ ] Code merged to main
