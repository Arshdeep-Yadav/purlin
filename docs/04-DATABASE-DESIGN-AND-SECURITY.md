# 04 — Database design, rules, and security

**Status: DECIDED.** Owner: Data Engineering.
Engine: SQLite 3.45+ via `better-sqlite3@13.2.0`, WAL, hand-written
parameterized SQL (no ORM). `node:sqlite` evaluated in ADR-015.

Five schema flaws fixed here versus the initial draft:

1. **First-class `decisions` table** — matches `get_decision`/`log_decision`,
   mirrors cleanly to Cairn.
2. **Decoupled `blobs` + `entity_attachments`** — bytes stored once per
   workspace while one file attaches to multiple issues/docs/boards/comments/
   decisions.
3. **Offline-safe identifiers** — `issue_aliases` + deterministic HLC remapping
   keeps `PUR-142` stable forever without tripping `UNIQUE`.
4. **No dual source of truth in v1** — `ydoc_snapshot` dropped from `documents`
   and `whiteboards`; `body_md` / `scene_json` are sole authorities. Yjs arrives
   in the P3 migration.
5. **Monotonic `teams.next_number`** — never recycled, so renumbering after a
   collision cannot reuse an old ID.

---

## 1. Offline issue-numbering and collision resolution

Immutable ULID is the true PK; `number` is a human-facing label.

1. Offline creates assign `MAX(number)+1` locally → clean `PUR-143` immediately.
2. On merge, if two ULIDs claim `(team_id, number=143)`:
   - earlier HLC wins (tie-break lexicographically by `device_id`);
   - later issue is renumbered to `MAX(number)+1` (`PUR-144`);
   - immutable redirect in `issue_aliases(alias_identifier, issue_id, origin_device_id)`;
   - activity entry + a subtle badge on the renumbered ticket.
3. Optional **hash-suffix mode** (`PUR-a1b2`, inspired by Beads) for multi-agent
   offline Git branches; `workspaces.id_mode` selects `sequential|hash`.

---

## 2. Production DDL (`packages/db/migrations/0001_init.sql`)

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;
PRAGMA user_version = 1;

-- IDENTITY & STRUCTURE
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  id_mode TEXT NOT NULL DEFAULT 'sequential' CHECK (id_mode IN ('sequential','hash')),
  created_at INTEGER NOT NULL, schema_version INTEGER NOT NULL DEFAULT 1,
  settings_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(settings_json))
);
CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('macos','windows','linux','hub','cli')),
  public_key TEXT NOT NULL,              -- Ed25519 base64url
  is_hub INTEGER NOT NULL DEFAULT 0 CHECK (is_hub IN (0,1)),
  created_at INTEGER NOT NULL, last_seen_at INTEGER, revoked_at INTEGER
);
CREATE TABLE users (
  id TEXT PRIMARY KEY, display_name TEXT NOT NULL, email TEXT,
  avatar_color TEXT NOT NULL DEFAULT '#6E6E77',
  is_local INTEGER NOT NULL DEFAULT 1 CHECK (is_local IN (0,1)),
  created_at INTEGER NOT NULL
);
CREATE TABLE workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','member','viewer','agent')),
  joined_at INTEGER NOT NULL, PRIMARY KEY (workspace_id,user_id)
);
CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  key TEXT NOT NULL, name TEXT NOT NULL,
  next_number INTEGER NOT NULL DEFAULT 1,  -- monotonic, never recycled
  created_at INTEGER NOT NULL, archived_at INTEGER,
  UNIQUE (workspace_id,key)
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL, summary TEXT,
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned','in_progress','paused','completed','canceled')),
  lead_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  sort_order TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  archived_at INTEGER
);
CREATE TABLE states (
  id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('backlog','unstarted','started','completed','canceled')),
  color TEXT NOT NULL, position REAL NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  UNIQUE (team_id,name)
);
CREATE TABLE cycles (
  id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL, number INTEGER NOT NULL,
  starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','active','completed')),
  created_at INTEGER NOT NULL,
  UNIQUE (team_id,number), CHECK (ends_at > starts_at)
);
CREATE TABLE modules (
  id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL, description TEXT,
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned','in_progress','paused','completed','canceled')),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE labels (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL, color TEXT NOT NULL, created_at INTEGER NOT NULL,
  UNIQUE (workspace_id,name)
);

