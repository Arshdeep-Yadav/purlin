# Persona gap review — 2026-11-28

Method: `ux-research-suite` persona + JTBD lens, with four profiles from
[`../personas/PERSONAS.md`](../personas/PERSONAS.md) plus the existing PM profile.
Each persona was run as an independent read-only agent against the real code.
**Confidence is medium/low**: these are repo-derived lenses, not interviews.
Every finding carries file:line evidence; single-persona findings are hypotheses,
cross-persona agreement is a stronger signal.

## Convergent findings

| Finding | Raised by | Status |
|---|---|---|
| Onboarding panel was inverted — new users never saw it | Ren | **fixed**: `!onboardingDismissed()` + regression test |
| LLM tool catalog could propose `approval.decide` with a hardcoded `local` actor | Kai | **fixed**: tool removed from tier 2 (19 tools) |
| `issue.claim` used blind `INSERT OR REPLACE`; two agents could hold one issue | Kai | **fixed**: pre-transaction guard + stale-replay guard + tests |
| Changes shows raw ids instead of human names | Dana | **fixed**: `actorLabel(row, members?)` resolves `displayName` |
| Inbox "Open" drops users at a generic view | Dana, Ren | **fixed**: pure selector maps items to queue hooks and focuses the row |
| Capture has no visible success signal | Ren | **fixed**: success toast only after `run()` succeeds |
| Mention copy is jargon ("Review requested by…") | Ren | **fixed**: "X mentioned you" + Reply via existing review path |
| Roster cannot answer "who owns what" | Dana | **fixed**: assigned non-completed "N open" for humans only |
| Zero-setup still starts at an auth decision | Sam | open (hypothesis; needs first-run sessions) |
| 20+ nav entries read as an admin surface to solo users | Sam | open (hypothesis) |
| Handoff requires registration form instead of one copy action | Sam, Kai | open (hypothesis) |

## Per-persona detail

### Sam — solo builder
- **First five minutes:** the offline promise lands, then `AuthView` gates the
  first capture (`App.tsx` auth gate). After skip, 20+ nav entries and two
  overlapping "waiting" surfaces (Inbox, Decision queue).
- **Gaps:** auth before first win; admin-surface density; handoff-as-form.
- **Already right:** `c` capture, the `C` recovery button in the empty stage.

### Dana — team lead
- **First week:** hub URL + token, manual sync, Inbox first, then Changes and
  My work. Pairing a second device requires a code from hub stderr with no
  in-app confirmation.
- **Gaps:** raw ids in Changes; Inbox deep-link dead-end; roster without
  ownership counts.
- **Already right:** actionable-only Inbox and reversible approvals.

### Kai — agent operator
- **Daily loop:** Agents → decision queue → approval-latency pill. Claims and
  approvals are the trust boundary.
- **Gaps:** duplicate claims; LLM self-approval path; two heartbeat clocks
  (90s presence vs 60s claim expiry).
- **Already right:** human-only `revert_approval` with before-image and
  compensating op.

### Ren — first-week teammate
- **First week:** lands on Issues, looks for the checklist and approval banner.
- **Gaps:** inverted onboarding flag (fixed), no save confirmation, jargon for
  mention replies.
- **Already right:** "Nothing here yet" with a real `C` button.

## Refusals (do not turn these into "gaps")

SSO/LAN discovery, realtime co-editing, generic AI chat, autonomous writes,
fake human presence, notification-driven writes. These were rejected by users
and personas alike and remain non-goals.

## Research needed to raise confidence

1. 5 first-run sessions with a fresh `PURLIN_WORKSPACE`: does the auth gate
   prevent a first issue, and does the fixed onboarding flag move time-to-first-record?
2. Two-replica + hub week: can a lead still name the human who changed a field
   after three intervening edits?
3. 3–6 agent operator sessions: do operators notice when an LLM-authored
   approval card records "local" as approver? (The tool is now removed; verify
   no residual path.)

**Closure:** all eight fixed rows verified by targeted RED→GREEN tests and the
full suite (409 tests / 60 files, all gates green). The three open Sam rows
remain hypotheses pending real first-run sessions; they were not changed
because the auth and navigation changes are material and need user evidence.
