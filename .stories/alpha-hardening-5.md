# Story: Give MCP tokens a lifetime and validate scopes at mint

**ID:** alpha-hardening-5
**Epic:** alpha-hardening
**Sprint:** unassigned
**Status:** todo
**Points:** 3

## Context

The security review found tokens stored with arbitrary scopes and no expiry, so a shown-once token effectively lives forever.

## Acceptance Criteria

- [ ] Minted tokens carry an expiry; `authorize` rejects an expired token with no state mutation.
- [ ] The CLI rejects scopes outside the known `Scope` set.
- [ ] Tests cover both denials and preserve existing valid-token behaviour.

## Technical Notes

Keep the token format and existing bearer flow; add fields to the stored metadata only.

## Definition of Done

- [ ] Tests written first cover the acceptance criteria
- [ ] Code review and verification loop passed
- [ ] Code merged to main
