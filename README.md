<p align="center">
  <img src="assets/brand/purlin-lockup-horizontal.svg" alt="Purlin" width="360">
</p>

# Purlin

> Hold the roof up.

**Purlin is an offline-first product workspace.** Issues, cycles, decisions, and
boards that present — kept in one folder on your disk. Coding agents work inside
the same plan over MCP, but every write they propose waits for a human to approve
it.

**Alpha `v0.1.0-alpha.1`, shipped on `main`.** Windows installer included in
`release/`; not publicly launched and not production-signed. Agents, team sync
and AI are still in development and show an in-app notice.
[What's in the alpha →](docs/releases/ALPHA.md)

---

## The bet

Most planning tools want a hosted account and a network round trip. Most coding
agents want to write straight into your repo. Purlin takes the opposite bet:

- **Your workspace is a folder.** `purlin.db` plus `blobs/` and `backups/`.
  Cable pulled, everything still works. No account, no server, no signup for solo.
- **Agents propose, humans decide.** An agent can read the plan and propose a
  change, but only a human can approve it. Approvals are attributed, carry a
  before-image, and can be reverted across replicas.
- **Team mode is opt-in.** Point the app at a hub URL you control and pair with a
  one-time code. No discovery, no SSO, no live co-editing.

The approval boundary in one picture:

```text
 coding agent ──propose──▶ proposal card ──human approve──▶ write applied
                                │                              │
                           risk + diff                   before-image
                                                               │
        replicas ◀────HLC / outbox──── compensating op ◀──── revert
```

An agent cannot approve its own work, change workspace rules, or revert an
approval. Those commands are rejected at the IPC seam and again in the database
command path.

---

## Get started

Solo mode needs zero setup. `pnpm` comes from `corepack` — no global install.

```sh
corepack pnpm install
corepack pnpm dev          # Electron dev window
```

To run a built app against a throwaway workspace:

```powershell
$env:PURLIN_WORKSPACE = "$env:TEMP\purlin-dev"
& apps\desktop\node_modules\electron\dist\electron.exe apps\desktop\out\main\index.js
```

Verify a checkout with:

```sh
corepack pnpm test         # 549 tests / 82 files
corepack pnpm typecheck
corepack pnpm build
corepack pnpm check:release
```

### Install on Windows

Download `release/Purlin Setup 0.1.0-alpha.1.exe` and run it. It installs a
per-user app with an uninstaller — no admin rights or runtime install needed.
The installer is **unsigned**, so Windows SmartScreen will ask you to confirm
"More info → Run anyway". To install silently for testing:

```powershell
& "Purlin Setup 0.1.0-alpha.1.exe" /S /D=C:\Path\Without\Spaces
```

Set `PURLIN_WORKSPACE` to choose the workspace folder; otherwise the app uses
its default local folder.

First run shows a skippable checklist that derives from real records and explains
the approval boundary, the local folder, and scoped tokens — see
[onboarding](docs/ONBOARDING.md).

---

## What's inside

### Plan the work
Issues with dates, labels, estimates, assignees, sub-issues, and typed relations.
Kanban board, Timeline with drag scheduling, named cycles, triage intake, and a
ranked **Inbox** that shows only what needs a human. **My work** pins your open
issues; Ctrl/⌘-K is a command launcher over views and bounded actions.

### Draw and present
An Excalidraw whiteboard (pinned to `0.18.1`) where frames become ordered slides.
Presenter view with timer, speaker notes, and arrow-key navigation; audience
window; step reveals; PDF and PPTX export. Deck drafts are review-before-save.

### Hand work to agents
An MCP server over stdio and stateless HTTP with a bounded, scoped-token tool
catalog. Agents take atomic claims with a liveness clock, write handoff packets,
log typed activity and plans, and route questions to the human decision queue.
A roster shows presence and heartbeat age; agent memory and versioned guidance
stay proposals until a human accepts them.

### Integrate (opt-in)
Settings → Integrations configures mail (SMTP), a chat webhook, GitHub and a
transcription endpoint. Credentials stay in the OS keychain, every call runs in
Main, and a cloud call shows the egress badge. Meetings gain structured notes,
Whisper Flow dictation import, local transcription and buttons to send notes or
create a GitHub issue — all human-triggered. See [integrations](docs/INTEGRATIONS.md).

### Chat (end-to-end encrypted)
The **Chat** view sends 1:1 messages and broadcasts through the hub as
ciphertext only. Each device has an X25519 key pair with a private key sealed in
the OS keychain; you compare short fingerprints out of band before trusting a
device. Messages use per-message ephemeral keys and AES-256-GCM; broadcasts
wrap one room key per verified recipient. See [E2EE chat](docs/E2EE-CHAT.md) for
the guarantees and the limits — it is not the Signal protocol.

### Work with a team (optional)
A headless hub at an explicit URL relays ops with one-time pairing codes and
scoped device tokens. Conflicts surface with both values and apply a real HLC
resolution; connected devices can be listed and revoked. `@mention` in a comment
routes a review request to that teammate's Inbox. The hub is a dumb relay — it
does not own authority.

### AI on your terms
Local providers (Ollama / LM Studio) by default, plus BYOK and custom
OpenAI-compatible endpoints. Sensitivity classification, host allowlists,
redaction, and fenced untrusted context all run in Main. Keys never reach the
renderer. Cloud use needs explicit opt-in and shows an egress badge. Every AI
write is a proposal card with a field-level diff — see
[custom providers](docs/CUSTOM-PROVIDERS.md).

---

## How it's put together

```text
apps/desktop/   Electron shell, renderer, IPC boundary, first-run, presenter
apps/hub/       optional relay: pairing, push/pull, presence, audit
packages/core/  types, ULID + HLC, pure command reducer
packages/db/    SQLite WAL, migrations, outbox, approvals, FTS5, backup
packages/ai/    provider adapters, policy gate, redaction
packages/mcp/   tool catalog, scoped tokens, human gates, work context
packages/sync/  offline identifier renumbering, conflicts, convergence
skills/         cross-client agentskills.io bundles
```

The desktop DB uses built-in `node:sqlite` through a small adapter — no native
module, no `electron-rebuild`, no Visual Studio requirement. The hub uses plain
`better-sqlite3`. Reads and writes are local; the renderer gets a synchronous
bootstrap snapshot on frame 1, so there are no spinners or skeletons.

Architecture and security detail:
[zero-latency design](docs/01-ZERO-LATENCY-ARCHITECTURE.md) ·
[architecture](docs/03-ARCHITECTURE-AND-CODEBASE.md) ·
[database](docs/04-DATABASE-DESIGN-AND-SECURITY.md) ·
[AI governance](docs/05-SECURITY-AND-AI-GOVERNANCE.md).

---

## What it deliberately doesn't do

These are boundaries, not missing tickets:

- No hosted service and no account required for solo use.
- No generic AI chat and no autonomous writes — agents propose, humans approve.
- No LAN discovery, SSO, or realtime co-editing.
- No telemetry, analytics SDK, or keys in the webview.
- No loading screens, blocking spinners, or skeleton flashers.

---

## Alpha limits

Be honest about what this release is:

- Installers are **unsigned** — a real certificate is still needed.
- No app CI workflow and no real E2E browser run. This Electron build does not
  expose `--remote-debugging-port`, so UI verification used source-contract and
  unit tests. Numeric coverage is unmeasured.
- No telemetry, so production failures are reported by users, not by the app.
- `sandbox: false` is required by the ESM preload; re-evaluate before public
  distribution.
- **Agents, team sync and AI are still in development.** The app shows a quiet
  in-product notice on each of those surfaces. They work, but expect rough
  edges — no SSO or discovery for teams, and no autonomous AI writes.
- No measured usage, retention, or revenue. Treat this as a private
  design-partner alpha. [Production audit and founder review](docs/releases/ALPHA.md).

---

## Documentation

| Document | Answers |
|---|---|
| [Product status](docs/PRODUCT-STATUS.md) | Canonical slice ledger — what shipped, what's open |
| [Alpha notes](docs/releases/ALPHA.md) | Release contents, limits, design-partner ask |
| [TDD evidence](docs/TDD-EVIDENCE.md) | RED/GREEN evidence per slice |
| [PRD](docs/02-PRD.md) | Personas, JTBD, MoSCoW, release gates |
| [Brand & design language](docs/00-BRAND-AND-DESIGN-LANGUAGE.md) | Mark, tokens, type, motion |
| [Design system](docs/DESIGN-SYSTEM.md) | App-shell visual contract |
| [Onboarding](docs/ONBOARDING.md) | First-run flow and trust signals |
| [Custom providers](docs/CUSTOM-PROVIDERS.md) | Provider contract and security rules |
| [Agent skills](skills/purlin/SKILL.md) · [board skill](skills/purlin-board/SKILL.md) | Cross-client skill bundles |
| [ADRs](docs/ADRS.md) · [open questions](docs/OPEN-QUESTIONS.md) | Decisions and unresolved choices |
| [Research](docs/research/2026-11-COMPETITIVE-TEAM-GAP.md) · [verification](docs/research/2026-11-VERIFICATION.md) | Primary-source findings |
| [Privacy](docs/07-PRIVACY-POLICY.md) · [licensing](docs/08-OPENSOURCE-POLICY.md) | Data map, GDPR/DPDP, SPDX policy |

---

## License

Mixed by directory, deliberately:

- `packages/core`, `packages/mcp`, `packages/db` — **Apache-2.0**
- `skills/*`, `packages/ui` — **MIT**
- `apps/desktop`, `apps/hub` — **FSL-1.1-ALv2**, source-available and converting
  to Apache-2.0 two years after each release

The whole repository is not "open source" in one license. Details in the
[open-source policy](docs/08-OPENSOURCE-POLICY.md).
