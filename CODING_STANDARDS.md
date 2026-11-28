# Coding standards — Purlin

These are the rules a change is reviewed against. They are deliberately
agent-observable: each has a command that fails when broken.

## Invariants (never weaken)

1. AI writes are proposals. An agent may not pass `confirm`; the MCP tool seam
   rejects it with `HUMAN_REQUIRED`.
2. Approvals, rule changes, reviews, elicitation answers and reverts are
   human-only. Enforce at the IPC seam and again in the DB command path.
3. Secrets never reach the renderer. Keys are encrypted in Main through async
   `safeStorage`, and cloud calls require explicit opt-in with an egress badge.
4. No spinners, skeletons or blocking loading views. The renderer renders real
   or safe-default state on frame 1.
5. The hub is a dumb relay. No SSO, discovery, email delivery or live
   co-editing; team identity is a display name, not an account.
6. Migrations are ordered, idempotent and checksummed. A mismatched replica is
   reported, not silently rewritten.

## Mechanical gates

| Rule | Command | Enforced by |
|---|---|---|
| A package imports only declared `@purlin/*` packages | `corepack pnpm lint` | `scripts/check-boundaries.mjs` |
| No new `any` type annotation | `corepack pnpm lint` | same script |
| Renderer CSP, no key-shaped strings, no `eval` | `corepack pnpm check:release` | `scripts/check-release.mjs` |
| No loading selectors in renderer source | `corepack pnpm check:release` | same script |
| Brand SVGs have no scripts or external refs | `corepack pnpm check:release` | same script |
| Fair-source SPDX documented | `corepack pnpm check:release` | same script |
| Types, tests and build | `corepack pnpm typecheck && corepack pnpm test && corepack pnpm build` | toolchain |

`check:release` runs `lint` first, so a release cannot pass with a broken
boundary. See [VERIFY](docs/VERIFY.md) for artifacts and known gaps.

## Style rules

- Use existing design tokens; do not introduce raw hex values in the renderer.
- One solid primary action per view. Accent is reserved for focus, selection
  and that one committed CTA.
- Prefer a deep module over a new layer. An interface with one implementation
  is a smell, not a foundation.
- Test at seams: the public boundary, not private internals. A test that only
  matches a source string is a lead, not evidence of behaviour.
- Write the failing test first, one vertical slice at a time.
