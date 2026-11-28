import type { Actor, AgentActivityKind, RecipeRule } from './types.js';

export interface CommandBase {
  commandId: string;
  actor: Actor;
}

export type CreateIssueInput = {
  title: string;
  description?: string;
  stateId?: string;
  priority?: number;
  assigneeId?: string | null;
  cycleId?: string | null;
  moduleId?: string | null;
  parentId?: string | null;
  projectId?: string | null;
  labels?: string[];
  estimate?: number | null;
  startAt?: number | null;
  dueAt?: number | null;
  triage?: boolean;
};

export type UpdateIssueInput = Partial<CreateIssueInput> & {
  id: string;
  expectedVersion?: number;
};

export type LogDecisionInput = {
  title: string;
  contextMd: string;
  decisionMd: string;
  alternatives: string[];
};

export type DocCreateInput = { title: string; bodyMd?: string };

export type CommentAddInput = { issueId: string; body: string };
export type TriageIssueInput = {
  id: string;
  action: 'accept' | 'decline' | 'snooze' | 'duplicate';
  targetId?: string;
  until?: number;
};

export type ClaimInput = { issueId: string; agentId: string; sessionId: string };
export type HandoffInput = { issueId: string; tried: string; failed: string; next: string; openQuestions: string };
type FrameCommentInput = { boardId: string; frameId: string; body: string };
export type ApprovalInput = { id: string; decision: 'approve' | 'reject' };
export type RevertApprovalInput = { id: string };
export type CycleCreateInput = { name: string; startsAt: number; endsAt: number };
export type CycleUpdateInput = { id: string; name?: string; startsAt?: number; endsAt?: number; status?: 'upcoming' | 'active' | 'completed' };
export type DigestCreateInput = {
  kind: 'cycle_digest' | 'stale_claim_sweep' | 'triage_reminder';
  scheduleKey: string;
  windowStart: number;
  windowEnd: number;
  bodyMd: string;
  proposalJson?: unknown[];
};
export type DigestResolveInput = { id: string; status: 'accepted' | 'dismissed' | 'expired' };
export type PollCreateInput = { title: string; options: string[]; issueId?: string | null };
export type PollVoteInput = { pollId: string; optionIndex: number };
export type ReviewRequestInput = { issueId: string; reviewerId: string; note?: string };
export type ReviewDecideInput = { id: string; decision: 'approve' | 'changes'; note?: string };
export type MeetingCreateInput = { title: string; startsAt: number; endsAt: number; issueId?: string | null; notes?: string };
export type MeetingNoteInput = { id: string; notes: string };
export type AgentActivityInput = { issueId: string; kind: AgentActivityKind; bodyMd: string };
export type AgentActivityResolveInput = { id: string; response: string };
type AgentPlanInput = { issueId: string; steps: string[]; replace?: boolean };
export type MemoryProposeInput = {
  key: string;
  valueMd: string;
  sourceRef: string;
  issueId?: string;
  ttlDays?: number;
};
export type MemoryDecideInput = { id: string; decision: 'accept' | 'reject' | 'forget' };
export type GuidanceSaveInput = { bodyMd: string };
export type RecipeSaveInput = { name: string; rules: RecipeRule[] };
export type RecipeActivateInput = { id: string };

export type BoardSaveInput = {
  id?: string;
  title: string;
  sceneJson: string;
};

export type Command =
  | (CommandBase & { type: 'issue.create'; input: CreateIssueInput })
  | (CommandBase & { type: 'issue.update'; input: UpdateIssueInput })
  | (CommandBase & { type: 'decision.log'; input: LogDecisionInput })
  | (CommandBase & { type: 'board.save'; input: BoardSaveInput })
  | (CommandBase & { type: 'doc.create'; input: DocCreateInput })
  | (CommandBase & { type: 'comment.add'; input: CommentAddInput })
  | (CommandBase & { type: 'issue.triage'; input: TriageIssueInput })
  | (CommandBase & { type: 'issue.claim'; input: ClaimInput })
  | (CommandBase & { type: 'issue.heartbeat'; input: ClaimInput })
  | (CommandBase & { type: 'issue.release'; input: ClaimInput })
  | (CommandBase & { type: 'issue.handoff'; input: HandoffInput })
  | (CommandBase & { type: 'comment.frame'; input: FrameCommentInput })
  | (CommandBase & { type: 'approval.decide'; input: ApprovalInput })
  | (CommandBase & { type: 'approval.revert'; input: RevertApprovalInput })
  | (CommandBase & { type: 'cycle.create'; input: CycleCreateInput })
  | (CommandBase & { type: 'cycle.update'; input: CycleUpdateInput })
  | (CommandBase & { type: 'digest.create'; input: DigestCreateInput })
  | (CommandBase & { type: 'digest.resolve'; input: DigestResolveInput })
  | (CommandBase & { type: 'poll.create'; input: PollCreateInput })
  | (CommandBase & { type: 'poll.vote'; input: PollVoteInput })
  | (CommandBase & { type: 'review.request'; input: ReviewRequestInput })
  | (CommandBase & { type: 'review.decide'; input: ReviewDecideInput })
  | (CommandBase & { type: 'meeting.create'; input: MeetingCreateInput })
  | (CommandBase & { type: 'meeting.note'; input: MeetingNoteInput })
  | (CommandBase & { type: 'agent.activity'; input: AgentActivityInput })
  | (CommandBase & { type: 'agent.activity.resolve'; input: AgentActivityResolveInput })
  | (CommandBase & { type: 'agent.plan'; input: AgentPlanInput })
  | (CommandBase & { type: 'memory.propose'; input: MemoryProposeInput })
  | (CommandBase & { type: 'memory.decide'; input: MemoryDecideInput })
  | (CommandBase & { type: 'guidance.save'; input: GuidanceSaveInput })
  | (CommandBase & { type: 'recipe.save'; input: RecipeSaveInput })
  | (CommandBase & { type: 'recipe.activate'; input: RecipeActivateInput });

/**
 * Decisions, approvals and standing rules are human-only. Enforced at the IPC
 * seam and again in the DB command path — an agent must never approve its own
 * write or change the rules it operates under.
 */
export const HUMAN_ONLY_COMMANDS = [
  'approval.decide', 'approval.revert', 'review.decide',
  'memory.decide', 'guidance.save', 'recipe.save', 'recipe.activate',
  'agent.activity.resolve',
] as const;

export function isHumanOnlyCommand(type: string): boolean {
  return (HUMAN_ONLY_COMMANDS as readonly string[]).includes(type);
}
