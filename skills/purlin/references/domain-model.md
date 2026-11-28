# Purlin domain model

Short, because agents get this wrong in predictable ways.

## Entities

| Entity | What it is | What it is not |
|---|---|---|
| Workspace | One SQLite file + attachments. The unit of backup and sync | A company or an org |
| Team | Owns issue numbering (`PUR-142`), states, cycles | A project |
| Project | A body of work with a start and target date | A folder |
| Module | A milestone-sized slice inside a team, spanning projects | A project |
| Cycle | A time box (usually 1–2 weeks) with a start and end | A sprint board |
| Issue | The unit of work, with a stable identifier | A document |
| Doc | Long-form writing, nestable, linkable | An issue description |
| Board | An Excalidraw scene; frames are slides | A file on disk you manage |
| Decision | A recorded choice with context and rejected alternatives | A comment |
| View | A saved filter/group/sort over issues | A page |

## States

States belong to a **team** and have a category, not a fixed name:

`backlog → unstarted → started → completed | canceled`

The name is user-editable ("In Review", "Blocked", "Shipped"). The **category**
is what drives behavior: entering `started` sets `started_at`, entering
`completed` or `canceled` sets the corresponding timestamp.

Never assume "Done" exists. Call `list_projects` (which includes team states) and
use a real state id.

## Priority

`0 none · 1 urgent · 2 high · 3 medium · 4 low`

Lower number = higher priority. This trips up agents constantly. `priority: 1`
is urgent.

## Relations

| Type | Meaning | Inverse |
|---|---|---|
| `blocks` | Source prevents target from progressing | `blocked_by` |
| `relates_to` | Soft association | `relates_to` |
| `duplicates` | Source duplicates target | `duplicates` |
| `implements` | Source implements target (a spec or module) | — |
| `supersedes` | Source replaces target | — |

`implements`, `blocks`, `supersedes`, `depends_on`, `contradicts`, and `answers`
are shared with Cairn's graph vocabulary. Same name, same meaning.

## Identifiers

- `PUR-142` — stable, human-facing, never reused.
- ULIDs (`01J8…`) — internal, used by tools when precision matters.
- Both are accepted by `get_issue`.

## Cycle semantics

- An issue belongs to at most one cycle.
- Incomplete issues at cycle end are **rolled over** to the next cycle only if
  the team enabled auto-rollover; otherwise they return to the backlog.
- Moving an issue into a completed cycle is allowed but flagged as scope change.

## Project vs module, in one sentence

A project is what you are building; a module is a checkpoint inside it. If you
are unsure, it is a project.

## Sensitivity

Every entity has a sensitivity class (`S0`–`S3`, see the LLM security policy).
S2 content may only go to a cloud model with per-workspace consent. S3 never
leaves the machine. If you are about to send entity content to a provider, check
the class first.
