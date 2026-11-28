export type ActorType = 'user' | 'agent' | 'system';

export interface Actor {
  type: ActorType;
  id: string;
  sessionId?: string;
}

export type StateCategory =
  | 'backlog'
  | 'unstarted'
  | 'started'
  | 'completed'
  | 'canceled';

export type AgentActivityKind = 'thought' | 'elicitation' | 'action' | 'result' | 'error' | 'response';

export const AGENT_ACTIVITY_KINDS: readonly AgentActivityKind[] = [
  'thought', 'elicitation', 'action', 'result', 'error', 'response',
];

/** Append-only, claim-bound record of what an agent is doing or asking. */
export interface AgentActivity {
  id: string;
  workspaceId: string;
  issueId: string;
  agentId: string;
  sessionId: string | null;
  kind: AgentActivityKind;
  bodyMd: string;
  status: 'open' | 'resolved';
  createdAt: number;
  resolvedAt: number | null;
  /** Human answer recorded when a human resolves an elicitation. */
  response?: string;
}

/** One step of an agent-owned checklist; humans read it, agents rewrite it. */
export interface AgentPlanStep {
  id: string;
  workspaceId: string;
  issueId: string;
  agentId: string;
  stepIndex: number;
  text: string;
  status: 'pending' | 'done';
  updatedAt: number;
}

export type MemoryStatus = 'proposed' | 'active' | 'rejected' | 'forgotten';

/** A sourced, attributable claim that expires. Only a human decision promotes it. */
export interface AgentMemory {
  id: string;
  workspaceId: string;
  issueId: string | null;
  key: string;
  valueMd: string;
  sourceRef: string;
  actorType: ActorType;
  actorId: string;
  sessionId: string | null;
  status: MemoryStatus;
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
}

/** Human-authored standing guidance; each save is a new immutable version. */
export interface GuidanceDoc {
  id: string;
  workspaceId: string;
  bodyMd: string;
  version: number;
  authorId: string;
  createdAt: number;
}

export type RecipeRuleKind = 'cycle_digest' | 'stale_claim_sweep' | 'triage_reminder';

export const SCHEDULE_KINDS: readonly RecipeRuleKind[] = [
  'cycle_digest', 'stale_claim_sweep', 'triage_reminder',
];

/** One schedule in a saved recipe; the scheduler never writes issues from it. */
export interface RecipeRule {
  key: string;
  kind: RecipeRuleKind;
  intervalMs: number;
}

/** A human-saved, immutable version of the digest rule set. Only one is active. */
export interface LoopRecipe {
  id: string;
  workspaceId: string;
  name: string;
  version: number;
  rulesJson: string;
  authorId: string;
  status: 'draft' | 'active';
  createdAt: number;
}

