# Story: Make the trust boundary visible where the decision happens

**ID:** alpha-hardening-2
**Epic:** alpha-hardening
**Sprint:** 1
**Status:** review
**Points:** 3

## Context

The design reviewer found the approval row showed `field: value` beside two near-identical buttons, while the invariant lived only in dismissible onboarding.

## Acceptance Criteria

- [x] Each approval row shows a before-to-after diff and the words "nothing written yet".
- [x] The empty Decision queue states the invariant.
- [x] Approve is the single primary action after the diff.
- [x] Existing token hooks and stable `data-purlin-id` counts are preserved.

## Technical Notes

**Evidence:** `patchDiff` is a tested pure helper; the queue row shows current versus proposed values, Approve is the one solid primary in that view, and the empty queue states the invariant. The primary-CTA guard was revised from a global count of one to at most one per view, since Issues and Queue are never visible together. 516 tests / 73 files green.

## Definition of Done

- [x] Tests written first cover the acceptance criteria
- [x] Code review and verification loop passed
- [ ] Code merged to main