-- ISSUES, ALIASES, RELATIONS, DECISIONS
CREATE TABLE issues (
  id TEXT PRIMARY KEY,                              -- immutable ULID
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  number INTEGER,                                   -- NULL in hash id_mode
  identifier TEXT NOT NULL,                         -- 'PUR-142' | 'PUR-a1b2'
  title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  state_id TEXT NOT NULL REFERENCES states(id),
  priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 4),
  assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  creator_id TEXT NOT NULL REFERENCES users(id),
  cycle_id TEXT REFERENCES cycles(id) ON DELETE SET NULL,
  module_id TEXT REFERENCES modules(id) ON DELETE SET NULL,
  parent_id TEXT REFERENCES issues(id) ON DELETE SET NULL,
  estimate REAL, due_date TEXT, sort_order TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata_json)),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  started_at INTEGER, completed_at INTEGER, canceled_at INTEGER,
  archived_at INTEGER, deleted_at INTEGER,
  UNIQUE (workspace_id,identifier),                -- no UNIQUE(team_id,number): collisions are legal pre-merge
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX idx_issues_board ON issues(team_id,state_id,sort_order) WHERE deleted_at IS NULL;
CREATE INDEX idx_issues_assignee ON issues(assignee_id,updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_issues_project ON issues(project_id,sort_order) WHERE deleted_at IS NULL;
CREATE INDEX idx_issues_updated ON issues(workspace_id,updated_at DESC);

CREATE TABLE issue_aliases (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  alias_identifier TEXT NOT NULL,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  origin_device_id TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id,alias_identifier,origin_device_id)
);
CREATE TABLE issue_labels (
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  label_id TEXT NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
  PRIMARY KEY (issue_id,label_id)
);
CREATE TABLE issue_relations (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'blocks','blocked_by','relates_to','duplicates','implements','supersedes','discovered_from'
  )),
  created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL,
  UNIQUE (source_id,target_id,type), CHECK (source_id <> target_id)
);
CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  author_type TEXT NOT NULL DEFAULT 'user' CHECK (author_type IN ('user','agent')),
  author_id TEXT NOT NULL, session_id TEXT,
  parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
  body TEXT NOT NULL, created_at INTEGER NOT NULL,
  edited_at INTEGER, resolved_at INTEGER, deleted_at INTEGER
);
CREATE TABLE decisions (
  id TEXT PRIMARY KEY,                              -- ULID; purlin:<id> externally
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL, context_md TEXT NOT NULL, decision_md TEXT NOT NULL,
  alternatives_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(alternatives_json)),
  status TEXT NOT NULL DEFAULT 'accepted'
    CHECK (status IN ('proposed','accepted','superseded','deprecated')),
  superseded_by TEXT REFERENCES decisions(id) ON DELETE SET NULL,
  external_ref TEXT,                                -- e.g. cairn:note_abc
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user','agent')),
  actor_id TEXT NOT NULL, session_id TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
);
CREATE INDEX idx_decisions_ws ON decisions(workspace_id,status,updated_at DESC) WHERE deleted_at IS NULL;
CREATE TABLE decision_links (
  decision_id TEXT NOT NULL REFERENCES decisions(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('issue','document','whiteboard')),
  entity_id TEXT NOT NULL,
  PRIMARY KEY (decision_id,entity_type,entity_id)
);

-- DOCS, BOARDS, PRESENTATIONS, DECOUPLED BLOBS
CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'Untitled',
  body_md TEXT NOT NULL DEFAULT '',                 -- sole canonical store in v1
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  archived_at INTEGER, deleted_at INTEGER
);
CREATE TABLE whiteboards (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'Untitled board',
  scene_json TEXT NOT NULL DEFAULT '{"type":"excalidraw","version":2,"elements":[],"appState":{}}'
    CHECK (json_valid(scene_json)),                 -- sole canonical store in v1
  thumbnail BLOB,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  archived_at INTEGER, deleted_at INTEGER
);
CREATE TABLE presentations (
  id TEXT PRIMARY KEY,
  whiteboard_id TEXT NOT NULL REFERENCES whiteboards(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  slides_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(slides_json)),
  theme TEXT NOT NULL DEFAULT 'ink' CHECK (theme IN ('paper','ink')),
  notes_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(notes_json)),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE blobs (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id,sha256)
);
CREATE TABLE entity_attachments (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('issue','document','whiteboard','comment','decision')),
  entity_id TEXT NOT NULL, sha256 TEXT NOT NULL,
  filename TEXT NOT NULL,                           -- display only, never an OS path
  created_at INTEGER NOT NULL,
  FOREIGN KEY (workspace_id,sha256) REFERENCES blobs(workspace_id,sha256) ON DELETE RESTRICT
);
CREATE INDEX idx_ent_attach ON entity_attachments(entity_type,entity_id);

