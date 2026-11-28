# Story: Prove the approval boundary end to end

**ID:** alpha-hardening-1
**Epic:** alpha-hardening
**Sprint:** 1
**Status:** review
**Points:** 5

## Context

Reviewers found the approval boundary tested in pieces; no single eval covers agent proposal, human approval, replica convergence and a rejected write.

## Acceptance Criteria

- [x] An eval proves an agent proposal writes nothing, a human approval records an outbox op, a fresh replica converges, and agent self-approval is denied.
- [x] An eval proves a rejected write restores state and surfaces a notification.
- [x] Both fail when the corresponding gate is removed and pass in `corepack pnpm test`.

## Technical Notes

Seams: MCP tool boundary, `db.dispatch`, replica `applyRemoteOp`, and the existing pure renderer action seam. Do not add a DOM dependency.

**Evidence:** the replica eval was RED because state ids are workspace-local; the fix carries the state name in approval ops and resolves by name. `failedDispatch` is a tested pure seam. 514 tests / 72 files green.

## Definition of Done

- [x] Tests written first cover the acceptance criteria
- [x] Code review and verification loop passed
- [ ] Code merged to main
