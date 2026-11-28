# Story: One write-validation authority with explicit trust tiers

**ID:** alpha-hardening-6
**Epic:** alpha-hardening
**Sprint:** unassigned
**Status:** todo
**Points:** 8

## Context

The architect found domain law copied across local dispatch, remote appliers and MCP, so adding an entity is a four-site edit.

## Acceptance Criteria

- [ ] `EntityRules.normalize(payload, trust)` owns coercion and validation once and is consumed by local dispatch, remote appliers and MCP.
- [ ] `CommandApplier` lives in its own file with its own tests.
- [ ] Remote payloads keep their extra hardening; human-only commands stay double-enforced.

## Technical Notes

Write ADR-024 recording the single authority and the explicit trust tiers. Do not re-litigate ADR-022 or the schema-ledger decision.

## Definition of Done

- [ ] Tests written first cover the acceptance criteria
- [ ] Code review and verification loop passed
- [ ] Code merged to main