-- VIEWS, SEARCH, SYNC, AI, ACCESS
CREATE TABLE saved_views (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('list','board')),
  filters_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(filters_json)),
  group_by TEXT, sort_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(sort_json)),
  is_shared INTEGER NOT NULL DEFAULT 0 CHECK (is_shared IN (0,1)),
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0,1)),
  sort_order TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE VIRTUAL TABLE search_index USING fts5(
  title, body, entity_type UNINDEXED, entity_id UNINDEXED, workspace_id UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user','agent','system')),
  actor_id TEXT NOT NULL, session_id TEXT,
  entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, verb TEXT NOT NULL,
  data_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data_json)),
  created_at INTEGER NOT NULL
);
CREATE TABLE op_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, op_id TEXT NOT NULL UNIQUE,
  device_id TEXT NOT NULL, hlc TEXT NOT NULL,
  entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, kind TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  schema_ver INTEGER NOT NULL, hub_seq INTEGER, created_at INTEGER NOT NULL
);
CREATE INDEX idx_oplog_hlc ON op_log(hlc);
CREATE INDEX idx_oplog_hub ON op_log(hub_seq) WHERE hub_seq IS NOT NULL;
CREATE TABLE outbox (
  op_id TEXT PRIMARY KEY REFERENCES op_log(op_id) ON DELETE CASCADE,
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER NOT NULL,
  last_error TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE conflicts (
  id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL,
  field TEXT NOT NULL, local_value TEXT, remote_value TEXT,
  local_hlc TEXT NOT NULL, remote_hlc TEXT NOT NULL, device_id TEXT NOT NULL,
  created_at INTEGER NOT NULL, resolved_at INTEGER,
  resolution TEXT CHECK (resolution IN ('local','remote','merged'))
);
CREATE TABLE mcp_tokens (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL, prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,                  -- SHA-256 of 32-byte token
  scopes_json TEXT NOT NULL CHECK (json_valid(scopes_json)),
  created_at INTEGER NOT NULL, last_used_at INTEGER, expires_at INTEGER, revoked_at INTEGER
);
CREATE TABLE audit_events (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
  actor_type TEXT NOT NULL, actor_id TEXT NOT NULL, action TEXT NOT NULL,
  target TEXT, result TEXT NOT NULL CHECK (result IN ('allow','deny','error')),
  at INTEGER NOT NULL
);
CREATE TABLE settings (
  key TEXT PRIMARY KEY, value_json TEXT NOT NULL CHECK (json_valid(value_json)),
  updated_at INTEGER NOT NULL
);
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL, checksum TEXT NOT NULL
);
```

---

## 3. Invariants and security rules

- **R-DB-1 Atomic:** entity rows + `activities` + `search_index` + `op_log` +
  `outbox` in one `BEGIN IMMEDIATE`.
- **R-DB-2 No injection:** parameterized statements only; ESLint bans template
  literals inside SQL helpers; filter DSL compiles to `?` params.
- **R-DB-3 Permissions/integrity:** workspace dir `0700`, `purlin.db` `0600`;
  `quick_check` at startup, `integrity_check` before backup; tampered
  `schema_migrations.checksum` refuses startup and offers restore.
- **R-DB-4 No secrets in DB:** keys, device private keys, plaintext MCP tokens
  never enter `purlin.db`; only ciphertext or SHA-256 hashes.
- **R-DB-5 Forward-only safe migrations:** destructive drop requires 2-release
  expand/contract; newer schema on older app = read-only refusal.

Additional invariants: `identifier` immutable; `decisions` and `issue_aliases`
rows are append-only; a conflict row exists whenever LWW discards a non-equal
value; soft-deleted rows excluded from all list queries by default; deleting a
project sets `project_id = NULL` on its issues (`ON DELETE SET NULL`).

## 4. FTS maintenance

One `search_index` table so ranking is comparable across types, maintained by
application code in the same transaction (triggers cannot extract board text).
Board text = `type === 'text'` element `text` fields + frame names. Rebuild:
`purlin reindex`. Deleted rows removed in the same transaction.

## 5. Migration, backup, retention

Numbered forward-only SQL; `user_version` + checksums; pre-migrate copy to
`backups/pre-migrate-<version>.db`; downgrade refused. Daily backup (7 kept),
manual `purlin backup`; `.purlin` zip with db snapshot, `blobs/`, `manifest.json`
(SHA-256 per file). Retention: hub ops 90d, tombstones 90d, AI messages 30d,
hub audit 1y, trash 30d. Restore tested in CI: export → wipe → import → assert
logical equality of every entity table except `op_log`, `outbox`, timestamps.
