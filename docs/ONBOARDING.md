# Onboarding — first win, then trust

**Status:** process implemented as `renderer/onboarding.ts` + `OnboardingPanel.tsx`.
No modal, no route, no loading state, no stored step flags. Skippable and offline-safe.

## First win

Launch → first owned record: a titled issue saved locally and visible in My work.
Team variant: the same issue on a paired second device after sync.

## Flow (derived from records)

| Step | User action | Copy | Real record |
|---|---|---|---|
| 1 | Capture | "Press c, type what needs doing, then press Enter. You'll see it here right away." | issue |
| 2 | Assign | "Open the issue and set the assignee to you. My work will show it." | issue `assigneeId` |
| 3 | Decide | "Log a decision so you can see what changed and why." | decision |
| 4a Solo | Connect | "Register one agent. You approve every write it proposes." | presence |
| 4b Team | Join + sync | "Join your hub and sync. You'll see the same issue on your other device." | hub member + synced op |

`onboardingStatus(records, mode)` derives completion from actual records; there
is no flag that can drift from the workspace. Buttons are verb-first and copy
uses "you". `Skip setup` persists only `purlin.onboarding.dismissed` in renderer
storage — it never touches auth or blocks offline use.

## Trust signals in the first session

Shown in the onboarding panel with stable hooks:

- `trust-approval-boundary` — "Agents propose changes. Nothing is written until you approve it."
- `trust-local-folder` — "Your workspace is one local folder you can copy and back up."
- `trust-agent-access` — "Agents use scoped MCP tokens, never ambient access."

## Team entry

Settings → Team → "Connect your hub": paste the hub URL, then the relay token
the hub issued out of band. Copy: "Paste your hub URL and the token it issued.
Team mode relays through that hub — no sign-in, no device discovery, no live
co-editing." Actions: `Connect hub`, `Join with token`, then `Sync now` or
`Stay local`. No SSO, email invites, or discovery.

## Tests

`onboarding.test.ts` covers empty/out-of-order/complete/solo/team, exact copy,
and dismissal that persists only the dismiss flag. `OnboardingPanel.test.ts`
checks the panel renders only the next action, all trust hooks, and no loading
chrome. `app-contract.test.ts` and `zero-loading.test.ts` guard the shell.