export interface Issue {
  id: string;
  workspaceId: string;
  teamId: string;
  projectId: string | null;
  number: number;
  identifier: string;
  title: string;
  description: string;
  stateId: string;
  priority: number;
  assigneeId: string | null;
  creatorId: string;
  cycleId: string | null;
  moduleId: string | null;
  parentId: string | null;
  sortOrder: string;
  version: number;
  labels: string[];
  estimate: number | null;
  startAt: number | null;
  dueAt: number | null;
  /** Incoming work awaiting a human decision; never changes the states CHECK constraint. */
  triage: boolean;
  /** Epoch ms the issue should re-enter the triage inbox; null when not snoozed. */
  snoozedUntil: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface Decision {
  id: string;
  workspaceId: string;
  title: string;
  contextMd: string;
  decisionMd: string;
  alternatives: string[];
  status: 'proposed' | 'accepted' | 'superseded' | 'deprecated';
  actor: Actor;
  createdAt: number;
  updatedAt: number;
}

export interface StateDef {
  id: string;
  teamId: string;
  name: string;
  category: StateCategory;
  color: string;
  position: number;
}

export interface TeamDef {
  id: string;
  key: string;
  name: string;
  nextNumber: number;
}

export interface WorkspaceMeta {
  id: string;
  name: string;
  slug: string;
  team: TeamDef;
  states: StateDef[];
}

export interface DomainState {
  workspace: WorkspaceMeta;
  issues: Record<string, Issue>;
  decisions: Record<string, Decision>;
  comments: Record<string, Comment>;
  claims: Record<string, Claim>;
  handoffs: Record<string, Handoff>;
  approvals: Record<string, Approval>;
  whiteboards: Record<string, Whiteboard>;
  docs: Record<string, Doc>;
  polls: Record<string, Poll>;
  votes: Record<string, PollVote>;
  reviews: Record<string, Review>;
  meetings: Record<string, Meeting>;
  /** Optional optimistic mirror of the persisted activity feed; the DB is canonical. */
  agentActivities?: Record<string, AgentActivity>;
}

export interface Poll {
  id: string; issueId: string | null; title: string; options: string[];
  createdBy: string; createdAt: number;
}

export interface PollVote {
  pollId: string; optionIndex: number; actorId: string; createdAt: number;
}

export interface Review {
  id: string; issueId: string; requestedBy: string; reviewerId: string;
  status: 'requested' | 'approved' | 'changes'; note: string;
  createdAt: number; updatedAt: number;
}

export interface Meeting {
  id: string; title: string; startsAt: number; endsAt: number;
  issueId: string | null; notes: string; createdBy: string; createdAt: number;
}

export interface Claim {
  issueId: string;
  agentId: string;
  sessionId: string;
  claimedAt: number;
  heartbeatAt: number;
}

/** Shared claim liveness window: at or beyond this age a claim is expired. */
export const CLAIM_LIVE_MS = 90_000;

/** Pure liveness check with an explicit clock so every caller agrees at the boundary. */
export function isClaimLive(claim: Pick<Claim, 'heartbeatAt'>, now: number): boolean {
  return now - claim.heartbeatAt < CLAIM_LIVE_MS;
}

export interface Handoff {
  issueId: string;
  tried: string;
  failed: string;
  next: string;
  openQuestions: string;
  authorId: string;
  updatedAt: number;
}

export interface Approval {
  id: string;
  issueId: string;
  actorId: string;
  patchJson: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  /** Full issue row captured before an approved patch, so the write can be undone. */
  beforeJson?: string | null;
  approverId?: string | null;
  decidedAt?: number | null;
  revertedAt?: number | null;
}

export interface Cycle {
  id: string;
  workspaceId: string;
  teamId: string;
  number: number;
  name: string;
  startsAt: number;
  endsAt: number;
  status: 'upcoming' | 'active' | 'completed';
  createdAt: number;
  updatedAt: number;
}

export type DigestStatus = 'pending' | 'accepted' | 'dismissed' | 'expired';

export const DIGEST_STATUSES: readonly DigestStatus[] = [
  'pending', 'accepted', 'dismissed', 'expired',
];

export interface Digest {
  id: string;
  workspaceId: string;
  kind: 'cycle_digest' | 'stale_claim_sweep' | 'triage_reminder';
  scheduleKey: string;
  windowStart: number;
  windowEnd: number;
  bodyMd: string;
  proposalJson: string;
  status: DigestStatus;
  createdAt: number;
  resolvedAt: number | null;
}

export interface Comment {
  id: string;
  issueId: string;
  authorType: 'user' | 'agent';
  authorId: string;
  sessionId: string | null;
  body: string;
  createdAt: number;
}

export interface Doc {
  id: string;
  workspaceId: string;
  title: string;
  bodyMd: string;
  createdAt: number;
  updatedAt: number;
}

export interface Whiteboard {
  id: string;
  workspaceId: string;
  title: string;
  sceneJson: string;
  createdAt: number;
  updatedAt: number;
}

export interface Brief {
  workspace: WorkspaceMeta;
  openIssues: Issue[];
  recentDecisions: Decision[];
  counts: { total: number; byCategory: Record<StateCategory, number> };
}
