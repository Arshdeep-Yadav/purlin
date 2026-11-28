# Story: Make the trust boundary visible where the decision happens

**ID:** alpha-hardening-2
**Epic:** alpha-hardening
**Sprint:** 1
**Status:** todo
**Points:** 3

## Context

The design reviewer found the approval row showed `field: value` beside two near-identical buttons, while the invariant lived only in dismissible onboarding.

## Acceptance Criteria

- [ ] Each approval row shows a before-to-after diff and the words "nothing written yet".
- [ ] The empty Decision queue states the invariant.
- [ ] Approve is the single primary action after the diff.
- [ ] Existing token hooks and stable `data-purlin-id` counts are preserved.

## Technical Notes

Use existing design tokens and the `field-hint` / `provider-guide` patterns. Accent stays reserved for focus and the single committed CTA.

## Definition of Done

- [ ] Tests written first cover the acceptance criteria
- [ ] Code review and verification loop passed
- [ ] Code merged to main
