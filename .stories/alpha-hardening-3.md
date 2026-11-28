# Story: Make PR gates executable

**ID:** alpha-hardening-3
**Epic:** alpha-hardening
**Sprint:** 1
**Status:** todo
**Points:** 3

## Context

The chief-of-staff review found three gates in the process policy with no executable counterpart, so an agent can pass a gate nobody runs.

## Acceptance Criteria

- [ ] `CODING_STANDARDS.md` states agent-observable coding rules for this repo.
- [ ] A `lint` script enforces package boundaries and rejects new `any`, and `check:release` runs it.
- [ ] `docs/VERIFY.md` maps every gate to its command, artifact and known gaps.

## Technical Notes

Use already-installed tooling; do not add a new dependency for a gate a few lines can enforce.

## Definition of Done

- [ ] Tests written first cover the acceptance criteria
- [ ] Code review and verification loop passed
- [ ] Code merged to main
