import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { Sqlite } from './sqlite.js';
import {
  applyCommand,
  compareHlc,
  nowHlc,
  parseHlc,
  serializeHlc,
  ulid,
  type Actor,
  type AgentActivity,
  type AgentActivityKind,
  type AgentMemory,
  type AgentPlanStep,
  type Command,
  type Decision,
  type DomainError,
  type DomainState,
  type GuidanceDoc,
  type Issue,
  type LoopRecipe,
  type MemoryStatus,
  type Result,
  type StateCategory,
  type Claim,
  type Comment,
  type Cycle,
  type Digest,
  type DigestCreateInput,
  type DigestStatus,
  type Doc,
  type Handoff,
  type Approval,
  type Meeting,
  type Poll,
  type PollVote,
  type RecipeRuleKind,
  type RecipeSaveInput,
  type Review,
  type StateDef,
  type Whiteboard,
  type WorkspaceMeta,
  err,
  ok,
  STATE_CATEGORIES,
  AGENT_ACTIVITY_KINDS,
  SCHEDULE_KINDS,
  DIGEST_STATUSES,
  CLAIM_LIVE_MS,
  isClaimLive,
  isHumanOnlyCommand,
} from '@purlin/core';

export interface BootstrapPayload {
  workspace: WorkspaceMeta;
  issues: Issue[];
  decisions: Decision[];
  whiteboards: Whiteboard[];
  claims: ReturnType<PurlinDb['listClaims']>;
  approvals: ReturnType<PurlinDb['pendingApprovals']>;
  presence: AgentPresence[];
  conflicts: number;
  counts: Record<StateCategory, number>;
  pending: number;
}

export interface Attachment {
  id: string;
  entityType: string;
  entityId: string;
  sha256: string;
  filename: string;
  mime: string;
  bytes: number;
  createdAt: number;
}

export interface FrameComment {
  id: string; boardId: string; frameId: string; authorType: string; authorId: string;
  body: string; createdAt: number; resolvedAt: number | null;
}

export interface AgentPresence {
  agentId: string; name: string; state: 'idle' | 'working' | 'blocked' | 'done';
  issueId: string | null; lastMessage: string; updatedAt: number; stale: boolean; icon: string;
}

const AGENT_ACTIVITY_LIMIT = 50;
const ACTIVITY_RESPONSE_MAX = 4000;
const AGENT_PLAN_LIMIT = 12;
const AGENT_PLAN_STEP_MAX = 200;
const MEMORY_KEY_MAX = 80;
const MEMORY_VALUE_MAX = 1200;
const MEMORY_SOURCE_MAX = 500;
const MEMORY_TTL_DAYS = 90;
const DAY_MS = 86_400_000;
const GUIDANCE_MAX = 20_000;
const MEMORY_STATUSES: MemoryStatus[] = ['proposed', 'active', 'rejected', 'forgotten'];
const RECIPE_NAME_MAX = 80;
const RECIPE_RULES_MAX = 8;
const RECIPE_INTERVAL_MIN = 3_600_000;
const RECIPE_INTERVAL_MAX = 604_800_000;
const RECIPE_JSON_MAX = 4000;
const DIGEST_RESOLUTION_STATUSES = DIGEST_STATUSES.filter((status) => status !== 'pending');

/** Approval patch keys mapped to issue columns; the same map drives remote appliers. */
const APPROVAL_PATCH_COLUMNS: Record<string, string> = {
  title: 'title', description: 'description', stateId: 'state_id', priority: 'priority',
  assigneeId: 'assignee_id', labels: 'labels_json', estimate: 'estimate', startAt: 'start_at', dueAt: 'due_at',
};

const REVERT_FIELDS = ['title', 'description', 'state_id', 'priority', 'assignee_id', 'labels_json', 'estimate', 'start_at', 'due_at'] as const;

/**
 * Ordered post-init schema steps. Every step is idempotent so a database from
 * any earlier build can be upgraded in place; each records a checksum so a
 * diverged replica is reported instead of silently drifting.
 */
type SchemaStep =
  | { version: number; name: string; sql: string }
  | { version: number; name: string; columns: Array<[table: string, column: string, ddl: string]> };

const SCHEMA_STEPS: SchemaStep[] = [
  {
    version: 2,
    name: 'accounts-and-sync',
    sql: `CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL, salt TEXT NOT NULL, created_at INTEGER NOT NULL, last_login_at INTEGER);
      CREATE TABLE IF NOT EXISTS issue_aliases (
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        alias_identifier TEXT NOT NULL, issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        origin_device_id TEXT NOT NULL, created_at INTEGER NOT NULL,
        PRIMARY KEY (workspace_id,alias_identifier,origin_device_id));
      CREATE TABLE IF NOT EXISTS sync_peers (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('hub','peer')),
        endpoint TEXT, public_key TEXT, last_hub_seq INTEGER NOT NULL DEFAULT 0, last_sync_at INTEGER,
        status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle','syncing','offline','error','revoked')), error TEXT);`,
  },
  {
    version: 3,
    name: 'collaboration-tables',
    sql: `CREATE TABLE IF NOT EXISTS issue_claims (issue_id TEXT PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE,
        agent_id TEXT NOT NULL, session_id TEXT NOT NULL, claimed_at INTEGER NOT NULL, heartbeat_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS handoffs (issue_id TEXT PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE,
        tried TEXT NOT NULL DEFAULT '', failed TEXT NOT NULL DEFAULT '', next TEXT NOT NULL DEFAULT '',
        open_questions TEXT NOT NULL DEFAULT '', author_id TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS approvals (id TEXT PRIMARY KEY, issue_id TEXT REFERENCES issues(id) ON DELETE CASCADE,
        actor_id TEXT NOT NULL, patch_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')), created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS frame_comments (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, board_id TEXT NOT NULL,
        frame_id TEXT NOT NULL, author_type TEXT NOT NULL, author_id TEXT NOT NULL, body TEXT NOT NULL,
        created_at INTEGER NOT NULL, resolved_at INTEGER);
      CREATE TABLE IF NOT EXISTS agent_presence (agent_id TEXT PRIMARY KEY, name TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('idle','working','blocked','done')),
        issue_id TEXT, last_message TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL,
        icon TEXT NOT NULL DEFAULT 'fi-e');
      CREATE TABLE IF NOT EXISTS issue_relations (id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        target_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        type TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL,
        UNIQUE (source_id,target_id,type), CHECK (source_id <> target_id));
      CREATE TABLE IF NOT EXISTS polls (id TEXT PRIMARY KEY, issue_id TEXT REFERENCES issues(id) ON DELETE CASCADE,
        title TEXT NOT NULL, options_json TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS poll_votes (poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
        actor_id TEXT NOT NULL, option_index INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (poll_id,actor_id));
      CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        requested_by TEXT NOT NULL, reviewer_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'requested',
        note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS meetings (id TEXT PRIMARY KEY, title TEXT NOT NULL, starts_at INTEGER NOT NULL,
        ends_at INTEGER NOT NULL, issue_id TEXT REFERENCES issues(id) ON DELETE CASCADE,
        notes TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS presentations (id TEXT PRIMARY KEY, board_id TEXT NOT NULL,
        title TEXT NOT NULL, slides_json TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);`,
  },
  {
    version: 4,
    name: 'cycles',
    sql: `CREATE TABLE IF NOT EXISTS cycles (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, team_id TEXT NOT NULL,
        number INTEGER NOT NULL, name TEXT NOT NULL, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','active','completed')),
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);`,
  },
  {
    version: 5,
    name: 'issue-metadata-columns',
    columns: [
      ['issues', 'project_id', 'TEXT'],
      ['issues', 'labels_json', "TEXT NOT NULL DEFAULT '[]'"],
      ['issues', 'estimate', 'REAL'],
      ['issues', 'start_at', 'INTEGER'],
      ['issues', 'due_at', 'INTEGER'],
      ['issues', 'hlc', 'TEXT'],
      ['agent_presence', 'icon', "TEXT NOT NULL DEFAULT 'fi-e'"],
    ],
  },
  {
    version: 6,
    name: 'approval-audit-columns',
    columns: [
      ['approvals', 'before_json', 'TEXT'],
      ['approvals', 'approver_id', 'TEXT'],
      ['approvals', 'decided_at', 'INTEGER'],
      ['approvals', 'reverted_at', 'INTEGER'],
    ],
  },
  {
    version: 7,
    name: 'hot-filter-indexes',
    sql: `CREATE INDEX IF NOT EXISTS idx_issues_state_updated ON issues(state_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_issues_assignee_state ON issues(assignee_id, state_id);
      CREATE INDEX IF NOT EXISTS idx_issues_cycle ON issues(cycle_id);
      CREATE INDEX IF NOT EXISTS idx_issues_project ON issues(project_id);
      CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(status, created_at);
      CREATE INDEX IF NOT EXISTS idx_activities_actor_created ON activities(actor_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_frame_comments_board ON frame_comments(board_id, resolved_at);`,
  },
  {
    version: 8,
    name: 'triage-intake',
    columns: [
      ['issues', 'triage', 'INTEGER NOT NULL DEFAULT 0'],
      ['issues', 'snoozed_until', 'INTEGER'],
    ],
  },
  {
    version: 9,
    name: 'proposal-digests',
    sql: `CREATE TABLE IF NOT EXISTS digests (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
        kind TEXT NOT NULL, schedule_key TEXT NOT NULL, window_start INTEGER NOT NULL, window_end INTEGER NOT NULL,
        body_md TEXT NOT NULL, proposal_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','dismissed','expired')),
        created_at INTEGER NOT NULL, resolved_at INTEGER,
        UNIQUE (schedule_key, window_start));
      CREATE INDEX IF NOT EXISTS idx_digests_status ON digests(status, created_at DESC);`,
  },
  {
    version: 10,
    name: 'agent-activity-and-plans',
    sql: `CREATE TABLE IF NOT EXISTS agent_activities (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
        issue_id TEXT NOT NULL, agent_id TEXT NOT NULL, session_id TEXT,
        kind TEXT NOT NULL CHECK (kind IN ('thought','elicitation','action','result','error','response')),
        body_md TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
        created_at INTEGER NOT NULL, resolved_at INTEGER);
      CREATE INDEX IF NOT EXISTS idx_agent_activities_issue_created ON agent_activities(issue_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS agent_plans (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
        issue_id TEXT NOT NULL, agent_id TEXT NOT NULL, step_index INTEGER NOT NULL, text TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done')),
        updated_at INTEGER NOT NULL, UNIQUE(issue_id, agent_id, step_index));`,
  },
  {
    version: 11,
    name: 'workspace-memory-and-guidance',
    sql: `CREATE TABLE IF NOT EXISTS agent_memories (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
        issue_id TEXT, key TEXT NOT NULL, value_md TEXT NOT NULL, source_ref TEXT NOT NULL,
        actor_type TEXT NOT NULL, actor_id TEXT NOT NULL, session_id TEXT,
        status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','active','rejected','forgotten')),
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, decided_at INTEGER,
        UNIQUE(workspace_id,key));
      CREATE INDEX IF NOT EXISTS idx_agent_memories_status_expires ON agent_memories(status, expires_at);
      CREATE TABLE IF NOT EXISTS guidance_docs (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
        body_md TEXT NOT NULL, version INTEGER NOT NULL, author_id TEXT NOT NULL, created_at INTEGER NOT NULL);`,
  },
  {
    version: 12,
    name: 'loop-recipes',
    sql: `CREATE TABLE IF NOT EXISTS loop_recipes (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL,
        name TEXT NOT NULL, version INTEGER NOT NULL, rules_json TEXT NOT NULL,
        author_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active')),
        created_at INTEGER NOT NULL, UNIQUE(workspace_id,name,version));
      CREATE INDEX IF NOT EXISTS idx_loop_recipes_status ON loop_recipes(status, created_at DESC);`,
  },
  {
    version: 13,
    name: 'agent-activity-responses',
    columns: [['agent_activities', 'response_md', 'TEXT']],
  },
];

function schemaChecksum(step: SchemaStep): string {
  return createHash('sha256').update(step.name).update('\0').update(JSON.stringify(step)).digest('hex');
}

export interface SchemaRecord {
  version: number;
  name: string;
  checksum: string;
  appliedAt: number;
}

export interface SchemaHealth {
  userVersion: number;
  records: SchemaRecord[];
  /** Steps whose recorded checksum differs from this build, i.e. a diverged replica. */
  mismatches: string[];
}

export interface Account {
  id: string; email: string; displayName: string;
  passwordHash: string; salt: string; createdAt: number; lastLoginAt: number | null;
}

export interface Member {
  id: string; displayName: string; email: string | null; role: string; isLocal: boolean;
}

export interface Relation {
  id: string; sourceId: string; targetId: string; type: string; createdAt: number;
}

export interface ApprovalHistoryEntry {
  id: string; issueId: string; actorId: string; patchJson: string;
  status: string; createdAt: number; beforeJson: string | null;
  approverId: string | null; decidedAt: number | null; revertedAt: number | null;
}

export interface Slide { title: string; bullets: string[]; note?: string }
export interface Presentation {
  id: string; boardId: string; title: string; slides: Slide[];
  createdAt: number; updatedAt: number;
}

export interface SearchHit {
  entityType: string;
  entityId: string;
  title: string;
  snippet: string;
  score: number;
}

type IssueRow = {
  id: string; workspace_id: string; team_id: string; project_id: string | null; number: number; identifier: string;
  title: string; description: string; state_id: string; priority: number;
  assignee_id: string | null; creator_id: string; cycle_id: string | null;
  module_id: string | null; parent_id: string | null; sort_order: string;
  version: number; labels_json: string; estimate: number | null;
  start_at: number | null; due_at: number | null;
  triage: number; snoozed_until: number | null;
  created_at: number; updated_at: number;
};

type DecisionRow = {
  id: string; workspace_id: string; title: string; context_md: string;
  decision_md: string; alternatives_json: string; status: Decision['status'];
  actor_type: string; actor_id: string; session_id: string | null;
  created_at: number; updated_at: number;
};

