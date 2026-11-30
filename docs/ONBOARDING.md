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
| 4a Solo | Connect | "Have an agent claim an issue. You approve every write it proposes." | persisted claim |
| 4b Team | Join + sync | "Join your hub and sync. You’ll see the same issue on your other device." | stored hub token + successful sync timestamp |

Completion is strict: assignment must be to this workspace's local member; an
agent counts only through a persisted claim, not a presence row; hub join means a
stored pairing token, not merely another member record; sync means at least one
successful `Sync now`.

`onboardingStatus(records, mode)` derives completion from actual records; there
is no flag that can drift from the workspace. Buttons are verb-first and copy
uses "you". `Skip setup` persists only `purlin.onboarding.dismissed` in renderer
storage — it never touches auth or blocks offline use.

## Connect an LLM

Settings → Providers is the entry point. Copy in the panel is deliberately concrete:

1. **Local (default).** Install Ollama, run `ollama pull llama3.2`, then add a
   custom provider: kind `local`, base URL `http://127.0.0.1:11434/v1`, model
   `llama3.2`. LM Studio uses `http://localhost:1234/v1`.
2. **Cloud (opt-in).** Save a key on a cloud provider, then tick "Allow opt-in
   cloud providers". The egress badge shows while a call is active. Local-only
   mode blocks every cloud call.
3. **Use it.** Open Guide → Manage with LLM. The model picks from a bounded tool
   catalog and every write arrives as a proposal you approve. Nothing lands
   without that approval.

A local provider that is not running simply cannot answer; the panel says
"Local · start the provider to use it" rather than implying it is live.

## Connect integrations

Settings → Integrations has four opt-in cards: mail (SMTP 465), chat webhook,
GitHub (base URL, owner, repo, token) and meeting transcription. Credentials go
into the OS keychain and cloud calls show the egress badge. In Meetings, add
notes, import Whisper Flow dictation, transcribe a local audio file, or press
Send by mail / Post to chat / Create GitHub issue. See
[integrations](INTEGRATIONS.md).

## Connect a coding agent

The MCP server speaks stdio and stateless HTTP. Point your agent at the workspace
folder — no token is needed for stdio (the local OS user is the trust boundary):

```json
{
  "mcpServers": {
    "purlin": {
      "command": "node",
      "args": [
        "<repo>/packages/mcp/dist/cli.js",
        "stdio",
        "--workspace",
        "<path to your purlin workspace>"
      ]
    }
  }
}
```

For HTTP, mint a scoped token and pass it as a bearer credential:

```sh
purlin-mcp token --name codex --scopes read,write:issues --workspace <workspace>
purlin-mcp http --port 7421 --workspace <workspace>
```

Agents propose; a human decides in the Decision queue. See
[custom providers](CUSTOM-PROVIDERS.md) and the [skill bundle](../skills/purlin/SKILL.md).

## Trust signals in the first session

Shown in the onboarding panel with stable hooks:

- `trust-approval-boundary` — "Agents propose changes. Nothing is written until you approve it."
- `trust-local-folder` — "Your workspace is one local folder you can copy and back up."
- `trust-agent-access` — "Agents use scoped MCP tokens, never ambient access."

## Team entry

Settings → Team hub → "Connect to team": enter the hub URL, the six-digit code
the hub owner gave you, and **your name or email**. The identity is shown to
teammates in the connected-devices list so they know who joined; it is not an
account or a sign-in, and no email is sent. The device token is saved
automatically on a successful connection — there is no separate token field to
copy. Copy: "Ask the hub owner for a six-digit code. Your name or email is shown
to teammates so they know who joined — it is not a sign-in."

No SSO, email invites, discovery or live co-editing. The hub remains a dumb
relay; approvals stay human-only.

## Tests

`onboarding.test.ts` covers empty/out-of-order/complete/solo/team, exact copy,
and dismissal that persists only the dismiss flag. `OnboardingPanel.test.ts`
checks the panel renders only the next action, all trust hooks, and no loading
chrome. `app-contract.test.ts` and `zero-loading.test.ts` guard the shell.
