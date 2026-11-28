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
  public_key TEXT NOT NULL DEFAULT '',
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
  next_number INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL, archived_at INTEGER,
  UNIQUE (workspace_id,key)
);
CREATE TABLE states (
  id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('backlog','unstarted','started','completed','canceled')),
  color TEXT NOT NULL, position REAL NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  UNIQUE (team_id,name)
);
CREATE TABLE issues (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  project_id TEXT,
  number INTEGER, identifier TEXT NOT NULL,
  title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  state_id TEXT NOT NULL REFERENCES states(id),
  priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 4),
  assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  creator_id TEXT NOT NULL REFERENCES users(id),
  cycle_id TEXT, module_id TEXT, parent_id TEXT REFERENCES issues(id) ON DELETE SET NULL,
  sort_order TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata_json)),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  started_at INTEGER, completed_at INTEGER, canceled_at INTEGER,
  archived_at INTEGER, deleted_at INTEGER,
  UNIQUE (workspace_id,identifier),
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX idx_issues_board ON issues(team_id,state_id,sort_order) WHERE deleted_at IS NULL;
CREATE INDEX idx_issues_updated ON issues(workspace_id,updated_at DESC);
CREATE TABLE issue_aliases (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  alias_identifier TEXT NOT NULL,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  origin_device_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id,alias_identifier,origin_device_id)
);
CREATE TABLE issue_claims (
  issue_id TEXT PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL, session_id TEXT NOT NULL,
  claimed_at INTEGER NOT NULL, heartbeat_at INTEGER NOT NULL
);
CREATE TABLE handoffs (
  issue_id TEXT PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE,
  tried TEXT NOT NULL DEFAULT '', failed TEXT NOT NULL DEFAULT '',
  next TEXT NOT NULL DEFAULT '', open_questions TEXT NOT NULL DEFAULT '',
  author_id TEXT NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE approvals (
  id TEXT PRIMARY KEY, issue_id TEXT REFERENCES issues(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL, patch_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at INTEGER NOT NULL
);
CREATE TABLE frame_comments (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, board_id TEXT NOT NULL,
  frame_id TEXT NOT NULL, author_type TEXT NOT NULL, author_id TEXT NOT NULL,
  body TEXT NOT NULL, created_at INTEGER NOT NULL, resolved_at INTEGER
);
CREATE TABLE agent_presence (
  agent_id TEXT PRIMARY KEY, name TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('idle','working','blocked','done')),
  issue_id TEXT, last_message TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL
);
CREATE TABLE decisions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL, context_md TEXT NOT NULL, decision_md TEXT NOT NULL,
  alternatives_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(alternatives_json)),
  status TEXT NOT NULL DEFAULT 'accepted' CHECK (status IN ('proposed','accepted','superseded','deprecated')),
  external_ref TEXT, actor_type TEXT NOT NULL, actor_id TEXT NOT NULL, session_id TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
);
CREATE INDEX idx_decisions_ws ON decisions(workspace_id,status,updated_at DESC);
CREATE TABLE decision_links (
  decision_id TEXT NOT NULL REFERENCES decisions(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('issue','document','whiteboard')),
  entity_id TEXT NOT NULL,
  PRIMARY KEY (decision_id,entity_type,entity_id)
);
CREATE TABLE issue_relations (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('blocks','blocked_by','relates_to','duplicates','implements','supersedes','discovered_from')),
  created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL,
  UNIQUE (source_id,target_id,type), CHECK (source_id <> target_id)
);
CREATE TABLE comments (
  id TEXT PRIMARY KEY, issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  author_type TEXT NOT NULL DEFAULT 'user' CHECK (author_type IN ('user','agent')),
  author_id TEXT NOT NULL, session_id TEXT,
  parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
  body TEXT NOT NULL, created_at INTEGER NOT NULL,
  edited_at INTEGER, resolved_at INTEGER, deleted_at INTEGER
);
CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'Untitled', body_md TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  archived_at INTEGER, deleted_at INTEGER
);
CREATE TABLE whiteboards (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'Untitled board',
  scene_json TEXT NOT NULL DEFAULT '{"type":"excalidraw","version":2,"elements":[],"appState":{}}' CHECK (json_valid(scene_json)),
  thumbnail BLOB, created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  archived_at INTEGER, deleted_at INTEGER
);
CREATE TABLE blobs (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id,sha256)
);
CREATE TABLE entity_attachments (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('issue','document','whiteboard','comment','decision')),
  entity_id TEXT NOT NULL, sha256 TEXT NOT NULL, filename TEXT NOT NULL, created_at INTEGER NOT NULL,
  FOREIGN KEY (workspace_id,sha256) REFERENCES blobs(workspace_id,sha256) ON DELETE RESTRICT
);
CREATE INDEX idx_ent_attach ON entity_attachments(entity_type,entity_id);
CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user','agent','system')),
  actor_id TEXT NOT NULL, session_id TEXT,
  entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, verb TEXT NOT NULL,
  data_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data_json)), created_at INTEGER NOT NULL
);
CREATE TABLE op_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, op_id TEXT NOT NULL UNIQUE,
  device_id TEXT NOT NULL, hlc TEXT NOT NULL,
  entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, kind TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  schema_ver INTEGER NOT NULL, hub_seq INTEGER, created_at INTEGER NOT NULL
);
CREATE INDEX idx_oplog_hub ON op_log(hub_seq) WHERE hub_seq IS NOT NULL;
CREATE TABLE outbox (
  op_id TEXT PRIMARY KEY REFERENCES op_log(op_id) ON DELETE CASCADE,
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER NOT NULL,
  last_error TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE sync_peers (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('hub','peer')),
  endpoint TEXT, public_key TEXT,
  last_hub_seq INTEGER NOT NULL DEFAULT 0,
  last_sync_at INTEGER,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle','syncing','offline','error','revoked')),
  error TEXT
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
  name TEXT NOT NULL, prefix TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL CHECK (json_valid(scopes_json)),
  created_at INTEGER NOT NULL, last_used_at INTEGER, expires_at INTEGER, revoked_at INTEGER
);
CREATE TABLE settings (
  key TEXT PRIMARY KEY, value_json TEXT NOT NULL CHECK (json_valid(value_json)), updated_at INTEGER NOT NULL
);
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL, checksum TEXT NOT NULL
);
CREATE VIRTUAL TABLE search_index USING fts5(
  title, body, entity_type UNINDEXED, entity_id UNINDEXED, workspace_id UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);