function mapIssue(r: IssueRow): Issue {
  return {
    id: r.id, workspaceId: r.workspace_id, teamId: r.team_id, projectId: r.project_id ?? null, number: r.number,
    identifier: r.identifier, title: r.title, description: r.description,
    stateId: r.state_id, priority: r.priority, assigneeId: r.assignee_id,
    creatorId: r.creator_id, cycleId: r.cycle_id, moduleId: r.module_id,
    parentId: r.parent_id, sortOrder: r.sort_order, version: r.version,
    labels: parseLabels(r.labels_json), estimate: r.estimate ?? null,
    startAt: r.start_at ?? null, dueAt: r.due_at ?? null,
    triage: r.triage === 1, snoozedUntil: r.snoozed_until ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function parseLabels(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const value = JSON.parse(json) as unknown;
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function mapDecision(r: DecisionRow): Decision {
  return {
    id: r.id, workspaceId: r.workspace_id, title: r.title,
    contextMd: r.context_md, decisionMd: r.decision_md,
    alternatives: JSON.parse(r.alternatives_json) as string[],
    status: r.status,
    actor: { type: r.actor_type as Actor['type'], id: r.actor_id, ...(r.session_id ? { sessionId: r.session_id } : {}) },
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

type CommentRow = { id: string; issue_id: string; author_type: string; author_id: string; session_id: string | null; body: string; created_at: number };

function mapComment(r: CommentRow): Comment {
  return {
    id: r.id, issueId: r.issue_id,
    authorType: r.author_type === 'agent' ? 'agent' : 'user',
    authorId: r.author_id, sessionId: r.session_id, body: r.body, createdAt: r.created_at,
  };
}

type DocRow = { id: string; workspace_id: string; title: string; body_md: string; created_at: number; updated_at: number };

function mapDoc(r: DocRow): Doc {
  return { id: r.id, workspaceId: r.workspace_id, title: r.title, bodyMd: r.body_md, createdAt: r.created_at, updatedAt: r.updated_at };
}

type WhiteboardRow = {
  id: string; workspace_id: string; title: string; scene_json: string;
  created_at: number; updated_at: number;
};

function mapWhiteboard(r: WhiteboardRow): Whiteboard {
  return {
    id: r.id, workspaceId: r.workspace_id, title: r.title, sceneJson: r.scene_json,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

type AgentActivityRow = {
  id: string; workspace_id: string; issue_id: string; agent_id: string; session_id: string | null;
  kind: AgentActivityKind; body_md: string; status: AgentActivity['status'];
  created_at: number; resolved_at: number | null; response_md?: string | null;
};

type AgentPlanRow = {
  id: string; workspace_id: string; issue_id: string; agent_id: string; step_index: number;
  text: string; status: AgentPlanStep['status']; updated_at: number;
};

function mapAgentActivity(r: AgentActivityRow): AgentActivity {
  return {
    id: r.id, workspaceId: r.workspace_id, issueId: r.issue_id, agentId: r.agent_id,
    sessionId: r.session_id, kind: r.kind, bodyMd: r.body_md, status: r.status,
    createdAt: r.created_at, resolvedAt: r.resolved_at,
    ...(r.response_md != null ? { response: r.response_md } : {}),
  };
}

function mapAgentPlanStep(r: AgentPlanRow): AgentPlanStep {
  return {
    id: r.id, workspaceId: r.workspace_id, issueId: r.issue_id, agentId: r.agent_id,
    stepIndex: r.step_index, text: r.text, status: r.status, updatedAt: r.updated_at,
  };
}

type AgentMemoryRow = {
  id: string; workspace_id: string; issue_id: string | null; key: string; value_md: string;
  source_ref: string; actor_type: Actor['type']; actor_id: string; session_id: string | null;
  status: MemoryStatus; created_at: number; expires_at: number; decided_at: number | null;
};

type GuidanceDocRow = {
  id: string; workspace_id: string; body_md: string; version: number; author_id: string; created_at: number;
};

type LoopRecipeRow = {
  id: string; workspace_id: string; name: string; version: number; rules_json: string;
  author_id: string; status: LoopRecipe['status']; created_at: number;
};

function mapLoopRecipe(r: LoopRecipeRow): LoopRecipe {
  return {
    id: r.id, workspaceId: r.workspace_id, name: r.name, version: r.version,
    rulesJson: r.rules_json, authorId: r.author_id, status: r.status, createdAt: r.created_at,
  };
}

/**
 * Pure pre-transaction validation shared by dispatch and the direct save path.
 * The serialized rule body is bounded so a recipe cannot smuggle an unbounded
 * payload into the outbox.
 */
function validateRecipe(input: RecipeSaveInput): Result<{ name: string; rulesJson: string }, DomainError> {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > RECIPE_NAME_MAX) {
    return err({ code: 'INVALID_NAME', message: `Recipe name must be 1–${RECIPE_NAME_MAX} chars`, field: 'name' });
  }
  const rules = input?.rules;
  if (!Array.isArray(rules) || rules.length === 0 || rules.length > RECIPE_RULES_MAX) {
    return err({ code: 'INVALID_RULES', message: `A recipe needs 1–${RECIPE_RULES_MAX} rules`, field: 'rules' });
  }
  const seen = new Set<string>();
  const normalized = [];
  for (const rule of rules) {
    const key = typeof rule?.key === 'string' ? rule.key.trim() : '';
    if (!key) return err({ code: 'INVALID_RULES', message: 'Each rule needs a key', field: 'rules' });
    if (seen.has(key)) return err({ code: 'INVALID_RULES', message: 'Rule keys must be unique', field: 'rules' });
    if (!SCHEDULE_KINDS.includes(rule?.kind)) {
      return err({ code: 'INVALID_KIND', message: 'Unknown schedule kind', field: 'rules' });
    }
    const intervalMs = Number(rule?.intervalMs);
    if (!Number.isInteger(intervalMs) || intervalMs < RECIPE_INTERVAL_MIN || intervalMs > RECIPE_INTERVAL_MAX) {
      return err({ code: 'INVALID_INTERVAL', message: 'Interval must be 1 hour to 7 days', field: 'rules' });
    }
    seen.add(key);
    normalized.push({ key, kind: rule.kind, intervalMs });
  }
  const rulesJson = JSON.stringify(normalized);
  if (rulesJson.length > RECIPE_JSON_MAX) {
    return err({ code: 'INVALID_BODY', message: `Recipe rules must be ≤${RECIPE_JSON_MAX} chars as JSON`, field: 'rules' });
  }
  return ok({ name, rulesJson });
}

function mapAgentMemory(r: AgentMemoryRow): AgentMemory {
  return {
    id: r.id, workspaceId: r.workspace_id, issueId: r.issue_id, key: r.key,
    valueMd: r.value_md, sourceRef: r.source_ref,
    actorType: r.actor_type, actorId: r.actor_id, sessionId: r.session_id,
    status: r.status, createdAt: r.created_at, expiresAt: r.expires_at, decidedAt: r.decided_at,
  };
}

function mapGuidanceDoc(r: GuidanceDocRow): GuidanceDoc {
  return {
    id: r.id, workspaceId: r.workspace_id, bodyMd: r.body_md,
    version: r.version, authorId: r.author_id, createdAt: r.created_at,
  };
}

const DEFAULT_STATES: Array<Omit<StateDef, 'id' | 'teamId'>> = [
  { name: 'Backlog', category: 'backlog', color: '#8A8A8A', position: 0 },
  { name: 'Todo', category: 'unstarted', color: '#8B8FE8', position: 1 },
  { name: 'In Progress', category: 'started', color: '#E8B84B', position: 2 },
  { name: 'Done', category: 'completed', color: '#5FB584', position: 3 },
  { name: 'Canceled', category: 'canceled', color: '#C46B5B', position: 4 },
];

/** Internal seam: one applier per remote entity type. Shared op/conflict logic stays in applyRemoteOp. */
type RemoteOp = {
  op_id: string; hlc: string; entity_type: string; entity_id: string; kind: string;
  payload_json: string; schema_ver: number; hub_seq: number;
};
type RemoteApplier = (payload: Record<string, unknown>, id: string, op: RemoteOp, conflict: boolean) => void;

/** Internal seam: one applier per local command type, behind the public dispatch. */
type CommandApplier = (command: Command, ctx: CommandContext) => void;
type CommandApplierMap = {
  [K in Command['type']]?: (command: Extract<Command, { type: K }>, ctx: CommandContext) => void;
};

/** Precomputed dispatch values plus setters, so appliers never touch mutable locals. */
interface CommandContext {
  readonly hlc: string;
  readonly now: number;
  readonly before: DomainState;
  /** Already-narrowed success result, so appliers keep using `next.value` verbatim. */
  readonly next: { readonly value: DomainState };
  readonly createdIssueId: string | undefined;
  readonly createdDecisionId: string | undefined;
  readonly createdBoardId: string | undefined;
  readonly createdDocId: string | undefined;
  readonly createdCommentId: string | undefined;
  readonly createdPollId: string | undefined;
  readonly createdReviewId: string | undefined;
  readonly createdMeetingId: string | undefined;
  readonly cycleName: string;
  readonly cycleStartsAt: number;
  readonly cycleEndsAt: number;
  readonly memoryKey: string;
  readonly memoryValue: string;
  readonly memorySource: string;
  readonly memoryIssueId: string | null;
  readonly memoryTtlDays: number;
  readonly guidanceBody: string;
  readonly recipeSave: { name: string; rulesJson: string } | null;
  setCycleId(id: string): void;
  setDigestId(id: string): void;
  setTriageIssue(issue: Issue | null): void;
  setAgentActivity(activity: AgentActivity): void;
  setAgentPlan(steps: AgentPlanStep[]): void;
  setMemory(memory: AgentMemory | null): void;
  setGuidance(doc: GuidanceDoc): void;
  setRecipe(recipe: LoopRecipe | null): void;
}

export class PurlinDb {
  readonly file: string;
  private readonly db: Sqlite;
  private readonly schemaMismatches: string[] = [];
  private readonly remoteAppliers: Record<string, RemoteApplier>;
  private readonly commandAppliers: Partial<Record<Command['type'], CommandApplier>>;

  constructor(file: string) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    this.db = new Sqlite(file);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    this.db.pragma('cache_size = -32000');
    this.db.pragma('temp_store = MEMORY');
    this.migrate();
    this.applySchemaSteps();
    fs.chmodSync(file, 0o600);

    const appliers = {
      issue: (payload, id, op, conflict) => {
        if (conflict) return;
        const fields = ['id', 'workspace_id', 'team_id', 'project_id', 'number', 'identifier', 'title', 'description', 'state_id', 'priority', 'assignee_id', 'creator_id', 'cycle_id', 'module_id', 'parent_id', 'sort_order', 'version', 'labels_json', 'estimate', 'start_at', 'due_at', 'triage', 'snoozed_until', 'created_at', 'updated_at', 'hlc'] as const;
        const meta = this.getMeta();
        let number = Number(payload.number ?? 0);
        let identifier = String(payload.identifier ?? id);
        let aliasPending: { workspaceId: string; oldIdentifier: string; issueId: string; origin: string } | null = null;
        const clash = this.db.prepare('SELECT id FROM issues WHERE identifier = ? AND workspace_id = ?').get(identifier, meta?.id ?? '') as { id: string } | undefined;
        if (clash && clash.id !== id) {
          const max = (this.db.prepare('SELECT MAX(number) AS n FROM issues WHERE team_id = ?').get(meta?.team.id ?? '') as { n: number | null }).n ?? 0;
          number = max + 1;
          identifier = `${meta?.team.key ?? 'PUR'}-${number}`;
          aliasPending = { workspaceId: meta?.id ?? '', oldIdentifier: String(payload.identifier ?? id), issueId: id, origin: parseHlc(op.hlc).deviceId };
        }
        const stateId = typeof payload.stateId === 'string' && this.db.prepare('SELECT 1 FROM states WHERE id = ?').get(payload.stateId)
          ? payload.stateId
          : meta?.states[0]?.id ?? '';
        const values = [
          id,
          meta?.id ?? payload.workspaceId ?? '',
          meta?.team.id ?? payload.teamId ?? '',
          payload.projectId ?? null,
          number,
          identifier,
          payload.title ?? 'Untitled',
          payload.description ?? '',
          stateId,
          payload.priority ?? 0,
          payload.assigneeId ?? null,
          this.resolveUser(String(payload.creatorId ?? 'hub')),
          payload.cycleId ?? null,
          payload.moduleId ?? null,
          payload.parentId ?? null,
          payload.sortOrder ?? '00000000',
          payload.version ?? 1,
          JSON.stringify(Array.isArray(payload.labels) ? payload.labels : []),
          payload.estimate ?? null,
          payload.startAt ?? null,
          payload.dueAt ?? null,
          payload.triage ? 1 : 0,
          payload.snoozedUntil ?? null,
          payload.createdAt ?? Date.now(),
          payload.updatedAt ?? Date.now(),
          op.hlc,
        ];
        this.db.prepare(`INSERT INTO issues(${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})
          ON CONFLICT(id) DO UPDATE SET title=excluded.title, description=excluded.description, state_id=excluded.state_id,
          priority=excluded.priority, assignee_id=excluded.assignee_id, cycle_id=excluded.cycle_id, module_id=excluded.module_id,
          parent_id=excluded.parent_id, sort_order=excluded.sort_order, version=excluded.version, labels_json=excluded.labels_json,
          estimate=excluded.estimate, start_at=excluded.start_at, due_at=excluded.due_at, triage=excluded.triage,
          snoozed_until=excluded.snoozed_until, updated_at=excluded.updated_at, hlc=excluded.hlc`)
          .run(...values);
        if (aliasPending) this.db.prepare('UPDATE teams SET next_number = MAX(next_number, ?) WHERE id = ?').run(number, meta?.team.id ?? '');
        if (aliasPending) {
          this.db.prepare('INSERT OR IGNORE INTO issue_aliases(workspace_id,alias_identifier,issue_id,origin_device_id,created_at) VALUES (?,?,?,?,?)')
            .run(aliasPending.workspaceId, aliasPending.oldIdentifier, aliasPending.issueId, aliasPending.origin, Date.now());
        }
      },
      decision: (payload, id) => {
        if (!this.db.prepare('SELECT 1 FROM decisions WHERE id = ?').get(id)) {
          this.db.prepare(`INSERT INTO decisions(id,workspace_id,title,context_md,decision_md,alternatives_json,status,actor_type,actor_id,session_id,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, payload.workspaceId, payload.title, payload.contextMd, payload.decisionMd,
              JSON.stringify(payload.alternatives ?? []), payload.status,
              (payload.actor as { type?: string } | undefined)?.type ?? 'user',
              (payload.actor as { id?: string } | undefined)?.id ?? 'hub', null, payload.createdAt, payload.updatedAt);
        }
      },
      whiteboard: (payload, id) => {
        this.db.prepare(`INSERT INTO whiteboards(id,workspace_id,title,scene_json,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET title=excluded.title, scene_json=excluded.scene_json, updated_at=excluded.updated_at`)
          .run(id, payload.workspaceId, payload.title, payload.sceneJson, this.resolveUser('hub'), payload.createdAt, payload.updatedAt);
      },
      document: (payload, id) => {
        this.db.prepare(`INSERT INTO documents(id,workspace_id,title,body_md,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET title=excluded.title, body_md=excluded.body_md, updated_at=excluded.updated_at`)
          .run(id, payload.workspaceId, payload.title, payload.bodyMd, this.resolveUser('hub'), payload.createdAt, payload.updatedAt);
      },
      poll: (payload, id) => {
        this.db.prepare(`INSERT INTO polls(id,issue_id,title,options_json,created_by,created_at) VALUES (?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET title=excluded.title, options_json=excluded.options_json`)
          .run(id, payload.issueId ?? null, payload.title ?? '', JSON.stringify(Array.isArray(payload.options) ? payload.options : []), this.resolveUser(String(payload.createdBy ?? 'hub')), payload.createdAt ?? Date.now());
      },
      poll_vote: (payload) => {
        const actorId = String(payload.actorId ?? 'hub');
        this.db.prepare(`INSERT INTO poll_votes(poll_id,actor_id,option_index,created_at) VALUES (?,?,?,?)
          ON CONFLICT(poll_id,actor_id) DO UPDATE SET option_index=excluded.option_index, created_at=excluded.created_at`)
          .run(String(payload.pollId ?? ''), actorId, Number(payload.optionIndex ?? 0), payload.createdAt ?? Date.now());
      },
      review: (payload, id) => {
        this.db.prepare(`INSERT INTO reviews(id,issue_id,requested_by,reviewer_id,status,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET status=excluded.status, note=excluded.note, updated_at=excluded.updated_at`)
          .run(id, payload.issueId ?? '', this.resolveUser(String(payload.requestedBy ?? 'hub')), String(payload.reviewerId ?? ''),
            payload.status ?? 'requested', payload.note ?? '', payload.createdAt ?? Date.now(), payload.updatedAt ?? Date.now());
      },
      meeting: (payload, id) => {
        this.db.prepare(`INSERT INTO meetings(id,title,starts_at,ends_at,issue_id,notes,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET title=excluded.title, starts_at=excluded.starts_at, ends_at=excluded.ends_at, notes=excluded.notes`)
          .run(id, payload.title ?? '', payload.startsAt ?? Date.now(), payload.endsAt ?? Date.now(), payload.issueId ?? null,
            payload.notes ?? '', this.resolveUser(String(payload.createdBy ?? 'hub')), payload.createdAt ?? Date.now());
      },
      approval: (payload, id, op) => {
        const decided = payload.decision === 'approve' || payload.decision === 'reject' || payload.decision === 'revert';
        const before = payload.before && typeof payload.before === 'object' ? JSON.stringify(payload.before) : null;
        this.db.prepare(`INSERT INTO approvals(id,issue_id,actor_id,patch_json,status,created_at,before_json,approver_id,decided_at,reverted_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET status=excluded.status,
            before_json=COALESCE(excluded.before_json,approvals.before_json),
            approver_id=COALESCE(excluded.approver_id,approvals.approver_id),
            decided_at=COALESCE(excluded.decided_at,approvals.decided_at),
            reverted_at=COALESCE(excluded.reverted_at,approvals.reverted_at)`)
          .run(id, String(payload.issueId ?? ''), String(payload.actorId ?? 'hub'), JSON.stringify(payload.arguments ?? payload.patch ?? {}),
            payload.decision === 'reject' ? 'rejected' : payload.status ?? (decided ? 'approved' : 'pending'),
            payload.createdAt ?? Date.now(), before,
            payload.approverId ? String(payload.approverId) : null,
            decided ? Date.now() : null,
            payload.decision === 'revert' ? Date.now() : null);
        if (op.kind === 'approval.decide' && payload.decision === 'approve' && payload.patch && typeof payload.patch === 'object') {
          this.applyApprovalPatch(String(payload.issueId ?? ''), payload.patch as Record<string, unknown>, op.hlc, true);
        } else if (op.kind === 'approval.revert' && payload.before && typeof payload.before === 'object') {
          this.restoreIssueFields(String(payload.issueId ?? ''), payload.before as Record<string, unknown>, op.hlc, true);
        }
      },
      digest: (payload, id) => {
        const kind = SCHEDULE_KINDS.includes(String(payload.kind) as RecipeRuleKind)
          ? String(payload.kind) : 'cycle_digest';
        const status = DIGEST_STATUSES.includes(String(payload.status) as DigestStatus)
          ? String(payload.status) : 'pending';
        const meta = this.getMeta();
        const scheduleKey = String(payload.scheduleKey ?? '');
        const windowStart = Number(payload.windowStart ?? 0);
        this.db.prepare(`INSERT OR IGNORE INTO digests(id,workspace_id,kind,schedule_key,window_start,window_end,
          body_md,proposal_json,status,created_at,resolved_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
          .run(id, String(payload.workspaceId ?? meta?.id ?? ''), kind,
            scheduleKey, windowStart, Number(payload.windowEnd ?? 0),
            String(payload.bodyMd ?? ''), typeof payload.proposalJson === 'string' ? payload.proposalJson : '[]',
            status, Number(payload.createdAt ?? Date.now()), payload.resolvedAt ? Number(payload.resolvedAt) : null);
        // A replayed pending create must not reopen a decision a human already made.
        this.db.prepare(`UPDATE digests SET
            status=CASE WHEN status='pending' THEN ? ELSE status END,
            body_md=CASE WHEN status='pending' THEN ? ELSE body_md END,
            proposal_json=CASE WHEN status='pending' THEN ? ELSE proposal_json END,
            resolved_at=CASE WHEN status='pending' THEN ? ELSE resolved_at END
          WHERE schedule_key=? AND window_start=?`)
          .run(status, String(payload.bodyMd ?? ''),
            typeof payload.proposalJson === 'string' ? payload.proposalJson : '[]',
            payload.resolvedAt ? Number(payload.resolvedAt) : null, scheduleKey, windowStart);
      },
      cycle: (payload, id) => {
        const status = ['upcoming', 'active', 'completed'].includes(String(payload.status)) ? String(payload.status) : 'upcoming';
        if (status === 'active') {
          this.db.prepare("UPDATE cycles SET status='completed' WHERE status='active' AND id <> ?").run(id);
        }
        const meta = this.getMeta();
        this.db.prepare(`INSERT INTO cycles(id,workspace_id,team_id,number,name,starts_at,ends_at,status,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET name=excluded.name, starts_at=excluded.starts_at, ends_at=excluded.ends_at,
            status=excluded.status, number=excluded.number, updated_at=excluded.updated_at`)
          .run(id, String(payload.workspaceId ?? meta?.id ?? ''), String(payload.teamId ?? meta?.team.id ?? ''),
            Number(payload.number ?? 1), String(payload.name ?? 'Cycle'), Number(payload.startsAt ?? 0),
            Number(payload.endsAt ?? 0), status, Number(payload.createdAt ?? Date.now()), Number(payload.updatedAt ?? Date.now()));
      },
      comment: (payload, id) => {
        this.db.prepare(`INSERT OR IGNORE INTO comments(id,issue_id,author_type,author_id,session_id,body,created_at) VALUES (?,?,?,?,?,?,?)`)
          .run(id, String(payload.issueId ?? ''), String(payload.authorType ?? 'user'), String(payload.authorId ?? 'hub'),
            payload.sessionId ?? null, String(payload.body ?? ''), payload.createdAt ?? Date.now());
        this.reindex(id, 'comment', '', String(payload.body ?? ''));
      },
      claim: (payload) => {
        const issueId = String(payload.issueId ?? '');
        const agentId = String(payload.agentId ?? 'hub');
        const sessionId = String(payload.sessionId ?? '');
        if (!this.db.prepare('SELECT 1 FROM issues WHERE id = ?').get(issueId)) return;
        const held = this.db.prepare('SELECT agent_id, session_id, heartbeat_at FROM issue_claims WHERE issue_id = ?')
          .get(issueId) as { agent_id: string; session_id: string; heartbeat_at: number } | undefined;
        const incomingAt = Number(payload.createdAt ?? Date.now());
        // A stale replay must not steal a live claim held by a different session.
        if (held && held.agent_id !== agentId && held.session_id !== sessionId
          && isClaimLive({ heartbeatAt: held.heartbeat_at }, Date.now()) && held.heartbeat_at >= incomingAt) return;
        this.db.prepare(`INSERT INTO issue_claims(issue_id,agent_id,session_id,claimed_at,heartbeat_at) VALUES (?,?,?,?,?)
          ON CONFLICT(issue_id) DO UPDATE SET agent_id=excluded.agent_id, session_id=excluded.session_id, heartbeat_at=excluded.heartbeat_at`)
          .run(issueId, agentId, sessionId, incomingAt, incomingAt);
      },
      handoff: (payload) => {
        const issueId = String(payload.issueId ?? '');
        if (this.db.prepare('SELECT 1 FROM issues WHERE id = ?').get(issueId)) {
          this.db.prepare(`INSERT OR REPLACE INTO handoffs(issue_id,tried,failed,next,open_questions,author_id,updated_at) VALUES (?,?,?,?,?,?,?)`)
            .run(issueId, String(payload.tried ?? ''), String(payload.failed ?? ''), String(payload.next ?? ''),
              String(payload.openQuestions ?? ''), String(payload.authorId ?? 'hub'), payload.updatedAt ?? Date.now());
        }
      },
      agent_activity: (payload, id) => {
        const kind = AGENT_ACTIVITY_KINDS.includes(String(payload.kind) as AgentActivityKind)
          ? String(payload.kind) as AgentActivityKind : 'thought';
        const status = payload.status === 'resolved' ? 'resolved' : 'open';
        const response = typeof payload.response === 'string' && payload.response.trim() ? payload.response : null;
        const resolvedAt = status === 'resolved' ? Number(payload.resolvedAt ?? Date.now()) : null;
        // A replayed append must not reopen a resolution or erase its answer.
        this.db.prepare(`INSERT INTO agent_activities(id,workspace_id,issue_id,agent_id,session_id,kind,body_md,status,created_at,resolved_at,response_md)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET
            status=CASE WHEN excluded.status='resolved' THEN excluded.status ELSE agent_activities.status END,
            resolved_at=CASE WHEN excluded.status='resolved' THEN excluded.resolved_at ELSE agent_activities.resolved_at END,
            response_md=COALESCE(excluded.response_md, agent_activities.response_md)`)
          .run(id, String(payload.workspaceId ?? this.getMeta()?.id ?? ''), String(payload.issueId ?? ''),
            String(payload.agentId ?? 'hub'), payload.sessionId ? String(payload.sessionId) : null,
            kind, String(payload.bodyMd ?? ''), status,
            Number(payload.createdAt ?? Date.now()), resolvedAt, response);
      },
      agent_plan: (payload) => {
        const rawSteps = Array.isArray(payload.steps) ? payload.steps : [];
        const steps = rawSteps.map((entry) => typeof entry === 'string' ? entry : String((entry as { text?: unknown })?.text ?? ''))
          .slice(0, AGENT_PLAN_LIMIT).map((text) => text.slice(0, AGENT_PLAN_STEP_MAX));
        const statuses: Record<number, AgentPlanStep['status']> = {};
        rawSteps.slice(0, AGENT_PLAN_LIMIT).forEach((entry, index) => {
          if (entry && typeof entry === 'object' && (entry as { status?: unknown }).status === 'done') statuses[index] = 'done';
        });
        this.setPlan(String(payload.issueId ?? ''), String(payload.agentId ?? 'hub'), steps,
          payload.replace === true, statuses, Number(payload.updatedAt ?? Date.now()));
      },
      frame_comment: (payload, id) => {
        this.db.prepare(`INSERT OR IGNORE INTO frame_comments(id,workspace_id,board_id,frame_id,author_type,author_id,body,created_at) VALUES (?,?,?,?,?,?,?,?)`)
          .run(id, this.getMeta()?.id ?? '', String(payload.boardId ?? ''), String(payload.frameId ?? ''),
            String(payload.authorType ?? 'user'), String(payload.authorId ?? 'hub'), String(payload.body ?? ''), payload.createdAt ?? Date.now());
      },
      agent_memory: (payload, id, op) => {
        if (!this.opIsStale('agent_memory', id, op.hlc)) {
          const status = MEMORY_STATUSES.includes(String(payload.status) as MemoryStatus)
            ? String(payload.status) as MemoryStatus : 'proposed';
          const actorType = ['user', 'agent', 'system'].includes(String(payload.actorType))
            ? String(payload.actorType) as Actor['type'] : 'agent';
          const meta = this.getMeta();
          const workspaceId = String(payload.workspaceId ?? meta?.id ?? '');
          const key = String(payload.key ?? '');
          // Same key from two replicas must converge, not throw on UNIQUE(workspace_id,key).
          this.db.prepare(`INSERT OR IGNORE INTO agent_memories(${this.memoryColumns}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
            .run(id, workspaceId, payload.issueId ? String(payload.issueId) : null,
              key, String(payload.valueMd ?? ''), String(payload.sourceRef ?? ''),
              actorType, String(payload.actorId ?? 'hub'), payload.sessionId ? String(payload.sessionId) : null,
              status, Number(payload.createdAt ?? Date.now()), Number(payload.expiresAt ?? Date.now()),
              payload.decidedAt ? Number(payload.decidedAt) : null);
          this.db.prepare(`UPDATE agent_memories SET status=?, value_md=?, source_ref=?, expires_at=?, decided_at=?
            WHERE workspace_id=? AND key=?`)
            .run(status, String(payload.valueMd ?? ''), String(payload.sourceRef ?? ''),
              Number(payload.expiresAt ?? Date.now()), payload.decidedAt ? Number(payload.decidedAt) : null, workspaceId, key);
        }
      },
      guidance_doc: (payload, id, op) => {
        if (!this.opIsStale('guidance_doc', id, op.hlc)) {
          const version = Number(payload.version ?? 0);
          this.db.prepare(`INSERT INTO guidance_docs(id,workspace_id,body_md,version,author_id,created_at) VALUES (?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET body_md=excluded.body_md, version=excluded.version`)
            .run(id, String(payload.workspaceId ?? this.getMeta()?.id ?? ''), String(payload.bodyMd ?? ''),
              Number.isFinite(version) && version > 0 ? Math.floor(version) : 1,
              String(payload.authorId ?? 'hub'), Number(payload.createdAt ?? Date.now()));
        }
      },
      loop_recipe: (payload, id, op) => {
        // Recipes have no hlc column; the op log supplies the last-write-wins guard.
        if (!this.opIsStale('loop_recipe', id, op.hlc)) {
          const name = String(payload.name ?? '').trim().slice(0, RECIPE_NAME_MAX);
          const version = Number(payload.version ?? 0);
          if (name && Number.isInteger(version) && version > 0) {
            const activating = op.kind === 'recipe.activate';
            const status: LoopRecipe['status'] = activating ? 'active' : 'draft';
            if (activating) {
              this.db.prepare("UPDATE loop_recipes SET status='draft' WHERE status='active' AND id <> ?").run(id);
            }
            const values = [id, String(payload.workspaceId ?? this.getMeta()?.id ?? ''), name, version,
              typeof payload.rulesJson === 'string' ? payload.rulesJson : '[]',
              String(payload.authorId ?? 'hub'), status, Number(payload.createdAt ?? Date.now())];
            this.db.prepare(`INSERT OR IGNORE INTO loop_recipes(${this.recipeColumns}) VALUES (?,?,?,?,?,?,?,?)`).run(...values);
            this.db.prepare(`UPDATE loop_recipes SET name=?, version=?, rules_json=?, author_id=?, status=?, created_at=? WHERE id=?`)
              .run(...values.slice(2), id);
          }
        }
      },
    } satisfies Record<string, RemoteApplier>;
    // Null prototype keeps unknown entity_type values (e.g. "__proto__") from
    // resolving to an inherited object and keeps them no-ops, as before.
    Object.setPrototypeOf(appliers, null);
    this.remoteAppliers = appliers;

    // Local command writes live behind one internal seam. Validation, HLC
    // creation, the activity row and the Result mapping stay in dispatch.
    const applyIssueWrite = (command: Extract<Command, { type: 'issue.create' | 'issue.update' }>, ctx: CommandContext): void => {
      const { hlc, next, createdIssueId } = ctx;
      const target = command.type === 'issue.update'
        ? next.value.issues[command.input.id]
        : createdIssueId ? next.value.issues[createdIssueId] : undefined;
      if (!target) throw new Error('issue persistence failed');
      if (command.type === 'issue.create') {
        this.db.prepare(`INSERT INTO issues(id,workspace_id,team_id,project_id,number,identifier,title,description,state_id,priority,assignee_id,creator_id,cycle_id,module_id,parent_id,sort_order,version,labels_json,estimate,start_at,due_at,triage,snoozed_until,created_at,updated_at)
            VALUES (@id,@workspace_id,@team_id,@project_id,@number,@identifier,@title,@description,@state_id,@priority,@assignee_id,@creator_id,@cycle_id,@module_id,@parent_id,@sort_order,@version,@labels_json,@estimate,@start_at,@due_at,@triage,@snoozed_until,@created_at,@updated_at)`)
          .run({ ...issueToRow(target), creator_id: this.resolveUser(command.actor.id) });
        this.db.prepare('UPDATE teams SET next_number = ? WHERE id = ?').run(next.value.workspace.team.nextNumber, target.teamId);
      } else {
        this.db.prepare(`UPDATE issues SET title=@title, description=@description, state_id=@state_id, priority=@priority, assignee_id=@assignee_id, cycle_id=@cycle_id, module_id=@module_id, parent_id=@parent_id, version=@version, labels_json=@labels_json, estimate=@estimate, start_at=@start_at, due_at=@due_at, triage=@triage, snoozed_until=@snoozed_until, updated_at=@updated_at WHERE id=@id`).run(issueToRow(target));
      }
      this.db.prepare('UPDATE issues SET hlc = ? WHERE id = ?').run(hlc, target.id);
      this.reindex(target.id, 'issue', target.title, target.description);
      this.recordOp(hlc, 'issue', target.id, command.type, target);
    };
    const commandAppliers = {
      'issue.create': applyIssueWrite,
      'issue.update': applyIssueWrite,
      'issue.triage': (command, ctx) => {
        const { hlc, now } = ctx;
        const { id, action, targetId, until } = command.input;
        let triage = 1;
        let snoozedUntil: number | null = null;
        let stateId: string | null = null;
        if (action === 'accept') {
          triage = 0;
        } else if (action === 'decline') {
          triage = 0;
          stateId = this.getMeta()?.states.find((state) => state.category === 'canceled')?.id ?? null;
        } else if (action === 'snooze') {
          snoozedUntil = until ?? now + 7 * 24 * 60 * 60 * 1000;
        } else {
          triage = 0;
          this.db.prepare(`INSERT OR IGNORE INTO issue_relations(id,source_id,target_id,type,created_by,created_at)
            VALUES (?,?,?,'duplicates',(SELECT user_id FROM workspace_members LIMIT 1),?)`).run(ulid(), id, targetId, now);
        }
        this.db.prepare(`UPDATE issues SET state_id = COALESCE(?, state_id), triage = ?, snoozed_until = ?,
          version = version + 1, updated_at = ?, hlc = ? WHERE id = ?`)
          .run(stateId, triage, snoozedUntil, now, hlc, id);
        const triaged = this.loadState()?.issues[id] ?? null;
        ctx.setTriageIssue(triaged);
        this.recordOp(hlc, 'issue', id, 'issue.triage', triaged);
      },
      'decision.log': (command, ctx) => {
        const { hlc, next, createdDecisionId } = ctx;
        const decision = createdDecisionId ? next.value.decisions[createdDecisionId] : undefined;
        if (!decision) throw new Error('decision persistence failed');
        this.db.prepare(`INSERT INTO decisions(id,workspace_id,title,context_md,decision_md,alternatives_json,status,actor_type,actor_id,session_id,created_at,updated_at)
          VALUES (@id,@workspace_id,@title,@context_md,@decision_md,@alternatives_json,@status,@actor_type,@actor_id,@session_id,@created_at,@updated_at)`).run(decisionToRow(decision));
        this.reindex(decision.id, 'decision', decision.title, `${decision.contextMd}\n${decision.decisionMd}`);
        this.recordOp(hlc, 'decision', decision.id, command.type, decision);
      },
      'issue.claim': (command, ctx) => {
        const { hlc } = ctx;
        const { issueId, agentId, sessionId } = command.input;
        this.db.prepare('INSERT OR REPLACE INTO issue_claims(issue_id,agent_id,session_id,claimed_at,heartbeat_at) VALUES (?,?,?,?,?)')
          .run(issueId, agentId, sessionId, Date.now(), Date.now());
        this.upsertPresence(agentId, agentId, 'working', issueId, 'claimed issue');
        this.recordOp(hlc, 'claim', issueId, command.type, { issueId, agentId, sessionId, createdAt: Date.now() });
      },
      'issue.heartbeat': (command, ctx) => {
        const { hlc } = ctx;
        const changed = this.db.prepare('UPDATE issue_claims SET heartbeat_at = ? WHERE issue_id = ? AND session_id = ?')
          .run(Date.now(), command.input.issueId, command.input.sessionId).changes;
        // A lost claim must not publish a reassuring `working` presence.
        if (!changed) return;
        const name = this.listPresence().find((agent) => agent.agentId === command.input.agentId)?.name ?? command.input.agentId;
        this.upsertPresence(command.input.agentId, name, 'working', command.input.issueId, 'heartbeat');
        this.recordOp(hlc, 'claim', command.input.issueId, command.type, { ...command.input });
      },
      'issue.release': (command, ctx) => {
        const { hlc } = ctx;
        this.db.prepare('DELETE FROM issue_claims WHERE issue_id = ? AND session_id = ?').run(command.input.issueId, command.input.sessionId);
        this.upsertPresence(command.input.agentId, command.input.agentId, 'idle', null, 'released issue');
        this.recordOp(hlc, 'claim', command.input.issueId, command.type, { ...command.input });
      },
      'issue.handoff': (command, ctx) => {
        const { hlc, next } = ctx;
        this.db.prepare(`INSERT OR REPLACE INTO handoffs(issue_id,tried,failed,next,open_questions,author_id,updated_at) VALUES (?,?,?,?,?,?,?)`)
          .run(command.input.issueId, command.input.tried, command.input.failed, command.input.next, command.input.openQuestions, command.actor.id, Date.now());
        this.recordOp(hlc, 'handoff', command.input.issueId, command.type, next.value.handoffs[command.input.issueId] ?? command.input);
      },
      'comment.frame': (command, ctx) => {
        const { hlc } = ctx;
        const commentId = ulid();
        this.db.prepare(`INSERT INTO frame_comments(id,workspace_id,board_id,frame_id,author_type,author_id,body,created_at) VALUES (?,?,?,?,?,?,?,?)`)
          .run(commentId, this.getMeta()?.id ?? '', command.input.boardId, command.input.frameId, command.actor.type, command.actor.id, command.input.body, Date.now());
        this.recordOp(hlc, 'frame_comment', commentId, command.type, { ...command.input, id: commentId });
      },
      'approval.decide': (command, ctx) => {
        const { hlc, now } = ctx;
        const approved = command.input.decision === 'approve';
        const row = this.db.prepare('SELECT issue_id,patch_json FROM approvals WHERE id = ?').get(command.input.id) as { issue_id: string; patch_json: string } | undefined;
        if (!row) throw new Error('approval not found');
        const patch = JSON.parse(row.patch_json) as Record<string, unknown>;
        const beforeRow = approved
          ? this.db.prepare('SELECT * FROM issues WHERE id = ?').get(row.issue_id) as Record<string, unknown> | undefined
          : undefined;
        this.db.prepare('UPDATE approvals SET status=?, approver_id=?, decided_at=?, before_json=? WHERE id=?')
          .run(approved ? 'approved' : 'rejected', command.actor.id, now, beforeRow ? JSON.stringify(beforeRow) : null, command.input.id);
        if (approved) {
          this.applyApprovalPatch(row.issue_id, patch, hlc);
          const issue = this.loadState()?.issues[row.issue_id];
          if (issue) this.reindex(issue.id, 'issue', issue.title, issue.description);
        }
        // State ids are workspace-local; carry the name so replicas can resolve
        // the same workflow state instead of falling back to their default.
        const stateNameOf = (stateId: unknown) => typeof stateId === 'string'
          ? (this.db.prepare('SELECT name FROM states WHERE id = ?').get(stateId) as { name: string } | undefined)?.name
          : undefined;
        const patchForOp = { ...patch, ...(stateNameOf(patch.stateId) ? { stateName: stateNameOf(patch.stateId) } : {}) };
        const beforeForOp = beforeRow
          ? { ...beforeRow, ...(stateNameOf(beforeRow.state_id) ? { stateName: stateNameOf(beforeRow.state_id) } : {}) }
          : null;
        this.recordOp(hlc, 'approval', command.input.id, command.type, {
          id: command.input.id, issueId: row.issue_id, decision: command.input.decision,
          patch: patchForOp, before: beforeForOp, approverId: command.actor.id,
        });
      },
      'approval.revert': (command, _ctx) => {
        const row = this.db.prepare('SELECT issue_id,status,before_json,reverted_at FROM approvals WHERE id = ?').get(command.input.id) as {
          issue_id: string; status: string; before_json: string | null; reverted_at: number | null;
        } | undefined;
        if (!row) throw new Error('approval not found');
        if (row.status !== 'approved' || row.reverted_at != null || !row.before_json) throw new Error('approval cannot be reverted');
        const issueRow = this.db.prepare('SELECT hlc FROM issues WHERE id = ?').get(row.issue_id) as { hlc: string | null } | undefined;
        if (!issueRow) throw new Error('issue not found');
        const revertHlc = serializeHlc(nowHlc('local', issueRow.hlc ? parseHlc(issueRow.hlc) : undefined));
        const before = JSON.parse(row.before_json) as Record<string, unknown>;
        this.restoreIssueFields(row.issue_id, before, revertHlc);
        this.db.prepare('UPDATE approvals SET reverted_at=? WHERE id=?').run(Date.now(), command.input.id);
        const issue = this.loadState()?.issues[row.issue_id];
        if (issue) this.reindex(issue.id, 'issue', issue.title, issue.description);
        this.recordOp(revertHlc, 'approval', command.input.id, command.type, {
          id: command.input.id, issueId: row.issue_id, decision: 'revert', before, reverterId: command.actor.id,
        });
      },
      'cycle.create': (command, ctx) => {
        const { hlc, cycleName, cycleStartsAt, cycleEndsAt } = ctx;
        const meta = this.getMeta();
        if (!meta) throw new Error('no workspace');
        const max = (this.db.prepare('SELECT MAX(number) AS n FROM cycles').get() as { n: number | null }).n ?? 0;
        const nowMs = Date.now();
        const cycle: Cycle = {
          id: ulid(), workspaceId: meta.id, teamId: meta.team.id, number: max + 1, name: cycleName,
          startsAt: cycleStartsAt, endsAt: cycleEndsAt, status: 'upcoming', createdAt: nowMs, updatedAt: nowMs,
        };
        this.db.prepare(`INSERT INTO cycles(id,workspace_id,team_id,number,name,starts_at,ends_at,status,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)`).run(cycle.id, cycle.workspaceId, cycle.teamId, cycle.number, cycle.name,
            cycle.startsAt, cycle.endsAt, cycle.status, cycle.createdAt, cycle.updatedAt);
        ctx.setCycleId(cycle.id);
        this.recordOp(hlc, 'cycle', cycle.id, command.type, cycle);
      },
      'cycle.update': (command, ctx) => {
        const { hlc, cycleName, cycleStartsAt, cycleEndsAt } = ctx;
        const row = this.db.prepare('SELECT status FROM cycles WHERE id = ?').get(command.input.id) as
          | { status: Cycle['status'] } | undefined;
        if (!row) throw new Error('cycle not found');
        const status = command.input.status ?? row.status;
        if (status === 'active') {
          this.db.prepare("UPDATE cycles SET status='completed', updated_at=? WHERE status='active' AND id <> ?")
            .run(Date.now(), command.input.id);
        }
        this.db.prepare('UPDATE cycles SET name=?, starts_at=?, ends_at=?, status=?, updated_at=? WHERE id=?')
          .run(cycleName, cycleStartsAt, cycleEndsAt, status, Date.now(), command.input.id);
        ctx.setCycleId(command.input.id);
        const updated = this.getCycle(command.input.id);
        if (updated) this.recordOp(hlc, 'cycle', updated.id, command.type, updated);
      },
      'digest.create': (command, ctx) => {
        const digest = this.insertDigest(command.input);
        ctx.setDigestId(digest.id);
      },
      'digest.resolve': (command, ctx) => {
        const digest = this.resolveDigest(command.input.id, command.input.status);
        if (!digest) throw new Error('digest resolve failed');
        ctx.setDigestId(digest.id);
      },
      'poll.create': (command, ctx) => {
        const { hlc, next, createdPollId } = ctx;
        const poll = createdPollId ? next.value.polls[createdPollId] : undefined;
        if (!poll) throw new Error('poll persistence failed');
        this.db.prepare('INSERT INTO polls(id,issue_id,title,options_json,created_by,created_at) VALUES (?,?,?,?,?,?)')
          .run(poll.id, poll.issueId, poll.title, JSON.stringify(poll.options), this.resolveUser(poll.createdBy), poll.createdAt);
        this.recordOp(hlc, 'poll', poll.id, command.type, poll);
      },
      'poll.vote': (command, ctx) => {
        const { hlc, next } = ctx;
        const vote = next.value.votes[`${command.input.pollId}:${command.actor.id}`];
        if (!vote) throw new Error('vote persistence failed');
        this.db.prepare('INSERT INTO poll_votes(poll_id,actor_id,option_index,created_at) VALUES (?,?,?,?) ON CONFLICT(poll_id,actor_id) DO UPDATE SET option_index=excluded.option_index, created_at=excluded.created_at')
          .run(vote.pollId, vote.actorId, vote.optionIndex, vote.createdAt);
        this.recordOp(hlc, 'poll_vote', `${vote.pollId}:${vote.actorId}`, command.type, vote);
      },
      'review.request': (command, ctx) => {
        const { hlc, next, createdReviewId } = ctx;
        const review = createdReviewId ? next.value.reviews[createdReviewId] : undefined;
        if (!review) throw new Error('review persistence failed');
        this.db.prepare('INSERT INTO reviews(id,issue_id,requested_by,reviewer_id,status,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
          .run(review.id, review.issueId, this.resolveUser(review.requestedBy), review.reviewerId, review.status, review.note, review.createdAt, review.updatedAt);
        this.recordOp(hlc, 'review', review.id, command.type, review);
      },
      'review.decide': (command, ctx) => {
        const { hlc, next } = ctx;
        const review = next.value.reviews[command.input.id];
        if (!review) throw new Error('review persistence failed');
        this.db.prepare('UPDATE reviews SET status=?, note=?, updated_at=? WHERE id=?')
          .run(review.status, review.note, review.updatedAt, review.id);
        this.recordOp(hlc, 'review', review.id, command.type, review);
      },
      'meeting.create': (command, ctx) => {
        const { hlc, next, createdMeetingId } = ctx;
        const meeting = createdMeetingId ? next.value.meetings[createdMeetingId] : undefined;
        if (!meeting) throw new Error('meeting persistence failed');
        this.db.prepare('INSERT INTO meetings(id,title,starts_at,ends_at,issue_id,notes,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)')
          .run(meeting.id, meeting.title, meeting.startsAt, meeting.endsAt, meeting.issueId, meeting.notes, this.resolveUser(meeting.createdBy), meeting.createdAt);
        this.recordOp(hlc, 'meeting', meeting.id, command.type, meeting);
      },
      'meeting.note': (command, ctx) => {
        const { hlc, next } = ctx;
        const meeting = next.value.meetings[command.input.id];
        if (!meeting) throw new Error('meeting persistence failed');
        this.db.prepare('UPDATE meetings SET notes=? WHERE id=?').run(meeting.notes, meeting.id);
        this.recordOp(hlc, 'meeting', meeting.id, command.type, meeting);
      },
      'comment.add': (command, ctx) => {
        const { hlc, next, createdCommentId } = ctx;
        const comment = createdCommentId ? next.value.comments[createdCommentId] : undefined;
        if (!comment) throw new Error('comment persistence failed');
        this.db.prepare('INSERT INTO comments(id,issue_id,author_type,author_id,session_id,body,created_at) VALUES (?,?,?,?,?,?,?)')
          .run(comment.id, comment.issueId, comment.authorType, comment.authorId, comment.sessionId, comment.body, comment.createdAt);
        this.recordOp(hlc, 'comment', comment.id, command.type, comment);
      },
      'doc.create': (command, ctx) => {
        const { hlc, next, createdDocId } = ctx;
        const doc = createdDocId ? next.value.docs[createdDocId] : undefined;
        if (!doc) throw new Error('doc persistence failed');
        this.db.prepare('INSERT INTO documents(id,workspace_id,title,body_md,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
          .run(doc.id, doc.workspaceId, doc.title, doc.bodyMd, this.resolveUser(command.actor.id), doc.createdAt, doc.updatedAt);
        this.reindex(doc.id, 'document', doc.title, doc.bodyMd);
        this.recordOp(hlc, 'document', doc.id, command.type, doc);
      },
      'agent.activity': (command, ctx) => {
        const { hlc, now, before } = ctx;
        const activity: AgentActivity = {
          id: ulid(now), workspaceId: before.workspace.id, issueId: command.input.issueId,
          agentId: command.actor.id, sessionId: command.actor.sessionId ?? null,
          kind: command.input.kind, bodyMd: command.input.bodyMd.trim(),
          status: 'open', createdAt: now, resolvedAt: null,
        };
        this.db.prepare(`INSERT INTO agent_activities(id,workspace_id,issue_id,agent_id,session_id,kind,body_md,status,created_at,resolved_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)`).run(activity.id, activity.workspaceId, activity.issueId, activity.agentId,
          activity.sessionId, activity.kind, activity.bodyMd, activity.status, activity.createdAt, activity.resolvedAt);
        ctx.setAgentActivity(activity);
        this.recordOp(hlc, 'agent_activity', activity.id, command.type, activity);
      },
      'agent.activity.resolve': (command, ctx) => {
        const { hlc, now } = ctx;
        const row = this.db.prepare(`SELECT id,workspace_id,issue_id,agent_id,session_id,kind,body_md,status,created_at,resolved_at,response_md
          FROM agent_activities WHERE id = ?`).get(command.input.id.trim()) as AgentActivityRow | undefined;
        if (!row) throw new Error('activity not found');
        const response = command.input.response.trim();
        const resolved: AgentActivity = {
          ...mapAgentActivity(row), status: 'resolved', response, resolvedAt: now,
        };
        this.db.prepare('UPDATE agent_activities SET status = ?, resolved_at = ?, response_md = ? WHERE id = ?')
          .run('resolved', now, response, resolved.id);
        ctx.setAgentActivity(resolved);
        this.recordOp(hlc, 'agent_activity', resolved.id, command.type, resolved);
      },
      'agent.plan': (command, ctx) => {
        const { hlc, now } = ctx;
        const existing = this.getPlan(command.input.issueId, command.actor.id);
        const previous = new Map(existing.map((step) => [step.stepIndex, step]));
        const normalized = command.input.steps.slice(0, AGENT_PLAN_LIMIT).map((text) => text.trim().slice(0, AGENT_PLAN_STEP_MAX));
        this.writePlan(command.input.issueId, command.actor.id, normalized, command.input.replace === true, previous, {}, now);
        const steps = this.getPlan(command.input.issueId, command.actor.id);
        ctx.setAgentPlan(steps);
        this.recordOp(hlc, 'agent_plan', `${command.input.issueId}:${command.actor.id}`, command.type, {
          issueId: command.input.issueId, agentId: command.actor.id, steps, replace: command.input.replace === true,
        });
      },
      'memory.propose': (command, ctx) => {
        const { hlc, now, before, memoryKey, memoryValue, memorySource, memoryIssueId, memoryTtlDays } = ctx;
        const memory: AgentMemory = {
          id: ulid(now), workspaceId: before.workspace.id, issueId: memoryIssueId,
          key: memoryKey, valueMd: memoryValue, sourceRef: memorySource,
          actorType: command.actor.type, actorId: command.actor.id, sessionId: command.actor.sessionId ?? null,
          status: 'proposed', createdAt: now, expiresAt: now + memoryTtlDays * DAY_MS, decidedAt: null,
        };
        this.db.prepare(`INSERT INTO agent_memories(${this.memoryColumns}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(memory.id, memory.workspaceId, memory.issueId, memory.key, memory.valueMd, memory.sourceRef,
            memory.actorType, memory.actorId, memory.sessionId, memory.status,
            memory.createdAt, memory.expiresAt, memory.decidedAt);
        ctx.setMemory(memory);
        this.recordOp(hlc, 'agent_memory', memory.id, command.type, memory);
      },
      'memory.decide': (command, ctx) => {
        const { hlc, now } = ctx;
        const status: MemoryStatus = command.input.decision === 'accept' ? 'active'
          : command.input.decision === 'reject' ? 'rejected' : 'forgotten';
        this.db.prepare('UPDATE agent_memories SET status = ?, decided_at = ? WHERE id = ?')
          .run(status, now, command.input.id);
        const memory = this.listMemories().find((row) => row.id === command.input.id) ?? null;
        ctx.setMemory(memory);
        this.recordOp(hlc, 'agent_memory', command.input.id, command.type, memory);
      },
      'guidance.save': (command, ctx) => {
        const { hlc, now, guidanceBody } = ctx;
        const guidance = this.insertGuidance(guidanceBody, command.actor.id, hlc, now);
        ctx.setGuidance(guidance);
      },
      'recipe.save': (command, ctx) => {
        const { hlc, now, recipeSave } = ctx;
        if (!recipeSave) throw new Error('recipe validation failed');
        const recipe = this.insertRecipe(recipeSave.name, recipeSave.rulesJson, command.actor.id, hlc, now);
        ctx.setRecipe(recipe);
      },
      'recipe.activate': (command, ctx) => {
        const { hlc, now } = ctx;
        const recipe = this.setActiveRecipe(command.input.id, hlc, now);
        ctx.setRecipe(recipe);
      },
      'board.save': (command, ctx) => {
        const { hlc, next, createdBoardId } = ctx;
        const boardId = command.input.id ?? createdBoardId;
        const board = boardId ? next.value.whiteboards[boardId] : undefined;
        if (!board) throw new Error('board persistence failed');
        if (createdBoardId) {
          this.db.prepare(`INSERT INTO whiteboards(id,workspace_id,title,scene_json,created_by,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?)`).run(board.id, board.workspaceId, board.title, board.sceneJson, this.resolveUser(command.actor.id), board.createdAt, board.updatedAt);
        } else {
          this.db.prepare('UPDATE whiteboards SET title=?, scene_json=?, updated_at=? WHERE id=?')
            .run(board.title, board.sceneJson, board.updatedAt, board.id);
        }
        this.reindex(board.id, 'whiteboard', board.title, extractSceneText(board.sceneJson));
        this.recordOp(hlc, 'whiteboard', board.id, command.type, board);
      },
    } satisfies CommandApplierMap;
    Object.setPrototypeOf(commandAppliers, null);
    this.commandAppliers = commandAppliers as Partial<Record<Command['type'], CommandApplier>>;
  }

  private ensureColumn(table: string, column: string, ddl: string): void {
    const columns = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((entry) => entry.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    }
  }

  /**
   * Bring any earlier build up to date. Every step is idempotent, so a replica
   * that already has the DDL but no ledger row simply records the step.
   */
  private applySchemaSteps(): void {
    const ledger = this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();
    if (!ledger) {
      this.schemaMismatches.push('schema_migrations table missing');
      return;
    }
    for (const step of SCHEMA_STEPS) {
      const checksum = schemaChecksum(step);
      const recorded = this.db.prepare('SELECT checksum FROM schema_migrations WHERE version = ?').get(step.version) as
        | { checksum: string } | undefined;
      if (recorded) {
        if (recorded.checksum !== checksum) this.schemaMismatches.push(`${step.name} (v${step.version})`);
        continue;
      }
      this.db.transaction(() => {
        if ('sql' in step) this.db.exec(step.sql);
        else for (const [table, column, ddl] of step.columns) this.ensureColumn(table, column, ddl);
        this.db.prepare('INSERT INTO schema_migrations(version,applied_at,checksum) VALUES (?,?,?)')
          .run(step.version, Date.now(), checksum);
        this.db.pragma(`user_version = ${step.version}`);
      })();
    }
  }

  /** Query-plan detail for perf diagnostics; never takes user input from the renderer. */
  explain(sql: string): string[] {
    return (this.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as Array<{ detail: string }>).map((row) => row.detail);
  }

  /** Ledger state for diagnostics and replica compatibility checks. */
  schemaHealth(): SchemaHealth {
    const rows = this.db.prepare('SELECT version,applied_at,checksum FROM schema_migrations ORDER BY version').all() as Array<{
      version: number; applied_at: number; checksum: string;
    }>;
    const names = new Map<number, string>([[1, 'initial'], ...SCHEMA_STEPS.map((step) => [step.version, step.name] as const)]);
    const expected = new Map(SCHEMA_STEPS.map((step) => [step.version, schemaChecksum(step)] as const));
    const mismatches = [...this.schemaMismatches];
    for (const row of rows) {
      const want = expected.get(row.version);
      if (want && want !== row.checksum) mismatches.push(`${names.get(row.version) ?? `v${row.version}`} (v${row.version})`);
    }
    const versionRow = this.db.pragma('user_version') as { user_version?: number } | undefined;
    return {
      userVersion: versionRow?.user_version ?? 0,
      records: rows.map((row) => ({ version: row.version, name: names.get(row.version) ?? `v${row.version}`, checksum: row.checksum, appliedAt: row.applied_at })),
      mismatches: [...new Set(mismatches)],
    };
  }

  /** Simulate an older build by dropping the post-init ledger; data is untouched. */
  forgetSchemaLedger(): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM schema_migrations WHERE version > 1').run();
      this.db.pragma('user_version = 1');
    })();
    this.schemaMismatches.length = 0;
  }

  private migrate(): void {
    const versionRow = this.db.pragma('user_version') as { user_version?: number } | undefined;
    const version = versionRow?.user_version ?? 0;
    if (version >= 1) return;
    // Keep a restorable copy before the first DDL touches an older workspace.
    // A brand-new empty database cannot be backed up with VACUUM INTO; ignore
    // that case rather than blocking first run.
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      this.backup(path.join(path.dirname(this.file), 'backups', `pre-migrate-${stamp}.db`));
    } catch { /* new or unreadable workspace: migration still proceeds */ }
    const file = new URL('../src/migrations/0001_init.sql', import.meta.url);
    const sql = fs.readFileSync(file, 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    this.db.transaction(() => {
      this.db.exec(sql);
      this.db.prepare('INSERT OR REPLACE INTO schema_migrations(version, applied_at, checksum) VALUES (1,?,?)').run(Date.now(), checksum);
      this.db.pragma('user_version = 1');
    })();
  }

  static createWorkspace(directory: string, name: string, actor: Actor): PurlinDb {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const db = new PurlinDb(path.join(directory, 'purlin.db'));
    if (db.getMeta()) return db;
    const now = Date.now();
    const workspaceId = ulid(now);
    const teamId = ulid(now + 1);
    const userId = actor.id;
    db.db.transaction(() => {
      db.db.prepare(`INSERT INTO workspaces(id,name,slug,created_at) VALUES (?,?,?,?)`).run(workspaceId, name, name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'workspace', now);
      db.db.prepare(`INSERT INTO teams(id,workspace_id,key,name,next_number,created_at) VALUES (?,?,?,?,1,?)`).run(teamId, workspaceId, 'PUR', 'Purlin', now);
      db.db.prepare(`INSERT INTO users(id,display_name,is_local,created_at) VALUES (?,?,1,?)`).run(userId, actor.id === 'local' ? 'You' : actor.id, now);
      db.db.prepare(`INSERT INTO workspace_members(workspace_id,user_id,role,joined_at) VALUES (?,?,'owner',?)`).run(workspaceId, userId, now);
      db.db.prepare(`INSERT INTO devices(id,workspace_id,name,platform,public_key,created_at) VALUES (?,?,?,'cli','',?)`).run(ulid(now + 2), workspaceId, 'local', now);
      const insertState = db.db.prepare(`INSERT INTO states(id,team_id,name,category,color,position,is_default) VALUES (?,?,?,?,?,?,?)`);
      DEFAULT_STATES.forEach((s, i) => insertState.run(ulid(now + 10 + i), teamId, s.name, s.category, s.color, s.position, i === 0 ? 1 : 0));
    })();
    return db;
  }

  getMeta(): WorkspaceMeta | null {
    const ws = this.db.prepare('SELECT id,name,slug FROM workspaces LIMIT 1').get() as { id: string; name: string; slug: string } | undefined;
    if (!ws) return null;
    const team = this.db.prepare('SELECT id,key,name,next_number FROM teams LIMIT 1').get() as { id: string; key: string; name: string; next_number: number };
    const states = this.db.prepare('SELECT id,team_id,name,category,color,position FROM states ORDER BY position').all() as Array<{ id: string; team_id: string; name: string; category: StateCategory; color: string; position: number }>;
    return {
      id: ws.id, name: ws.name, slug: ws.slug,
      team: { id: team.id, key: team.key, name: team.name, nextNumber: team.next_number },
      states: states.map(s => ({ id: s.id, teamId: s.team_id, name: s.name, category: s.category, color: s.color, position: s.position })),
    };
  }

  hasAccount(): boolean {
    return Boolean(this.getAccount());
  }

  getAccount(): Account | null {
    const row = this.db.prepare('SELECT id,email,display_name,password_hash,salt,created_at,last_login_at FROM accounts LIMIT 1').get() as {
      id: string; email: string; display_name: string; password_hash: string; salt: string; created_at: number; last_login_at: number | null;
    } | undefined;
    return row ? {
      id: row.id, email: row.email, displayName: row.display_name,
      passwordHash: row.password_hash, salt: row.salt,
      createdAt: row.created_at, lastLoginAt: row.last_login_at,
    } : null;
  }

  createAccount(displayName: string, email: string, passwordHash: string, salt: string): Account {
    if (this.getAccount()) throw new Error('This workspace already has an account');
    const id = ulid();
    const now = Date.now();
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO accounts(id,email,display_name,password_hash,salt,created_at) VALUES (?,?,?,?,?,?)')
        .run(id, email.trim().toLowerCase(), displayName.trim(), passwordHash, salt, now);
      const user = this.db.prepare('SELECT id FROM users WHERE is_local = 1 LIMIT 1').get() as { id: string } | undefined;
      if (user) {
        this.db.prepare('UPDATE users SET display_name = ?, email = ? WHERE id = ?').run(displayName.trim(), email.trim().toLowerCase(), user.id);
      } else {
        this.db.prepare('INSERT INTO users(id,display_name,email,is_local,created_at) VALUES (?,?,?,1,?)')
          .run('local', displayName.trim(), email.trim().toLowerCase(), now);
      }
    })();
    return this.getAccount()!;
  }

  touchAccountLogin(): void {
    this.db.prepare('UPDATE accounts SET last_login_at = ?').run(Date.now());
  }

  renameWorkspace(name: string): void {
    const trimmed = name.trim().slice(0, 80) || 'Purlin';
    const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';
    this.db.prepare('UPDATE workspaces SET name = ?, slug = ?').run(trimmed, slug);
  }

  /** Add a paired hub device as a roster member. The device id is the member id. */
  importHubDevice(deviceId: string, name: string): boolean {
    const id = String(deviceId ?? '').trim();
    if (!id) return false;
    const now = Date.now();
    if (!this.db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) {
      this.db.prepare(`INSERT INTO users(id,display_name,email,is_local,created_at) VALUES (?,?,?,0,?)`)
        .run(id, String(name ?? id).trim().slice(0, 80) || id, `${id}@hub.local`, now);
    }
    this.db.prepare(`INSERT OR IGNORE INTO workspace_members(workspace_id,user_id,role,joined_at) VALUES (?,?,'member',?)`)
      .run(this.getMeta()?.id ?? '', id, now);
    return true;
  }

  listMembers(workspaceId = this.getMeta()?.id ?? ''): Member[] {
    const rows = this.db.prepare(`SELECT u.id,u.display_name,u.email,u.is_local,COALESCE(m.role,'member') AS role
      FROM workspace_members m JOIN users u ON u.id = m.user_id
      WHERE m.workspace_id = ? ORDER BY u.is_local DESC, u.display_name`).all(workspaceId) as Array<{
        id: string; display_name: string; email: string | null; is_local: number; role: string;
      }>;
    return rows.map((row) => ({ id: row.id, displayName: row.display_name, email: row.email, role: row.role, isLocal: row.is_local === 1 }));
  }

  loadState(): DomainState | null {
    const workspace = this.getMeta();
    if (!workspace) return null;
    const issueRows = this.db.prepare('SELECT * FROM issues WHERE deleted_at IS NULL ORDER BY sort_order').all() as IssueRow[];
    const decisionRows = this.db.prepare('SELECT * FROM decisions WHERE deleted_at IS NULL ORDER BY updated_at DESC').all() as DecisionRow[];
    const boardRows = this.db.prepare('SELECT id,workspace_id,title,scene_json,created_at,updated_at FROM whiteboards WHERE deleted_at IS NULL ORDER BY updated_at DESC').all() as WhiteboardRow[];
    const docRows = this.db.prepare('SELECT id,workspace_id,title,body_md,created_at,updated_at FROM documents WHERE deleted_at IS NULL ORDER BY updated_at DESC').all() as DocRow[];
    const commentRows = this.db.prepare('SELECT id,issue_id,author_type,author_id,session_id,body,created_at FROM comments WHERE deleted_at IS NULL ORDER BY created_at').all() as CommentRow[];
    return {
      workspace,
      issues: Object.fromEntries(issueRows.map(r => [r.id, mapIssue(r)])),
      decisions: Object.fromEntries(decisionRows.map(r => [r.id, mapDecision(r)])),
      whiteboards: Object.fromEntries(boardRows.map(r => [r.id, mapWhiteboard(r)])),
      docs: Object.fromEntries(docRows.map(r => [r.id, mapDoc(r)])),
      comments: Object.fromEntries(commentRows.map(r => [r.id, mapComment(r)])),
      claims: Object.fromEntries((this.db.prepare('SELECT issue_id,agent_id,session_id,claimed_at,heartbeat_at FROM issue_claims').all() as Array<{ issue_id: string; agent_id: string; session_id: string; claimed_at: number; heartbeat_at: number }>).map((r) => [r.issue_id, { issueId: r.issue_id, agentId: r.agent_id, sessionId: r.session_id, claimedAt: r.claimed_at, heartbeatAt: r.heartbeat_at }])),
      handoffs: Object.fromEntries((this.db.prepare('SELECT issue_id,tried,failed,next,open_questions,author_id,updated_at FROM handoffs').all() as Array<{ issue_id: string; tried: string; failed: string; next: string; open_questions: string; author_id: string; updated_at: number }>).map((r) => [r.issue_id, { issueId: r.issue_id, tried: r.tried, failed: r.failed, next: r.next, openQuestions: r.open_questions, authorId: r.author_id, updatedAt: r.updated_at }])),
      approvals: Object.fromEntries((this.db.prepare('SELECT id,issue_id,actor_id,patch_json,status,created_at,before_json,approver_id,decided_at,reverted_at FROM approvals').all() as Array<{ id: string; issue_id: string; actor_id: string; patch_json: string; status: Approval['status']; created_at: number; before_json: string | null; approver_id: string | null; decided_at: number | null; reverted_at: number | null }>).map((r) => [r.id, { id: r.id, issueId: r.issue_id, actorId: r.actor_id, patchJson: r.patch_json, status: r.status, createdAt: r.created_at, beforeJson: r.before_json, approverId: r.approver_id, decidedAt: r.decided_at, revertedAt: r.reverted_at }])),
      polls: Object.fromEntries(this.listPolls().map((poll) => [poll.id, poll])),
      votes: Object.fromEntries(this.listVotes().map((vote) => [`${vote.pollId}:${vote.actorId}`, vote])),
      reviews: Object.fromEntries(this.listReviews().map((review) => [review.id, review])),
      meetings: Object.fromEntries(this.listMeetings().map((meeting) => [meeting.id, meeting])),
      agentActivities: Object.fromEntries((this.db.prepare('SELECT id,workspace_id,issue_id,agent_id,session_id,kind,body_md,status,created_at,resolved_at,response_md FROM agent_activities').all() as AgentActivityRow[]).map((r) => [r.id, mapAgentActivity(r)])),
    };
  }

  bootstrap(limit = Number.POSITIVE_INFINITY): BootstrapPayload | null {
    const state = this.loadState();
    if (!state) return null;
    const issues = Object.values(state.issues).slice(0, limit);
    const counts = Object.fromEntries(STATE_CATEGORIES.map(c => [c, 0])) as Record<StateCategory, number>;
    for (const issue of Object.values(state.issues)) {
      const category = state.workspace.states.find(s => s.id === issue.stateId)?.category;
      if (category) counts[category] += 1;
    }
    const pending = (this.db.prepare('SELECT COUNT(*) AS n FROM outbox').get() as { n: number }).n;
    return {
      workspace: state.workspace,
      issues,
      decisions: Object.values(state.decisions),
      whiteboards: Object.values(state.whiteboards),
      claims: this.listClaims(),
      approvals: this.pendingApprovals(),
      presence: this.listPresence(),
      conflicts: (this.db.prepare('SELECT COUNT(*) AS n FROM conflicts WHERE resolved_at IS NULL').get() as { n: number }).n,
      counts,
      pending,
    };
  }

  listIssues(): Issue[] {
    const rows = this.db.prepare('SELECT * FROM issues WHERE deleted_at IS NULL ORDER BY sort_order').all() as IssueRow[];
    return rows.map(mapIssue);
  }

  /** Point lookup by stable id or human identifier; avoids scanning the workspace. */
  findIssueByRef(ref: string): Issue | null {
    const row = this.db.prepare('SELECT * FROM issues WHERE deleted_at IS NULL AND (id = ? OR identifier = ?) LIMIT 1')
      .get(ref, ref) as IssueRow | undefined;
    return row ? mapIssue(row) : null;
  }

  listDecisions(): Decision[] {
    const rows = this.db.prepare('SELECT * FROM decisions WHERE deleted_at IS NULL ORDER BY updated_at DESC').all() as DecisionRow[];
    return rows.map(mapDecision);
  }

  private resolveUser(actorId: string): string {
    const workspaceId = this.getMeta()?.id ?? '';
    // Attribution must name a member of *this* workspace; a user row that only
    // belongs to another workspace is not a valid author here.
    const found = this.db.prepare(`SELECT u.id FROM users u JOIN workspace_members m ON m.user_id = u.id
      WHERE m.workspace_id = ? AND u.id = ?`).get(workspaceId, actorId) as { id: string } | undefined;
    if (found) return found.id;
    // The hub/legacy path (e.g. 'hub' actors) still maps to the first member of
    // this workspace, never to a member of another workspace.
    const owner = this.db.prepare(`SELECT m.user_id FROM workspace_members m JOIN users u ON u.id = m.user_id
      WHERE m.workspace_id = ? ORDER BY u.is_local DESC, m.joined_at ASC, m.user_id ASC LIMIT 1`)
      .get(workspaceId) as { user_id: string } | undefined;
    if (owner) return owner.user_id;
    const user = this.db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string } | undefined;
    if (!user) throw new Error('no user in workspace');
    return user.id;
  }

  upsertPresence(agentId: string, name: string, state: AgentPresence['state'], issueId: string | null, lastMessage: string, updatedAt = Date.now(), icon?: string): void {
    const existing = this.db.prepare('SELECT icon FROM agent_presence WHERE agent_id = ?').get(agentId) as { icon: string } | undefined;
    const chosen = icon ?? existing?.icon ?? 'fi-e';
    this.db.prepare(`INSERT INTO agent_presence(agent_id,name,state,issue_id,last_message,updated_at,icon) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(agent_id) DO UPDATE SET name=excluded.name, state=excluded.state, issue_id=excluded.issue_id, last_message=excluded.last_message, updated_at=excluded.updated_at, icon=excluded.icon`)
      .run(agentId, name, state, issueId, lastMessage, updatedAt, chosen);
  }

  listPresence(): AgentPresence[] {
    return (this.db.prepare('SELECT agent_id,name,state,issue_id,last_message,updated_at,icon FROM agent_presence ORDER BY updated_at DESC').all() as Array<{ agent_id: string; name: string; state: AgentPresence['state']; issue_id: string | null; last_message: string; updated_at: number; icon: string }>)
      .map((row) => ({
        agentId: row.agent_id, name: row.name, state: row.state, issueId: row.issue_id,
        lastMessage: row.last_message, updatedAt: row.updated_at, icon: row.icon,
        stale: row.state !== 'idle' && row.state !== 'done' && Date.now() - row.updated_at > CLAIM_LIVE_MS,
      }));
  }

  listClaims(): Array<{ issueId: string; agentId: string; sessionId: string; claimedAt: number; heartbeatAt: number }> {
    return (this.db.prepare('SELECT issue_id,agent_id,session_id,claimed_at,heartbeat_at FROM issue_claims').all() as Array<{ issue_id: string; agent_id: string; session_id: string; claimed_at: number; heartbeat_at: number }>)
      .map((r) => ({ issueId: r.issue_id, agentId: r.agent_id, sessionId: r.session_id, claimedAt: r.claimed_at, heartbeatAt: r.heartbeat_at }));
  }

  pendingApprovals(): Array<{ id: string; issueId: string; actorId: string; patchJson: string; createdAt: number }> {
    return (this.db.prepare("SELECT id,issue_id,actor_id,patch_json,created_at FROM approvals WHERE status='pending' ORDER BY created_at").all() as Array<{ id: string; issue_id: string; actor_id: string; patch_json: string; created_at: number }>)
      .map((r) => ({ id: r.id, issueId: r.issue_id, actorId: r.actor_id, patchJson: r.patch_json, createdAt: r.created_at }));
  }

  createApproval(issueId: string, actorId: string, patch: Record<string, unknown>, createdAt = Date.now()): string {
    const id = ulid();
    this.db.prepare('INSERT INTO approvals(id,issue_id,actor_id,patch_json,status,created_at) VALUES (?,?,?,?,?,?)')
      .run(id, issueId, actorId, JSON.stringify(patch), 'pending', createdAt);
    return id;
  }

  /**
   * Local decision latency (proposal created → human decided), nearest-rank
   * p50/p95. This is a proxy for the full approval loop; propagation time to
   * other replicas is not included.
   */
  approvalLatency(): { count: number; p50Ms: number; p95Ms: number } {
    const rows = this.db.prepare(`SELECT created_at, decided_at FROM approvals
      WHERE decided_at IS NOT NULL AND decided_at >= created_at`).all() as Array<{ created_at: number; decided_at: number }>;
    const values = rows.map((row) => row.decided_at - row.created_at).sort((a, b) => a - b);
    if (!values.length) return { count: 0, p50Ms: 0, p95Ms: 0 };
    const percentile = (p: number) => values[Math.min(values.length - 1, Math.max(0, Math.ceil(p * values.length) - 1))]!;
    return { count: values.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
  }

  private getCycle(id: string): Cycle | null {
    const r = this.db.prepare(`SELECT id,workspace_id,team_id,number,name,starts_at,ends_at,status,created_at,updated_at
      FROM cycles WHERE id = ?`).get(id) as {
        id: string; workspace_id: string; team_id: string; number: number; name: string;
        starts_at: number; ends_at: number; status: Cycle['status']; created_at: number; updated_at: number;
      } | undefined;
    return r ? {
      id: r.id, workspaceId: r.workspace_id, teamId: r.team_id, number: r.number, name: r.name,
      startsAt: r.starts_at, endsAt: r.ends_at, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
    } : null;
  }

  private getDigest(id: string): Digest | null {
    const r = this.db.prepare(`SELECT id,workspace_id,kind,schedule_key,window_start,window_end,body_md,
      proposal_json,status,created_at,resolved_at FROM digests WHERE id = ?`).get(id) as {
        id: string; workspace_id: string; kind: Digest['kind']; schedule_key: string;
        window_start: number; window_end: number; body_md: string; proposal_json: string;
        status: DigestStatus; created_at: number; resolved_at: number | null;
      } | undefined;
    return r ? {
      id: r.id, workspaceId: r.workspace_id, kind: r.kind, scheduleKey: r.schedule_key,
      windowStart: r.window_start, windowEnd: r.window_end, bodyMd: r.body_md,
      proposalJson: r.proposal_json, status: r.status, createdAt: r.created_at, resolvedAt: r.resolved_at,
    } : null;
  }

  listCycles(): Cycle[] {
    const rows = this.db.prepare(`SELECT id,workspace_id,team_id,number,name,starts_at,ends_at,status,created_at,updated_at
      FROM cycles ORDER BY number`).all() as Array<{
        id: string; workspace_id: string; team_id: string; number: number; name: string;
        starts_at: number; ends_at: number; status: Cycle['status']; created_at: number; updated_at: number;
      }>;
    return rows.map((r) => ({
      id: r.id, workspaceId: r.workspace_id, teamId: r.team_id, number: r.number, name: r.name,
      startsAt: r.starts_at, endsAt: r.ends_at, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
    }));
  }

  cycleProgress(cycleId: string): { total: number; done: number; estimate: number } {
    const row = this.db.prepare(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN s.category = 'completed' THEN 1 ELSE 0 END) AS done,
      SUM(COALESCE(i.estimate, 0)) AS estimate
      FROM issues i LEFT JOIN states s ON s.id = i.state_id WHERE i.cycle_id = ?`).get(cycleId) as {
        total: number; done: number | null; estimate: number | null;
      };
    return { total: Number(row.total ?? 0), done: Number(row.done ?? 0), estimate: Number(row.estimate ?? 0) };
  }

  listDigests(): Digest[] {
    const rows = this.db.prepare(`SELECT id,workspace_id,kind,schedule_key,window_start,window_end,body_md,
      proposal_json,status,created_at,resolved_at FROM digests ORDER BY created_at DESC`).all() as Array<{
        id: string; workspace_id: string; kind: Digest['kind']; schedule_key: string;
        window_start: number; window_end: number; body_md: string; proposal_json: string;
        status: DigestStatus; created_at: number; resolved_at: number | null;
      }>;
    return rows.map((r) => ({
      id: r.id, workspaceId: r.workspace_id, kind: r.kind, scheduleKey: r.schedule_key,
      windowStart: r.window_start, windowEnd: r.window_end, bodyMd: r.body_md,
      proposalJson: r.proposal_json, status: r.status, createdAt: r.created_at, resolvedAt: r.resolved_at,
    }));
  }

  lastDigestRun(scheduleKey: string): number | null {
    const row = this.db.prepare('SELECT MAX(window_start) AS n FROM digests WHERE schedule_key = ?').get(scheduleKey) as { n: number | null };
    return row.n ?? null;
  }

  private insertDigest(input: DigestCreateInput): Digest {
    const meta = this.getMeta();
    if (!meta) throw new Error('no workspace');
    const id = ulid();
    const createdAt = Date.now();
    const proposalJson = JSON.stringify(Array.isArray(input.proposalJson) ? input.proposalJson : []);
    const written = this.db.prepare(`INSERT OR IGNORE INTO digests(id,workspace_id,kind,schedule_key,window_start,window_end,
      body_md,proposal_json,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(id, meta.id, input.kind, input.scheduleKey, input.windowStart, input.windowEnd,
        input.bodyMd, proposalJson, 'pending', createdAt) as { changes: number };
    const existing = this.db.prepare('SELECT * FROM digests WHERE schedule_key = ? AND window_start = ?')
      .get(input.scheduleKey, input.windowStart) as { id: string } | undefined;
    const digest = this.getDigest(existing?.id ?? id);
    if (!digest) throw new Error('digest persistence failed');
    // Emit the op here, not only in dispatch: the scheduler calls this directly.
    if (written.changes > 0) {
      const hlc = serializeHlc(nowHlc('local'));
      this.recordOp(hlc, 'digest', digest.id, 'digest.create', digest);
    }
    return digest;
  }

  createDigest(input: DigestCreateInput): Digest {
    return this.insertDigest(input);
  }

  resolveDigest(id: string, status: DigestStatus): Digest | null {
    const row = this.db.prepare('SELECT 1 FROM digests WHERE id = ?').get(id);
    if (!row) return null;
    this.db.prepare('UPDATE digests SET status = ?, resolved_at = ? WHERE id = ?').run(status, Date.now(), id);
    const digest = this.getDigest(id);
    if (digest) {
      const hlc = serializeHlc(nowHlc('local'));
      this.recordOp(hlc, 'digest', digest.id, 'digest.resolve', digest);
    }
    return digest;
  }

  /** Decided approvals, newest first. Reverted rows stay visible for accountability. */
  listApprovalHistory(limit = 25): ApprovalHistoryEntry[] {
    const rows = this.db.prepare(`SELECT id,issue_id,actor_id,patch_json,status,created_at,before_json,approver_id,decided_at,reverted_at
      FROM approvals WHERE status <> 'pending' ORDER BY decided_at DESC, created_at DESC LIMIT ?`).all(limit) as Array<{
        id: string; issue_id: string; actor_id: string; patch_json: string; status: string;
        created_at: number; before_json: string | null; approver_id: string | null; decided_at: number | null; reverted_at: number | null;
      }>;
    return rows.map((r) => ({
      id: r.id, issueId: r.issue_id, actorId: r.actor_id, patchJson: r.patch_json, status: r.status,
      createdAt: r.created_at, beforeJson: r.before_json, approverId: r.approver_id,
      decidedAt: r.decided_at, revertedAt: r.reverted_at,
    }));
  }

  /**
   * State ids are workspace-local. Resolve by id, then by the state name
   * carried in replicated approval payloads. An unknown state is NOT mapped to
   * the first state: the caller records a conflict and preserves current data.
   */
  private localStateId(value: unknown): string | null {
    const key = typeof value === 'string' ? value : '';
    if (!key) return null;
    if (this.db.prepare('SELECT 1 FROM states WHERE id = ?').get(key)) return key;
    const byName = this.db.prepare('SELECT id FROM states WHERE name = ? ORDER BY position LIMIT 1').get(key) as { id: string } | undefined;
    return byName?.id ?? null;
  }

  /** Surface an unresolved workflow-state mapping as a reviewable conflict. */
  private recordStateConflict(issueId: string, remoteState: string, hlc: string): void {
    const row = this.db.prepare('SELECT hlc,state_id FROM issues WHERE id = ?').get(issueId) as { hlc: string | null; state_id: string } | undefined;
    const name = typeof remoteState === 'string'
      ? (this.db.prepare('SELECT name FROM states WHERE id = ?').get(remoteState) as { name: string } | undefined)?.name ?? remoteState
      : remoteState;
    this.db.prepare(`INSERT INTO conflicts(id,entity_type,entity_id,field,local_value,remote_value,local_hlc,remote_hlc,device_id,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
      ulid(), 'issue', issueId, 'state',
      row?.state_id ? JSON.stringify({ stateId: row.state_id }) : null,
      JSON.stringify({ stateName: name }),
      row?.hlc ?? '', hlc, parseHlc(hlc).deviceId, Date.now(),
    );
  }

  private applyApprovalPatch(issueId: string, patch: Record<string, unknown>, hlc: string, resolveState = false): void {
    const fields: string[] = [];
    const values: unknown[] = [];
    for (const [key, column] of Object.entries(APPROVAL_PATCH_COLUMNS)) {
      if (patch[key] === undefined) continue;
      let value: unknown = patch[key];
      if (key === 'labels') value = JSON.stringify(patch[key]);
      if (key === 'stateId' && resolveState) {
        const requested = patch.stateName ?? patch[key];
        const resolved = this.localStateId(requested);
        if (!resolved) {
          this.recordStateConflict(issueId, String(requested ?? ''), hlc);
          continue; // preserve the existing state until the mismatch is resolved
        }
        value = resolved;
      }
      fields.push(`${column} = ?`);
      values.push(value);
    }
    if (!fields.length) return;
    this.db.prepare(`UPDATE issues SET ${fields.join(', ')}, version = version + 1, updated_at = ?, hlc = ? WHERE id = ?`)
      .run(...values, Date.now(), hlc, issueId);
  }

  private restoreIssueFields(issueId: string, before: Record<string, unknown>, hlc: string, resolveState = false): void {
    const fields: string[] = [];
    const values: unknown[] = [];
    for (const column of REVERT_FIELDS) {
      let value: unknown = before[column] ?? null;
      if (column === 'state_id' && resolveState) {
        const requested = before.stateName ?? before[column];
        const resolved = this.localStateId(requested);
        if (!resolved) {
          this.recordStateConflict(issueId, String(requested ?? ''), hlc);
          continue; // keep the current state rather than guessing
        }
        value = resolved;
      }
      fields.push(`${column} = ?`);
      values.push(value);
    }
    this.db.prepare(`UPDATE issues SET ${fields.join(', ')}, version = version + 1, updated_at = ?, hlc = ? WHERE id = ?`)
      .run(...values, Date.now(), hlc, issueId);
  }

  listFrameComments(boardId: string): FrameComment[] {
    return (this.db.prepare('SELECT id,board_id,frame_id,author_type,author_id,body,created_at,resolved_at FROM frame_comments WHERE board_id = ? ORDER BY created_at').all(boardId) as Array<{ id: string; board_id: string; frame_id: string; author_type: string; author_id: string; body: string; created_at: number; resolved_at: number | null }>)
      .map((r) => ({ id: r.id, boardId: r.board_id, frameId: r.frame_id, authorType: r.author_type, authorId: r.author_id, body: r.body, createdAt: r.created_at, resolvedAt: r.resolved_at }));
  }

  resolveFrameComment(id: string): void {
    this.db.prepare('UPDATE frame_comments SET resolved_at = ? WHERE id = ?').run(Date.now(), id);
  }

  listConflicts(): Array<Record<string, unknown>> {
    return this.db.prepare('SELECT id,entity_type,entity_id,field,local_value,remote_value,local_hlc,remote_hlc,device_id,created_at FROM conflicts WHERE resolved_at IS NULL ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  }

  resolveConflict(id: string, resolution: 'local' | 'remote' | 'merged'): void {
    const conflict = this.db.prepare(`SELECT entity_type, entity_id, remote_value, remote_hlc FROM conflicts WHERE id = ?`).get(id) as {
      entity_type: string; entity_id: string; remote_value: string | null; remote_hlc: string;
    } | undefined;
    if (!conflict) return;
    const resolutionHlc = serializeHlc(nowHlc('local', parseHlc(conflict.remote_hlc)));
    if (resolution !== 'local' && conflict.remote_value) {
      const payload = JSON.parse(conflict.remote_value) as Record<string, unknown>;
      const entityId = conflict.entity_id;
      if (conflict.entity_type === 'issue') {
        this.db.prepare(`UPDATE issues SET title=?, description=?, state_id=?, priority=?, assignee_id=?, labels_json=?,
          estimate=?, start_at=?, due_at=?, version=?, updated_at=?, hlc=? WHERE id=?`).run(
          payload.title ?? 'Untitled', payload.description ?? '',
          payload.stateId ?? (this.db.prepare('SELECT state_id FROM issues WHERE id = ?').get(entityId) as { state_id: string } | undefined)?.state_id ?? '',
          payload.priority ?? 0, payload.assigneeId ?? null,
          JSON.stringify(Array.isArray(payload.labels) ? payload.labels : []),
          payload.estimate ?? null, payload.startAt ?? null, payload.dueAt ?? null,
          payload.version ?? 1, payload.updatedAt ?? Date.now(), resolutionHlc, entityId,
        );
        this.reindex(entityId, 'issue', String(payload.title ?? ''), String(payload.description ?? ''));
        const issue = this.loadState()?.issues[entityId];
        if (issue) this.recordOp(resolutionHlc, 'issue', entityId, 'conflict.resolve', issue);
      } else if (conflict.entity_type === 'poll') {
        this.db.prepare('UPDATE polls SET title=?, options_json=? WHERE id=?').run(
          payload.title ?? '', JSON.stringify(Array.isArray(payload.options) ? payload.options : []), entityId);
      } else if (conflict.entity_type === 'review') {
        this.db.prepare('UPDATE reviews SET status=?, note=?, updated_at=? WHERE id=?').run(
          payload.status ?? 'requested', payload.note ?? '', payload.updatedAt ?? Date.now(), entityId);
      } else if (conflict.entity_type === 'meeting') {
        this.db.prepare('UPDATE meetings SET title=?, starts_at=?, ends_at=?, notes=? WHERE id=?').run(
          payload.title ?? '', payload.startsAt ?? Date.now(), payload.endsAt ?? Date.now(), payload.notes ?? '', entityId);
      }
    }
    if (resolution === 'local' && conflict.entity_type === 'issue') {
      const issue = this.loadState()?.issues[conflict.entity_id];
      if (issue) this.recordOp(resolutionHlc, 'issue', issue.id, 'conflict.resolve', issue);
    }
    this.db.prepare('UPDATE conflicts SET resolved_at = ?, resolution = ? WHERE id = ?').run(Date.now(), resolution, id);
  }

  listRelations(): Relation[] {
    return (this.db.prepare('SELECT id,source_id,target_id,type,created_at FROM issue_relations').all() as Array<{ id: string; source_id: string; target_id: string; type: string; created_at: number }>)
      .map((r) => ({ id: r.id, sourceId: r.source_id, targetId: r.target_id, type: r.type, createdAt: r.created_at }));
  }

  getHandoff(issueId: string): Handoff | null {
    const row = this.db.prepare('SELECT issue_id,tried,failed,next,open_questions,author_id,updated_at FROM handoffs WHERE issue_id = ?').get(issueId) as { issue_id: string; tried: string; failed: string; next: string; open_questions: string; author_id: string; updated_at: number } | undefined;
    return row ? { issueId: row.issue_id, tried: row.tried, failed: row.failed, next: row.next, openQuestions: row.open_questions, authorId: row.author_id, updatedAt: row.updated_at } : null;
  }

  listActivity(actorId?: string): Array<Record<string, unknown>> {
    const rows = actorId
      ? this.db.prepare('SELECT actor_type,actor_id,entity_type,entity_id,verb,created_at FROM activities WHERE actor_id = ? ORDER BY created_at DESC LIMIT 100').all(actorId)
      : this.db.prepare('SELECT actor_type,actor_id,entity_type,entity_id,verb,created_at FROM activities ORDER BY created_at DESC LIMIT 100').all();
    return rows as Array<Record<string, unknown>>;
  }

  /** Typed agent feed, newest first. Bounded so an agent cannot grow an infinite log. */
  listAgentActivities(issueId?: string, limit = AGENT_ACTIVITY_LIMIT): AgentActivity[] {
    const columns = 'id,workspace_id,issue_id,agent_id,session_id,kind,body_md,status,created_at,resolved_at,response_md';
    const rows = issueId
      ? this.db.prepare(`SELECT ${columns} FROM agent_activities WHERE issue_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`).all(issueId, Math.min(limit, AGENT_ACTIVITY_LIMIT))
      : this.db.prepare(`SELECT ${columns} FROM agent_activities ORDER BY created_at DESC, id DESC LIMIT ?`).all(Math.min(limit, AGENT_ACTIVITY_LIMIT));
    return (rows as AgentActivityRow[]).map(mapAgentActivity);
  }

  /** Agent questions awaiting a human answer — the decision queue's elicitation section. */
  listPendingElicitations(): AgentActivity[] {
    const rows = this.db.prepare(`SELECT id,workspace_id,issue_id,agent_id,session_id,kind,body_md,status,created_at,resolved_at,response_md
      FROM agent_activities WHERE kind = 'elicitation' AND status = 'open'
      ORDER BY created_at DESC, id DESC LIMIT ?`).all(AGENT_ACTIVITY_LIMIT) as AgentActivityRow[];
    return rows.map(mapAgentActivity);
  }

  /** A single elicitation with its answer and age, so an agent can judge staleness. */
  getElicitation(id: string): (AgentActivity & { ageMs: number }) | null {
    const columns = 'id,workspace_id,issue_id,agent_id,session_id,kind,body_md,status,created_at,resolved_at,response_md';
    const row = this.db.prepare(`SELECT ${columns} FROM agent_activities WHERE id = ? AND kind = 'elicitation'`)
      .get(id) as AgentActivityRow | undefined;
    return row ? { ...mapAgentActivity(row), ageMs: Date.now() - (row.resolved_at ?? row.created_at) } : null;
  }

  /** Human answers addressed to this agent, newest first and bounded. */
  listResolvedElicitations(agentId: string): Array<AgentActivity & { ageMs: number }> {
    const columns = 'id,workspace_id,issue_id,agent_id,session_id,kind,body_md,status,created_at,resolved_at,response_md';
    const rows = this.db.prepare(`SELECT ${columns} FROM agent_activities
      WHERE kind = 'elicitation' AND status = 'resolved' AND agent_id = ?
      ORDER BY resolved_at DESC, id DESC LIMIT ?`).all(agentId, AGENT_ACTIVITY_LIMIT) as AgentActivityRow[];
    return rows.map((row) => ({ ...mapAgentActivity(row), ageMs: Date.now() - (row.resolved_at ?? row.created_at) }));
  }

  getPlan(issueId: string, agentId: string): AgentPlanStep[] {
    const rows = this.db.prepare(`SELECT id,workspace_id,issue_id,agent_id,step_index,text,status,updated_at
      FROM agent_plans WHERE issue_id = ? AND agent_id = ? ORDER BY step_index`).all(issueId, agentId) as AgentPlanRow[];
    return rows.map(mapAgentPlanStep);
  }

  listPlan(issueId: string): AgentPlanStep[] {
    const rows = this.db.prepare(`SELECT id,workspace_id,issue_id,agent_id,step_index,text,status,updated_at
      FROM agent_plans WHERE issue_id = ? ORDER BY agent_id, step_index LIMIT ?`).all(issueId, AGENT_ACTIVITY_LIMIT) as AgentPlanRow[];
    return rows.map(mapAgentPlanStep);
  }

  /** Upserts by step index; an agent's completed steps survive a partial rewrite. */
  setPlan(
    issueId: string,
    agentId: string,
    steps: string[],
    replace = false,
    statuses: Record<number, AgentPlanStep['status']> = {},
    updatedAt = Date.now(),
  ): AgentPlanStep[] {
    const normalized = steps.slice(0, AGENT_PLAN_LIMIT).map((text) => String(text).trim().slice(0, AGENT_PLAN_STEP_MAX));
    const existing = this.getPlan(issueId, agentId);
    const previous = new Map(existing.map((step) => [step.stepIndex, step]));
    this.writePlan(issueId, agentId, normalized, replace, previous, statuses, updatedAt);
    return this.getPlan(issueId, agentId);
  }

  /** Caller owns the transaction; dispatch and remote apply already have one. */
  private writePlan(
    issueId: string,
    agentId: string,
    steps: string[],
    replace: boolean,
    previous: Map<number, AgentPlanStep>,
    statuses: Record<number, AgentPlanStep['status']>,
    updatedAt: number,
  ): void {
    const workspaceId = this.getMeta()?.id ?? '';
    const insert = this.db.prepare(`INSERT INTO agent_plans(id,workspace_id,issue_id,agent_id,step_index,text,status,updated_at)
      VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(issue_id,agent_id,step_index) DO UPDATE SET text=excluded.text, status=excluded.status, updated_at=excluded.updated_at`);
    if (replace) {
      const remove = this.db.prepare('DELETE FROM agent_plans WHERE id = ?');
      for (const step of previous.values()) if (!steps[step.stepIndex]) remove.run(step.id);
    }
    steps.forEach((text, stepIndex) => {
      const old = previous.get(stepIndex);
      const status = statuses[stepIndex] === 'done' ? 'done' : statuses[stepIndex] === 'pending' ? 'pending' : old?.status ?? 'pending';
      insert.run(old?.id ?? ulid(updatedAt + stepIndex), workspaceId, issueId, agentId, stepIndex, text, status, updatedAt);
    });
  }

  private readonly memoryColumns = 'id,workspace_id,issue_id,key,value_md,source_ref,actor_type,actor_id,session_id,status,created_at,expires_at,decided_at';

  listMemories(status?: MemoryStatus): AgentMemory[] {
    const rows = MEMORY_STATUSES.includes(status as MemoryStatus)
      ? this.db.prepare(`SELECT ${this.memoryColumns} FROM agent_memories WHERE status = ? ORDER BY created_at DESC, id DESC`).all(status) as AgentMemoryRow[]
      : this.db.prepare(`SELECT ${this.memoryColumns} FROM agent_memories ORDER BY created_at DESC, id DESC`).all() as AgentMemoryRow[];
    return rows.map(mapAgentMemory);
  }

  /** Active memories only; expired rows stay in the table for accountability. */
  listActiveMemories(): AgentMemory[] {
    const rows = this.db.prepare(`SELECT ${this.memoryColumns} FROM agent_memories
      WHERE status = 'active' AND expires_at >= ? ORDER BY created_at DESC, id DESC`).all(Date.now()) as AgentMemoryRow[];
    return rows.map(mapAgentMemory);
  }

  getGuidance(): GuidanceDoc | null {
    const row = this.db.prepare('SELECT id,workspace_id,body_md,version,author_id,created_at FROM guidance_docs ORDER BY version DESC, created_at DESC LIMIT 1').get() as GuidanceDocRow | undefined;
    return row ? mapGuidanceDoc(row) : null;
  }

  listGuidanceVersions(): GuidanceDoc[] {
    const rows = this.db.prepare('SELECT id,workspace_id,body_md,version,author_id,created_at FROM guidance_docs ORDER BY version DESC, created_at DESC').all() as GuidanceDocRow[];
    return rows.map(mapGuidanceDoc);
  }

  /** Direct helper for human callers (renderer, tests); emits the same sync op. */
  saveGuidance(bodyMd: string, authorId = 'local'): GuidanceDoc | null {
    const body = typeof bodyMd === 'string' ? bodyMd.trim().slice(0, GUIDANCE_MAX) : '';
    if (!body) return null;
    return this.insertGuidance(body, authorId, serializeHlc(nowHlc('local')), Date.now());
  }

  private insertGuidance(body: string, authorId: string, hlc: string, now: number): GuidanceDoc {
    const version = (this.db.prepare('SELECT MAX(version) AS n FROM guidance_docs').get() as { n: number | null }).n ?? 0;
    const doc: GuidanceDoc = {
      id: ulid(now), workspaceId: this.getMeta()?.id ?? '', bodyMd: body,
      version: version + 1, authorId: authorId || 'local', createdAt: now,
    };
    this.db.prepare('INSERT INTO guidance_docs(id,workspace_id,body_md,version,author_id,created_at) VALUES (?,?,?,?,?,?)')
      .run(doc.id, doc.workspaceId, doc.bodyMd, doc.version, doc.authorId, doc.createdAt);
    this.recordOp(hlc, 'guidance_doc', doc.id, 'guidance.save', doc);
    return doc;
  }

  private readonly recipeColumns = 'id,workspace_id,name,version,rules_json,author_id,status,created_at';

  /** Newest version of every name first, so renderers can show the full history. */
  listRecipes(): LoopRecipe[] {
    const rows = this.db.prepare(`SELECT ${this.recipeColumns} FROM loop_recipes ORDER BY name, version DESC, created_at DESC`).all() as LoopRecipeRow[];
    return rows.map(mapLoopRecipe);
  }

  activeRecipe(): LoopRecipe | null {
    const row = this.db.prepare(`SELECT ${this.recipeColumns} FROM loop_recipes WHERE status='active' ORDER BY created_at DESC, id DESC LIMIT 1`).get() as LoopRecipeRow | undefined;
    return row ? mapLoopRecipe(row) : null;
  }

  /** Direct human-facing helper; emits the same op as the recipe.save command. */
  saveRecipe(input: RecipeSaveInput, actorId = 'local'): LoopRecipe {
    const validated = validateRecipe(input);
    if (!validated.ok) throw new Error(validated.error.message);
    const now = Date.now();
    const hlc = serializeHlc(nowHlc('local'));
    return this.db.transaction(() => this.insertRecipe(validated.value.name, validated.value.rulesJson, actorId, hlc, now))();
  }

  /** Caller owns the transaction; dispatch and the direct helper both have one. */
  private insertRecipe(name: string, rulesJson: string, authorId: string, hlc: string, now: number): LoopRecipe {
    const version = (this.db.prepare('SELECT MAX(version) AS n FROM loop_recipes WHERE workspace_id = ? AND name = ?')
      .get(this.getMeta()?.id ?? '', name) as { n: number | null }).n ?? 0;
    const recipe: LoopRecipe = {
      id: ulid(now), workspaceId: this.getMeta()?.id ?? '', name, version: version + 1,
      rulesJson, authorId: authorId || 'local', status: 'draft', createdAt: now,
    };
    this.db.prepare(`INSERT INTO loop_recipes(${this.recipeColumns}) VALUES (?,?,?,?,?,?,?,?)`)
      .run(recipe.id, recipe.workspaceId, recipe.name, recipe.version, recipe.rulesJson,
        recipe.authorId, recipe.status, recipe.createdAt);
    this.recordOp(hlc, 'loop_recipe', recipe.id, 'recipe.save', recipe);
    return recipe;
  }

  /** Direct human-facing activation; exactly one recipe stays active. */
  activateRecipe(id: string): LoopRecipe | null {
    if (!this.db.prepare('SELECT 1 FROM loop_recipes WHERE id = ?').get(id)) return null;
    const hlc = serializeHlc(nowHlc('local'));
    return this.db.transaction(() => this.setActiveRecipe(id, hlc, Date.now()))();
  }

  /** Caller owns the transaction; every other recipe is returned to draft. */
  private setActiveRecipe(id: string, hlc: string, now: number): LoopRecipe | null {
    this.db.prepare("UPDATE loop_recipes SET status='draft' WHERE status='active' AND id <> ?").run(id);
    this.db.prepare("UPDATE loop_recipes SET status='active' WHERE id = ?").run(id);
    const recipe = this.activeRecipe();
    if (recipe) this.recordOp(hlc, 'loop_recipe', recipe.id, 'recipe.activate', { ...recipe, activatedAt: now });
    return recipe;
  }

  private blobDir(): string {
    const dir = path.join(path.dirname(this.file), 'blobs');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    return dir;
  }

  attachFile(sourcePath: string, entityType: string, entityId: string): Attachment {
    const allowed = ['issue', 'document', 'whiteboard', 'comment', 'decision'];
    if (!allowed.includes(entityType)) throw new Error('invalid attachment entity type');
    const bytes = fs.readFileSync(sourcePath);
    if (bytes.byteLength > 25 * 1024 * 1024) throw new Error('Attachment exceeds 25 MB');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const target = path.join(this.blobDir(), sha256);
    if (!fs.existsSync(target)) fs.writeFileSync(target, bytes, { mode: 0o600 });
    const filename = path.basename(sourcePath);
    const ext = path.extname(filename).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
      : ext === '.pdf' ? 'application/pdf' : ext === '.md' ? 'text/markdown'
      : ext === '.txt' ? 'text/plain' : 'application/octet-stream';
    const id = randomUUID();
    const createdAt = Date.now();
    const workspaceId = this.getMeta()?.id ?? '';
    this.db.transaction(() => {
      this.db.prepare('INSERT OR IGNORE INTO blobs(workspace_id,sha256,mime,bytes,created_at) VALUES (?,?,?,?,?)')
        .run(workspaceId, sha256, mime, bytes.byteLength, createdAt);
      this.db.prepare('INSERT INTO entity_attachments(id,workspace_id,entity_type,entity_id,sha256,filename,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(id, workspaceId, entityType, entityId, sha256, filename, createdAt);
    })();
    return { id, entityType, entityId, sha256, filename, mime, bytes: bytes.byteLength, createdAt };
  }

  listAttachments(entityType: string, entityId: string): Attachment[] {
    const rows = this.db.prepare(`SELECT a.id,a.entity_type,a.entity_id,a.sha256,a.filename,b.mime,b.bytes,a.created_at
      FROM entity_attachments a JOIN blobs b ON b.workspace_id=a.workspace_id AND b.sha256=a.sha256
      WHERE a.entity_type=? AND a.entity_id=? ORDER BY a.created_at`).all(entityType, entityId) as Array<{
        id: string; entity_type: string; entity_id: string; sha256: string; filename: string; mime: string; bytes: number; created_at: number;
      }>;
    return rows.map((row) => ({
      id: row.id, entityType: row.entity_type, entityId: row.entity_id, sha256: row.sha256,
      filename: row.filename, mime: row.mime, bytes: row.bytes, createdAt: row.created_at,
    }));
  }

  attachmentPath(sha256: string): string | null {
    if (!/^[a-f0-9]{64}$/.test(sha256)) return null;
    const target = path.join(this.blobDir(), sha256);
    return fs.existsSync(target) ? target : null;
  }

  removeAttachment(id: string): void {
    this.db.prepare('DELETE FROM entity_attachments WHERE id = ?').run(id);
  }

  getSetting(key: string): string | null {
    const row = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key) as { value_json: string } | undefined;
    return row ? (JSON.parse(row.value_json) as string) : null;
  }

  setSetting(key: string, value: string): void {
    this.db.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at')
      .run(key, JSON.stringify(value), Date.now());
  }

  listDocs(): Doc[] {
    const rows = this.db.prepare('SELECT id,workspace_id,title,body_md,created_at,updated_at FROM documents WHERE deleted_at IS NULL ORDER BY updated_at DESC').all() as DocRow[];
    return rows.map(mapDoc);
  }

  getComments(issueId: string): Comment[] {
    const rows = this.db.prepare('SELECT id,issue_id,author_type,author_id,session_id,body,created_at FROM comments WHERE issue_id = ? AND deleted_at IS NULL ORDER BY created_at').all(issueId) as CommentRow[];
    return rows.map(mapComment);
  }

  addComment(issueId: string, body: string, actor: { type: string; id: string; sessionId?: string }): string {
    const id = ulid();
    this.db.prepare('INSERT INTO comments(id,issue_id,author_type,author_id,session_id,body,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(id, issueId, actor.type, actor.id, actor.sessionId ?? null, body, Date.now());
    return id;
  }

  linkEntities(sourceId: string, targetId: string, type: string): string {
    if (!['blocks', 'blocked_by', 'relates_to', 'duplicates', 'implements', 'supersedes', 'discovered_from'].includes(type)) {
      throw new Error('invalid relation type');
    }
    const id = ulid();
    this.db.prepare('INSERT OR IGNORE INTO issue_relations(id,source_id,target_id,type,created_by,created_at) VALUES (?,?,?,?,(SELECT user_id FROM workspace_members LIMIT 1),?)')
      .run(id, sourceId, targetId, type, Date.now());
    const row = this.db.prepare('SELECT id FROM issue_relations WHERE source_id = ? AND target_id = ? AND type = ?').get(sourceId, targetId, type) as { id: string } | undefined;
    return row?.id ?? id;
  }

  unlinkRelation(id: string): void {
    this.db.prepare('DELETE FROM issue_relations WHERE id = ?').run(id);
  }

  listPolls(): Poll[] {
    return (this.db.prepare('SELECT id,issue_id,title,options_json,created_by,created_at FROM polls ORDER BY created_at DESC').all() as Array<{
      id: string; issue_id: string | null; title: string; options_json: string; created_by: string; created_at: number;
    }>).map((r) => ({
      id: r.id, issueId: r.issue_id, title: r.title,
      options: parseLabels(r.options_json), createdBy: r.created_by, createdAt: r.created_at,
    }));
  }

  listVotes(): PollVote[] {
    return (this.db.prepare('SELECT poll_id,actor_id,option_index,created_at FROM poll_votes').all() as Array<{
      poll_id: string; actor_id: string; option_index: number; created_at: number;
    }>).map((r) => ({ pollId: r.poll_id, actorId: r.actor_id, optionIndex: r.option_index, createdAt: r.created_at }));
  }

  listReviews(): Review[] {
    return (this.db.prepare('SELECT id,issue_id,requested_by,reviewer_id,status,note,created_at,updated_at FROM reviews ORDER BY created_at DESC').all() as Array<{
      id: string; issue_id: string; requested_by: string; reviewer_id: string; status: Review['status'];
      note: string; created_at: number; updated_at: number;
    }>).map((r) => ({
      id: r.id, issueId: r.issue_id, requestedBy: r.requested_by, reviewerId: r.reviewer_id,
      status: r.status, note: r.note, createdAt: r.created_at, updatedAt: r.updated_at,
    }));
  }

  listMeetings(): Meeting[] {
    return (this.db.prepare('SELECT id,title,starts_at,ends_at,issue_id,notes,created_by,created_at FROM meetings ORDER BY starts_at').all() as Array<{
      id: string; title: string; starts_at: number; ends_at: number; issue_id: string | null;
      notes: string; created_by: string; created_at: number;
    }>).map((r) => ({
      id: r.id, title: r.title, startsAt: r.starts_at, endsAt: r.ends_at, issueId: r.issue_id,
      notes: r.notes, createdBy: r.created_by, createdAt: r.created_at,
    }));
  }

  getPresentation(boardId: string): Presentation | null {
    const row = this.db.prepare('SELECT id,board_id,title,slides_json,created_at,updated_at FROM presentations WHERE board_id = ?').get(boardId) as {
      id: string; board_id: string; title: string; slides_json: string; created_at: number; updated_at: number;
    } | undefined;
    if (!row) return null;
    let slides: Slide[] = [];
    try {
      const parsed = JSON.parse(row.slides_json) as unknown;
      if (Array.isArray(parsed)) slides = parsed.filter((slide): slide is Slide => typeof slide === 'object' && slide !== null && typeof (slide as Slide).title === 'string');
    } catch { /* invalid JSON => empty deck */ }
    return { id: row.id, boardId: row.board_id, title: row.title, slides, createdAt: row.created_at, updatedAt: row.updated_at };
  }

  savePresentation(boardId: string, title: string, slides: Slide[]): Presentation {
    const existing = this.getPresentation(boardId);
    const id = existing?.id ?? ulid();
    const createdAt = existing?.createdAt ?? Date.now();
    const updatedAt = Date.now();
    this.db.prepare(`INSERT INTO presentations(id,board_id,title,slides_json,created_at,updated_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title, slides_json=excluded.slides_json, updated_at=excluded.updated_at`)
      .run(id, boardId, title.trim().slice(0, 120) || 'Presentation', JSON.stringify(slides), createdAt, updatedAt);
    return { id, boardId, title, slides, createdAt, updatedAt };
  }

  listBoards(): Whiteboard[] {
    const rows = this.db.prepare('SELECT id,workspace_id,title,scene_json,created_at,updated_at FROM whiteboards WHERE deleted_at IS NULL ORDER BY updated_at DESC').all() as WhiteboardRow[];
    return rows.map(mapWhiteboard);
  }

  getBoard(id: string): Whiteboard | null {
    const row = this.db.prepare('SELECT id,workspace_id,title,scene_json,created_at,updated_at FROM whiteboards WHERE id = ?').get(id) as WhiteboardRow | undefined;
    return row ? mapWhiteboard(row) : null;
  }

  dispatch(command: Command): Result<Issue | Decision | Whiteboard | Doc | Comment | Claim | Handoff | Approval | Poll | Review | Meeting | Cycle | Digest | AgentActivity | AgentPlanStep[] | AgentMemory | GuidanceDoc | LoopRecipe | null> {
    const before = this.loadState();
    if (!before) return err({ code: 'NO_WORKSPACE', message: 'No workspace found' });
    if (command.actor.type !== 'user' && isHumanOnlyCommand(command.type)) {
      return err({ code: 'HUMAN_REQUIRED', message: 'Only a human can approve a write or change workspace rules' });
    }
    if (command.type === 'issue.claim') {
      const held = this.db.prepare('SELECT agent_id, session_id, heartbeat_at FROM issue_claims WHERE issue_id = ?')
        .get(command.input.issueId) as { agent_id: string; session_id: string; heartbeat_at: number } | undefined;
      const isSameSession = held?.agent_id === command.input.agentId && held?.session_id === command.input.sessionId;
      if (held && !isSameSession && isClaimLive({ heartbeatAt: held.heartbeat_at }, Date.now())) {
        return err({
          code: 'CLAIM_ACTIVE',
          message: 'Another agent holds this issue. Wait for its heartbeat to expire or ask it to release the claim.',
          field: 'issueId',
        });
      }
    }
    if (command.type === 'issue.heartbeat') {
      const held = this.db.prepare('SELECT agent_id, session_id, heartbeat_at FROM issue_claims WHERE issue_id = ?')
        .get(command.input.issueId) as { agent_id: string; session_id: string; heartbeat_at: number } | undefined;
      const isSameSession = held?.agent_id === command.input.agentId && held?.session_id === command.input.sessionId;
      if (!held || !isSameSession) {
        const age = held ? Date.now() - held.heartbeat_at : null;
        return err({
          code: 'CLAIM_LOST',
          message: held
            ? `Claim is held by ${held.agent_id}; last heartbeat ${age}ms ago. Refresh your work context before continuing.`
            : 'No claim exists on this issue. Claim it before sending a heartbeat.',
          field: 'issueId',
        });
      }
    }
    let cycleName = '';
    let cycleStartsAt = 0;
    let cycleEndsAt = 0;
    if (command.type === 'cycle.create') {
      cycleName = typeof command.input.name === 'string' ? command.input.name.trim().slice(0, 120) : '';
      cycleStartsAt = Number(command.input.startsAt);
      cycleEndsAt = Number(command.input.endsAt);
      if (!cycleName) return err({ code: 'INVALID_TITLE', message: 'Cycle name is required', field: 'name' });
      if (!Number.isFinite(cycleStartsAt) || !Number.isFinite(cycleEndsAt) || cycleStartsAt >= cycleEndsAt) {
        return err({ code: 'INVALID_RANGE', message: 'Cycle must start before it ends', field: 'startsAt' });
      }
    }
    if (command.type === 'cycle.update') {
      const row = this.db.prepare('SELECT name,starts_at,ends_at FROM cycles WHERE id = ?').get(command.input.id) as
        | { name: string; starts_at: number; ends_at: number } | undefined;
      if (!row) return err({ code: 'NOT_FOUND', message: 'Cycle not found', field: 'id' });
      cycleName = command.input.name !== undefined ? String(command.input.name).trim().slice(0, 120) : row.name;
      cycleStartsAt = Number(command.input.startsAt ?? row.starts_at);
      cycleEndsAt = Number(command.input.endsAt ?? row.ends_at);
      if (!cycleName) return err({ code: 'INVALID_TITLE', message: 'Cycle name is required', field: 'name' });
      if (!Number.isFinite(cycleStartsAt) || !Number.isFinite(cycleEndsAt) || cycleStartsAt >= cycleEndsAt) {
        return err({ code: 'INVALID_RANGE', message: 'Cycle must start before it ends', field: 'startsAt' });
      }
    }
    if (command.type === 'digest.create') {
      const input = command.input;
      if (!SCHEDULE_KINDS.includes(input.kind)) {
        return err({ code: 'INVALID_KIND', message: 'Unknown digest kind', field: 'kind' });
      }
      if (!input.scheduleKey?.trim() || !input.bodyMd?.trim() || input.windowStart >= input.windowEnd) {
        return err({ code: 'INVALID_DIGEST', message: 'Digest needs a key, body and valid window' });
      }
    }
    if (command.type === 'digest.resolve') {
      if (!DIGEST_RESOLUTION_STATUSES.includes(command.input.status)) {
        return err({ code: 'INVALID_STATUS', message: 'Unknown digest resolution', field: 'status' });
      }
      if (!this.db.prepare('SELECT 1 FROM digests WHERE id = ?').get(command.input.id)) {
        return err({ code: 'NOT_FOUND', message: 'Digest not found', field: 'id' });
      }
    }
    if (command.type === 'issue.triage') {
      const { id, action, targetId, until } = command.input;
      const exists = (issueId: string) => Boolean(this.db.prepare('SELECT 1 FROM issues WHERE id = ? AND deleted_at IS NULL').get(issueId));
      if (!exists(id)) return err({ code: 'NOT_FOUND', message: 'Issue not found', field: 'id' });
      if (!['accept', 'decline', 'snooze', 'duplicate'].includes(action)) {
        return err({ code: 'INVALID_ACTION', message: 'Unknown triage action', field: 'action' });
      }
      if (action === 'snooze' && until !== undefined && (!Number.isFinite(until) || until <= 0)) {
        return err({ code: 'INVALID_UNTIL', message: 'Snooze needs a positive timestamp', field: 'until' });
      }
      if (action === 'duplicate' && (!targetId || targetId === id || !exists(targetId))) {
        return err({ code: 'INVALID_TARGET', message: 'Choose a different, existing issue as the duplicate target', field: 'targetId' });
      }
    }
    // Agent activity/plan validation happens here, before any transaction.
    if (command.type === 'agent.activity' || command.type === 'agent.plan') {
      if (command.actor.type !== 'agent') {
        return err({ code: 'AGENT_REQUIRED', message: 'Only agents can log activity or plans', field: 'actor' });
      }
      if (!this.db.prepare('SELECT 1 FROM issues WHERE id = ? AND deleted_at IS NULL').get(command.input.issueId)) {
        return err({ code: 'NOT_FOUND', message: 'Issue not found', field: 'issueId' });
      }
    }
    if (command.type === 'agent.activity') {
      if (!AGENT_ACTIVITY_KINDS.includes(command.input.kind)) {
        return err({ code: 'INVALID_KIND', message: 'Unknown activity kind', field: 'kind' });
      }
      const body = typeof command.input.bodyMd === 'string' ? command.input.bodyMd.trim() : '';
      if (!body || body.length > 4000) {
        return err({ code: 'INVALID_BODY', message: 'Activity body must be 1–4000 chars', field: 'bodyMd' });
      }
    }
    if (command.type === 'agent.activity.resolve') {
      if (command.actor.type !== 'user') {
        return err({ code: 'HUMAN_REQUIRED', message: 'Only a human can answer an elicitation', field: 'actor' });
      }
      const id = typeof command.input.id === 'string' ? command.input.id.trim() : '';
      if (!id) return err({ code: 'INVALID_ID', message: 'Activity id is required', field: 'id' });
      const response = typeof command.input.response === 'string' ? command.input.response.trim() : '';
      if (!response || response.length > ACTIVITY_RESPONSE_MAX) {
        return err({ code: 'INVALID_RESPONSE', message: `Response must be 1–${ACTIVITY_RESPONSE_MAX} chars`, field: 'response' });
      }
      const row = this.db.prepare('SELECT status FROM agent_activities WHERE id = ?').get(id) as
        | { status: AgentActivity['status'] } | undefined;
      if (!row) return err({ code: 'NOT_FOUND', message: 'Activity not found', field: 'id' });
      if (row.status === 'resolved') {
        return err({ code: 'INVALID_STATUS', message: 'Activity already resolved', field: 'id' });
      }
    }
    if (command.type === 'agent.plan') {
      const steps = command.input.steps;
      if (!Array.isArray(steps) || steps.length === 0 || steps.length > AGENT_PLAN_LIMIT) {
        return err({ code: 'INVALID_STEPS', message: `A plan needs 1–${AGENT_PLAN_LIMIT} steps`, field: 'steps' });
      }
      if (steps.some((step) => typeof step !== 'string' || !step.trim() || step.trim().length > AGENT_PLAN_STEP_MAX)) {
        return err({ code: 'INVALID_STEPS', message: `Each step must be 1–${AGENT_PLAN_STEP_MAX} chars`, field: 'steps' });
      }
    }
    let memoryKey = '';
    let memoryValue = '';
    let memorySource = '';
    let memoryIssueId: string | null = null;
    let memoryTtlDays = MEMORY_TTL_DAYS;
    let guidanceBody = '';
    let recipeSave: { name: string; rulesJson: string } | null = null;
    if (command.type === 'memory.propose') {
      memoryKey = typeof command.input.key === 'string' ? command.input.key.trim() : '';
      memoryValue = typeof command.input.valueMd === 'string' ? command.input.valueMd.trim() : '';
      memorySource = typeof command.input.sourceRef === 'string' ? command.input.sourceRef.trim() : '';
      const ttl = Number(command.input.ttlDays);
      memoryTtlDays = command.input.ttlDays === undefined || !Number.isFinite(ttl)
        ? MEMORY_TTL_DAYS : Math.min(365, Math.max(1, Math.floor(ttl)));
      if (!memoryKey || memoryKey.length > MEMORY_KEY_MAX) {
        return err({ code: 'INVALID_KEY', message: `Memory key must be 1–${MEMORY_KEY_MAX} chars`, field: 'key' });
      }
      if (!memoryValue || memoryValue.length > MEMORY_VALUE_MAX) {
        return err({ code: 'INVALID_VALUE', message: `Memory value must be 1–${MEMORY_VALUE_MAX} chars`, field: 'valueMd' });
      }
      if (!memorySource || memorySource.length > MEMORY_SOURCE_MAX) {
        return err({ code: 'INVALID_SOURCE', message: 'A source reference is required', field: 'sourceRef' });
      }
      if (command.input.issueId !== undefined && command.input.issueId !== null) {
        memoryIssueId = String(command.input.issueId);
        if (!this.db.prepare('SELECT 1 FROM issues WHERE id = ? AND deleted_at IS NULL').get(memoryIssueId)) {
          return err({ code: 'NOT_FOUND', message: 'Issue not found', field: 'issueId' });
        }
      }
    }
    if (command.type === 'memory.decide') {
      if (command.actor.type !== 'user') {
        return err({ code: 'HUMAN_REQUIRED', message: 'Only a human can decide memory proposals', field: 'actor' });
      }
      if (!['accept', 'reject', 'forget'].includes(command.input.decision)) {
        return err({ code: 'INVALID_DECISION', message: 'Unknown memory decision', field: 'decision' });
      }
      const row = this.db.prepare('SELECT status FROM agent_memories WHERE id = ?').get(command.input.id) as { status: MemoryStatus } | undefined;
      if (!row) return err({ code: 'NOT_FOUND', message: 'Memory not found', field: 'id' });
      if (command.input.decision === 'forget' ? row.status === 'forgotten' : row.status !== 'proposed') {
        return err({ code: 'INVALID_STATUS', message: 'This memory has already been decided', field: 'id' });
      }
    }
    if (command.type === 'guidance.save') {
      if (command.actor.type !== 'user') {
        return err({ code: 'HUMAN_REQUIRED', message: 'Only a human can save standing guidance', field: 'actor' });
      }
      guidanceBody = typeof command.input.bodyMd === 'string' ? command.input.bodyMd.trim() : '';
      if (!guidanceBody || guidanceBody.length > GUIDANCE_MAX) {
        return err({ code: 'INVALID_BODY', message: `Guidance must be 1–${GUIDANCE_MAX} chars`, field: 'bodyMd' });
      }
    }
    if (command.type === 'recipe.save' || command.type === 'recipe.activate') {
      if (command.actor.type !== 'user') {
        return err({ code: 'HUMAN_REQUIRED', message: 'Only a human can change loop recipes', field: 'actor' });
      }
    }
    if (command.type === 'recipe.save') {
      const validated = validateRecipe(command.input);
      if (!validated.ok) return err(validated.error);
      recipeSave = validated.value;
    }
    if (command.type === 'recipe.activate' && !this.db.prepare('SELECT 1 FROM loop_recipes WHERE id = ?').get(command.input.id)) {
      return err({ code: 'NOT_FOUND', message: 'Recipe not found', field: 'id' });
    }
    const next = applyCommand(before, command);
    if (!next.ok) return err(next.error);
    const now = Date.now();
    const hlc = serializeHlc(nowHlc('local'));

    const createdIssueId = command.type === 'issue.create'
      ? Object.keys(next.value.issues).find(id => !before.issues[id])
      : undefined;
    const createdDecisionId = command.type === 'decision.log'
      ? Object.keys(next.value.decisions).find(id => !before.decisions[id])
      : undefined;
    const createdBoardId = command.type === 'board.save'
      ? Object.keys(next.value.whiteboards).find(id => !before.whiteboards[id])
      : undefined;
    const createdDocId = command.type === 'doc.create'
      ? Object.keys(next.value.docs).find(id => !before.docs[id])
      : undefined;
    const createdCommentId = command.type === 'comment.add'
      ? Object.keys(next.value.comments).find(id => !before.comments[id])
      : undefined;
    const createdPollId = command.type === 'poll.create'
      ? Object.keys(next.value.polls).find(id => !before.polls[id])
      : undefined;
    const createdReviewId = command.type === 'review.request'
      ? Object.keys(next.value.reviews).find(id => !before.reviews[id])
      : undefined;
    const createdMeetingId = command.type === 'meeting.create'
      ? Object.keys(next.value.meetings).find(id => !before.meetings[id])
      : undefined;
    let cycleIdResult: string | null = null;
    let digestIdResult: string | null = null;
    let triageIssue: Issue | null = null;
    let agentActivityResult: AgentActivity | null = null;
    let agentPlanResult: AgentPlanStep[] = [];
    let memoryResult: AgentMemory | null = null;
    let guidanceResult: GuidanceDoc | null = null;
    let recipeResult: LoopRecipe | null = null;

    this.db.transaction(() => {
      const ctx: CommandContext = {
        hlc, now, before, next,
        createdIssueId, createdDecisionId, createdBoardId, createdDocId,
        createdCommentId, createdPollId, createdReviewId, createdMeetingId,
        cycleName, cycleStartsAt, cycleEndsAt,
        memoryKey, memoryValue, memorySource, memoryIssueId, memoryTtlDays,
        guidanceBody, recipeSave,
        setCycleId: (id) => { cycleIdResult = id; },
        setDigestId: (id) => { digestIdResult = id; },
        setTriageIssue: (issue) => { triageIssue = issue; },
        setAgentActivity: (activity) => { agentActivityResult = activity; },
        setAgentPlan: (steps) => { agentPlanResult = steps; },
        setMemory: (memory) => { memoryResult = memory; },
        setGuidance: (doc) => { guidanceResult = doc; },
        setRecipe: (recipe) => { recipeResult = recipe; },
      };
      const apply = this.commandAppliers[command.type];
      if (apply) apply(command, ctx);
      const entityType = command.type === 'decision.log' ? 'decision'
        : command.type === 'board.save' ? 'whiteboard'
        : command.type === 'doc.create' ? 'document'
        : command.type === 'comment.add' ? 'comment'
        : command.type === 'agent.activity' || command.type === 'agent.activity.resolve' ? 'agent_activity'
        : command.type === 'agent.plan' ? 'agent_plan'
        : command.type === 'memory.propose' || command.type === 'memory.decide' ? 'agent_memory'
        : command.type === 'guidance.save' ? 'guidance_doc'
        : command.type === 'recipe.save' || command.type === 'recipe.activate' ? 'loop_recipe' : 'issue';
      const entityId = command.type === 'issue.update' || command.type === 'issue.triage' ? command.input.id
        : command.type === 'board.save' ? command.input.id ?? createdBoardId ?? ''
        : command.type === 'agent.activity.resolve' ? command.input.id.trim()
        : command.type === 'agent.activity' ? agentActivityResult?.id ?? ''
        : command.type === 'agent.plan' ? command.input.issueId
        : command.type === 'recipe.activate' ? command.input.id
        : command.type === 'recipe.save' ? recipeResult?.id ?? ''
        : '';
      this.db.prepare('INSERT INTO activities(id,workspace_id,actor_type,actor_id,session_id,entity_type,entity_id,verb,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(ulid(now), before.workspace.id, command.actor.type, command.actor.id, command.actor.sessionId ?? null,
          entityType, entityId, command.type.replace('.', ':'), now);
    })();

    if (command.type === 'issue.create' || command.type === 'issue.update') {
      const id = command.type === 'issue.update' ? command.input.id : createdIssueId;
      return ok(id ? next.value.issues[id] ?? null : null);
    }
    if (command.type === 'issue.triage') return ok(triageIssue);
    if (command.type === 'board.save') {
      const id = command.input.id ?? createdBoardId;
      return ok(id ? next.value.whiteboards[id] ?? null : null);
    }
    if (command.type === 'doc.create') {
      return ok(createdDocId ? next.value.docs[createdDocId] ?? null : null);
    }
    if (command.type === 'comment.add') {
      return ok(createdCommentId ? next.value.comments[createdCommentId] ?? null : null);
    }
    if (command.type === 'poll.create') {
      return ok(createdPollId ? next.value.polls[createdPollId] ?? null : null);
    }
    if (command.type === 'review.request') {
      return ok(createdReviewId ? next.value.reviews[createdReviewId] ?? null : null);
    }
    if (command.type === 'meeting.create') {
      return ok(createdMeetingId ? next.value.meetings[createdMeetingId] ?? null : null);
    }
    if (command.type === 'issue.claim' || command.type === 'issue.heartbeat' || command.type === 'issue.handoff') {
      const id = command.input.issueId;
      if (command.type === 'issue.handoff') return ok(next.value.handoffs[id] ?? null);
      return ok(next.value.claims[id] ?? null);
    }
    if (command.type === 'issue.release') return ok(null);
    if (command.type === 'comment.frame') return ok(null);
    if (command.type === 'approval.decide' || command.type === 'approval.revert') return ok(next.value.approvals[command.input.id] ?? null);
    if (command.type === 'cycle.create' || command.type === 'cycle.update') {
      return ok(cycleIdResult ? this.getCycle(cycleIdResult) : null);
    }
    if (command.type === 'digest.create' || command.type === 'digest.resolve') {
      return ok(digestIdResult ? this.getDigest(digestIdResult) : null);
    }
    if (command.type === 'agent.activity' || command.type === 'agent.activity.resolve') return ok(agentActivityResult);
    if (command.type === 'agent.plan') return ok(agentPlanResult);
    if (command.type === 'memory.propose' || command.type === 'memory.decide') return ok(memoryResult);
    if (command.type === 'guidance.save') return ok(guidanceResult);
    if (command.type === 'recipe.save' || command.type === 'recipe.activate') return ok(recipeResult);
    const decision = next.value.decisions[Object.keys(next.value.decisions).at(-1) ?? ''] ?? null;
    return ok(decision);
  }

  private reindex(entityId: string, entityType: string, title: string, body: string): void {
    this.db.prepare('DELETE FROM search_index WHERE entity_id = ?').run(entityId);
    this.db.prepare('INSERT INTO search_index(title,body,entity_type,entity_id,workspace_id) VALUES (?,?,?,?,?)')
      .run(title, body, entityType, entityId, this.getMeta()?.id ?? '');
  }

  private recordOp(hlc: string, entityType: string, entityId: string, kind: string, payload: unknown): void {
    const opId = ulid();
    this.db.prepare(`INSERT INTO op_log(op_id,device_id,hlc,entity_type,entity_id,kind,payload_json,schema_ver,created_at) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(opId, 'local', hlc, entityType, entityId, kind, JSON.stringify(payload), 1, Date.now());
    this.db.prepare('INSERT INTO outbox(op_id,next_attempt,created_at) VALUES (?,?,?)').run(opId, Date.now(), Date.now());
  }

  /** Last-write-wins guard for memory/guidance rows, which carry no hlc column. */
  private opIsStale(entityType: string, entityId: string, hlc: string): boolean {
    const rows = this.db.prepare('SELECT hlc FROM op_log WHERE entity_type = ? AND entity_id = ?').all(entityType, entityId) as Array<{ hlc: string }>;
    const incoming = parseHlc(hlc);
    return rows.some((row) => compareHlc(incoming, parseHlc(row.hlc)) <= 0);
  }

  search(query: string, limit = 50): SearchHit[] {
    const terms = query.match(/[\p{L}\p{N}_]+/gu) ?? [];
    if (!terms.length) return [];
    const match = terms.map((term) => `"${term}"*`).join(' AND ');
    const rows = this.db.prepare(`SELECT title, entity_type, entity_id, snippet(search_index, 1, '', '…', '', 12) AS snippet, bm25(search_index) AS score
      FROM search_index WHERE search_index MATCH ? ORDER BY score LIMIT ?`).all(match, limit) as Array<{ title: string; entity_type: string; entity_id: string; snippet: string; score: number }>;
    return rows.map(r => ({ entityType: r.entity_type, entityId: r.entity_id, title: r.title, snippet: r.snippet, score: r.score }));
  }

  pendingOps(): Array<{ op_id: string; device_id: string; hlc: string; entity_type: string; entity_id: string; kind: string; payload_json: string; schema_ver: number }> {
    return this.db.prepare(`SELECT o.op_id,o.device_id,o.hlc,o.entity_type,o.entity_id,o.kind,o.payload_json,o.schema_ver
      FROM op_log o JOIN outbox b ON b.op_id = o.op_id ORDER BY o.seq`).all() as Array<{ op_id: string; device_id: string; hlc: string; entity_type: string; entity_id: string; kind: string; payload_json: string; schema_ver: number }>;
  }

  lastHubSeq(): number {
    const row = this.db.prepare("SELECT last_hub_seq FROM sync_peers WHERE id = 'hub'").get() as { last_hub_seq: number } | undefined;
    return row?.last_hub_seq ?? 0;
  }

  ackOutbox(opIds: string[]): void {
    const del = this.db.prepare('DELETE FROM outbox WHERE op_id = ?');
    this.db.transaction(() => {
      for (const id of opIds) del.run(id);
    })();
  }

  ackOps(opIds: string[], hubSeq: number): void {
    this.db.transaction(() => {
      const del = this.db.prepare('DELETE FROM outbox WHERE op_id = ?');
      for (const id of opIds) del.run(id);
      this.db.prepare(`INSERT INTO sync_peers(id,kind,last_hub_seq,last_sync_at,status) VALUES ('hub','hub',?,?,'idle')
        ON CONFLICT(id) DO UPDATE SET last_hub_seq=excluded.last_hub_seq, last_sync_at=excluded.last_sync_at, status='idle'`)
        .run(hubSeq, Date.now());
    })();
  }

  applyRemoteOp(op: { op_id: string; hlc: string; entity_type: string; entity_id: string; kind: string; payload_json: string; schema_ver: number; hub_seq: number }): { applied: boolean; conflict: boolean } {
    const payload = JSON.parse(op.payload_json) as Record<string, unknown>;
    const id = String(payload.id ?? op.entity_id);
    const exists = this.db.prepare('SELECT 1 FROM op_log WHERE op_id = ?').get(op.op_id);
    if (exists) return { applied: false, conflict: false };

    let conflict = false;
    let localSnapshot: Record<string, unknown> | null = null;
    if (op.entity_type === 'issue') {
      const row = this.db.prepare('SELECT * FROM issues WHERE id = ?').get(id) as { hlc: string | null; title?: string } | undefined;
      if (row) localSnapshot = row as unknown as Record<string, unknown>;
      if (row?.hlc) {
        const comparison = compareHlc(parseHlc(row.hlc), parseHlc(op.hlc));
        if (comparison > 0) conflict = true;
        if (comparison === 0) return { applied: false, conflict: false };
      }
    }
    const apply = this.remoteAppliers[op.entity_type];
    if (apply) apply(payload, id, op, conflict);
    if (conflict) {
      this.db.prepare(`INSERT INTO conflicts(id,entity_type,entity_id,field,local_value,remote_value,local_hlc,remote_hlc,device_id,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(ulid(), op.entity_type, id, 'record', localSnapshot ? JSON.stringify(localSnapshot) : null, op.payload_json, (localSnapshot?.hlc as string) ?? '', op.hlc, parseHlc(op.hlc).deviceId, Date.now());
    }
    this.db.prepare(`INSERT OR IGNORE INTO op_log(op_id,device_id,hlc,entity_type,entity_id,kind,payload_json,schema_ver,hub_seq,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(op.op_id, 'hub', op.hlc, op.entity_type, id, op.kind, op.payload_json, op.schema_ver, op.hub_seq, Date.now());
    return { applied: true, conflict };
  }

  setIssueHlc(issueId: string, hlc: string): void {
    this.db.prepare('UPDATE issues SET hlc = ? WHERE id = ?').run(hlc, issueId);
  }

  backup(destination: string): void {
    fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
    this.db.pragma('integrity_check');
    this.db.prepare('VACUUM INTO @dest').run({ dest: destination });
    fs.chmodSync(destination, 0o600);
  }

  close(): void {
    this.db.close();
  }
}

function extractSceneText(sceneJson: string): string {
  try {
    const scene = JSON.parse(sceneJson) as { elements?: Array<{ type?: string; text?: string; name?: string }> };
    const parts = (scene.elements ?? []).flatMap((element) => {
      if (element.type === 'text' && element.text) return [element.text];
      if (element.type === 'frame' && element.name) return [element.name];
      return [];
    });
    return parts.join('\n');
  } catch {
    return '';
  }
}

function issueToRow(i: Issue) {
  return {
    id: i.id, workspace_id: i.workspaceId, team_id: i.teamId, number: i.number,
    identifier: i.identifier, title: i.title, description: i.description,
    state_id: i.stateId, priority: i.priority, assignee_id: i.assigneeId,
    creator_id: i.creatorId, cycle_id: i.cycleId, module_id: i.moduleId,
    parent_id: i.parentId, sort_order: i.sortOrder, version: i.version,
    labels_json: JSON.stringify(i.labels ?? []), estimate: i.estimate ?? null,
    start_at: i.startAt ?? null, due_at: i.dueAt ?? null,
    triage: i.triage ? 1 : 0, snoozed_until: i.snoozedUntil ?? null,
    created_at: i.createdAt, updated_at: i.updatedAt,
  };
}

function decisionToRow(d: Decision) {
  return {
    id: d.id, workspace_id: d.workspaceId, title: d.title, context_md: d.contextMd,
    decision_md: d.decisionMd, alternatives_json: JSON.stringify(d.alternatives),
    status: d.status, actor_type: d.actor.type, actor_id: d.actor.id,
    session_id: d.actor.sessionId ?? null, created_at: d.createdAt, updated_at: d.updatedAt,
  };
}
