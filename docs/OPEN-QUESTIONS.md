# Open questions (retained)

Original numbered list from the first planning pass. Status column reflects the
current package. If you say **"defaults"**, M0 starts without another round.

## Blocking for M0

| # | Question | Default / current status | Impact |
|---|---|---|---|
| Q1 | Is the name Purlin? | **RESOLVED: Purlin.** `prolin` retired (supplement misspelling, unsearchable). One-file rename later. | package names, binary, MCP id, skill id |
| Q2 | Reference platform? | Windows 11 + macOS arm64 first, Linux AppImage second. | CI matrix, signing, QA |
| Q3 | Cloud AI in v1? | **RESOLVED: yes, off by default**, opt-in per workspace, permanent egress badge; local-only supported; no silent fallback. | adapters, consent UI, threats |
| Q4 | Hub shipping form? | Desktop toggle ("Start team hub") + headless `purlin hub` binary. | packaging two entry points |
| Q5 | Docs editor? | **REVISED: cut in v1.** Decisions, Markdown, board-frame text and attachments carry rationale; a second content surface would collide with the deliberately excluded realtime doc collaboration. Tiptap evaluation retired. | ~4d saved |

## Non-blocking

| # | Question | Default |
|---|---|---|
| Q6 | Team size ceiling | 8 members, 10 concurrent devices |
| Q7 | Cairn location | sibling `.cairn/`, configured in `purlin.config.json`, optional |
| Q8 | Local model target | Ollama at `127.0.0.1:11434`; draft model + `nomic-embed-text`; LM Studio via OpenAI-compatible endpoint. Require `>=0.40.0`, capability-detect (current 0.40.18) |
| Q9 | Presentation on Linux/Wayland | second window on same display; true second-display marked unreliable; audience-window fallback |
| Q10 | License and pricing | **SUPERSEDED by [08-OPENSOURCE-POLICY](08-OPENSOURCE-POLICY.md)**: directory-level Apache-2.0 / MIT / `FSL-1.1-ALv2`. If a license check is needed, use an offline signed license file to preserve zero-network launch |
| Q11 | Telemetry | off, no SDK, opt-in crash reports with payload preview |
| Q12 | AI write access | proposal-only in v1; autonomous writes are v2 |

## Assumptions made (correct if wrong)

1. Primarily self-first, team mode as a credible second act — not venture SaaS.
2. "Premium" means restrained and fast, not decorative.
3. Whiteboard is a core surface with its own route, persistence, presentation.
4. MCP is a product feature, not an afterthought.
5. Docs are contracts with IDs so an agent can build from them.
6. No cloud account, no telemetry, no mandatory network at any point.

## Next actions

1. M0 spikes are complete; v1 slices and the 2026-11 team/agentic gap work are
   shipped. See [`PRODUCT-STATUS.md`](PRODUCT-STATUS.md) for the live ledger.
2. Only operational items remain: real browser QA, numeric coverage, code
   signing with a real certificate.
3. Freeze `packages/core` types from the PRD requirement IDs.
4. Start M1 with TDD on `IssueStore` and `CommandBus`.
5. Re-read [03-ARCHITECTURE](03-ARCHITECTURE-AND-CODEBASE.md) §2–§10 before the
   first test — those seams are the contract.
