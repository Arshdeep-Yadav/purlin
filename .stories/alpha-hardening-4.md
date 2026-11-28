# Story: Add one packaged-build smoke path

**ID:** alpha-hardening-4
**Epic:** alpha-hardening
**Sprint:** unassigned
**Status:** todo
**Points:** 8

## Context

Production audit capped the score at 84 because no real E2E browser run exists; this Electron build exposes no CDP port.

## Acceptance Criteria

- [ ] One scripted path boots the packaged app, passes the first-run auth gate, creates a writable issue, and verifies backup and restore.
- [ ] It runs only against a dedicated throwaway workspace.
- [ ] The result is recorded in `docs/TDD-EVIDENCE.md`, including the CDP limitation if still blocked.

## Technical Notes

If the build still cannot expose a debugging port, mark the criterion revised with the constraint rather than claiming a browser pass.

## Definition of Done

- [ ] Tests written first cover the acceptance criteria
- [ ] Code review and verification loop passed
- [ ] Code merged to main
