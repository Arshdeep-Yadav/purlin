# Tool reference

All tools are provided by the `purlin` MCP server. Errors return
`{ isError: true, code, message, field? }`.

## Read

### `workspace_brief`

No arguments. Returns:

```jsonc
{
  "workspace": { "name": "Acme", "memberCount": 4 },
  "cycle": { "name": "Cycle 14", "endsAt": "2026-12-01", "scopeChanges": 2 },
  "myIssues": [{ "identifier": "PUR-142", "title": "...", "state": "In Progress" }],
  "decisions": [{ "id": "dec_07", "title": "...", "status": "accepted" }],
  "risks": [{ "id": "risk_02", "title": "...", "severity": "high" }],
  "sync": { "pending": 0, "conflicts": 1 }
}
```

Call this first, every session.

### `list_issues`

```jsonc
{
  "project": "proj_01",        // optional
  "state": "started",          // category or state name
  "assignee": "me",            // "me" | user id
  "cycle": "current",          // "current" | "next" | id
  "labels": ["billing"],
  "text": "webhook",
  "order": "updated_at desc",
  "limit": 25,                 // max 100
  "cursor": "..."              // from previous page
}
```

Returns `{ issues: [...], nextCursor }`. Summaries only — call `get_issue` for
detail.

### `get_issue`

`{ id: "PUR-142", include?: ["comments","relations","activity","artifacts"] }`

Returns the issue, acceptance criteria (parsed from the description's
`## Acceptance criteria` section if present), relations, artifacts, and linked
decisions.

### `search`

`{ query: "retry policy", types?: ["issue","doc","comment","board"], limit?: 20 }`

Returns ranked results with `entityType`, `entityId`, `title`, `snippet`,
`updatedAt`. Citations in AI answers must come from this shape.

### `list_projects`

`{ include?: ["modules","cycles","states"] }`

Returns teams, projects, modules, cycles, and **state ids/names/categories**.
Use this before setting a state.

### `read_board`

`{ id: "wb_01", include?: ["frames","text","thumbnail"] }`

Returns frame ids, names, order, element counts, and extracted text. Raw scene
JSON is not returned by default; `include: ["scene"]` is available for
programmatic editing but is large.

### `get_decision`

`{ id: "dec_07" }` → title, context, decision, alternatives, status, linked
issues, `externalRef` (Cairn id, if mirrored).

### `sync_status`

No arguments. Returns pending op count, last sync per peer, and unresolved
conflicts. Use when the user reports missing data.

## Write

### `create_issue` (propose)

```jsonc
{
  "title": "Retry failed billing webhooks",
  "description": "...",
  "project": "proj_01",
  "state": "backlog",
  "priority": 2,
  "assignee": "me",
  "labels": ["billing"],
  "parent": "PUR-98",
  "confirm": false
}
```

Returns `{ proposal: { ...fields, diff } }` and writes nothing. Show the
proposal to the human; the write happens only when a human approves it in the
Decision queue or a Guide proposal card. An agent passing `confirm: true` gets
`HUMAN_REQUIRED` — agents cannot confirm their own proposals.

### `update_issue` (propose)

`{ id, patch: { state?, priority?, assignee?, title?, description?, labels? }, confirm? }`

Returns a field-level diff. `identifier` is immutable; attempting to change it is
an error.

### `add_comment` (write)

`{ issue, body, parent? }` — append-only, attributed to the agent session.
Markdown allowed; raw HTML is stripped.

### `link_entities` (write)

`{ source, target, type }` where type is one of `blocks`, `blocked_by`,
`relates_to`, `duplicates`, `implements`, `supersedes`.

### `log_decision` (write)

`{ title, context, decision, alternatives[], issue?, supersedes? }`

Creates a decision record and links it to the issue. If Cairn is configured,
mirrors it via `memory_write` and stores the Cairn id as `externalRef`.

### `create_doc` (propose)

`{ title, body, project?, confirm? }` — Markdown body. Returns a proposal with a
rendered preview reference.

### `create_frame` (propose)

```jsonc
{
  "board": "wb_01",
  "name": "Retry flow",
  "elements": [ /* Excalidraw element skeletons */ ],
  "confirm": false
}
```

Returns a preview. Elements are validated against Excalidraw's schema; invalid
elements are rejected individually, not silently dropped.

## Not available

No `delete_*`, no `run_*`, no `read_file`, no `fetch_url`, no token minting, no
device pairing, no export. Those are human-only actions in the app.

## Scopes

| Scope | Grants |
|---|---|
| `read` | All read tools |
| `write:issues` | `create_issue`, `update_issue`, `add_comment`, `link_entities` |
| `write:docs` | `create_doc`, `log_decision` |
| `write:boards` | `create_frame` |
| `admin` | Not issued to agents |

A tool call without its scope returns `403 insufficient_scope`. The schema does
not imply permission.
