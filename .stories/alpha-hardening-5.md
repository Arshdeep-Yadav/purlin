# Story: Give MCP tokens a lifetime and validate scopes at mint

**ID:** alpha-hardening-5
**Epic:** alpha-hardening
**Sprint:** unassigned
**Status:** review
**Points:** 3

## Context

The security review found tokens stored with arbitrary scopes and no expiry, so a shown-once token effectively lives forever.

## Acceptance Criteria

- [x] Minted tokens carry an expiry; `authorize` rejects an expired token with no state mutation.
- [x] The CLI rejects scopes outside the known `Scope` set.
- [x] Tests cover both denials and preserve existing valid-token behaviour.

## Technical Notes

**Evidence:** `createToken` stores `expiresAt` (30-day default) and refuses unknown scopes; `authorize` rejects expired tokens; the CLI reports unknown scopes before minting. Legacy tokens without `expiresAt` remain valid. 521 tests / 74 files green.

## Definition of Done

- [x] Tests written first cover the acceptance criteria
- [x] Code review and verification loop passed
- [ ] Code merged to main
