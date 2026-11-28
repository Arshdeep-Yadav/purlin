import { ulid, type Command, type Issue } from '@purlin/core';
import type { Member } from '../shared';
import type { GuideDestination } from './guide';

export type ManageTool = { name: string; description: string; arguments: Record<string, string> };

/** The complete, whitelisted vocabulary the LLM may choose from. No write happens without human approval. */
export const MANAGE_TOOLS: ManageTool[] = [
  { name: 'navigate', description: 'Open a Purlin view', arguments: { view: 'one of issues, board, timeline, decisions, whiteboards, queue, agents, meetings, profile, settings' } },
  { name: 'issue.create', description: 'Create a new issue', arguments: { title: 'string', description: 'string', stateId: 'string', priority: 'number 0-4' } },
  { name: 'issue.update', description: 'Patch an existing issue', arguments: { id: 'issue identifier or id', title: 'string', description: 'string', stateId: 'string', priority: 'number', labels: 'string array', estimate: 'number', startAt: 'epoch ms', dueAt: 'epoch ms' } },
  { name: 'decision.log', description: 'Record a decision with context and alternatives', arguments: { title: 'string', contextMd: 'string', decisionMd: 'string', alternatives: 'string array' } },
  { name: 'comment.add', description: 'Comment on an issue', arguments: { issueId: 'issue identifier or id', body: 'string' } },
  { name: 'poll.create', description: 'Create a poll with two to eight options', arguments: { title: 'string', options: 'string array', issueId: 'issue identifier or id' } },
  { name: 'poll.vote', description: 'Vote in a poll', arguments: { pollId: 'poll id', optionIndex: 'number' } },
  { name: 'review.request', description: 'Request a review from a named member', arguments: { issueId: 'issue identifier or id', reviewerId: 'member id', note: 'string' } },
  { name: 'review.decide', description: 'Approve a review or request changes', arguments: { id: 'review id', decision: 'approve or changes' } },
  { name: 'meeting.create', description: 'Schedule a local meeting', arguments: { title: 'string', startsAt: 'epoch ms', endsAt: 'epoch ms', notes: 'string', issueId: 'issue identifier or id' } },
  { name: 'meeting.note', description: 'Replace meeting notes', arguments: { id: 'meeting id', notes: 'string' } },
  { name: 'handoff.write', description: 'Write an agent handoff packet on an issue', arguments: { issueId: 'issue identifier or id', tried: 'string', failed: 'string', next: 'string', openQuestions: 'string' } },
  { name: 'issue.claim', description: 'Claim an issue for an agent session', arguments: { issueId: 'issue identifier or id', agentId: 'string', sessionId: 'string' } },
  { name: 'issue.release', description: 'Release an issue claim', arguments: { issueId: 'issue identifier or id', agentId: 'string', sessionId: 'string' } },
  { name: 'relation.link', description: 'Link two issues with a typed relation', arguments: { sourceId: 'issue identifier or id', targetId: 'issue identifier or id', type: 'blocks, blocked_by, relates_to, duplicates, implements, supersedes or discovered_from' } },
  { name: 'frame.comment', description: 'Comment on a whiteboard frame without mutating the canvas', arguments: { boardId: 'whiteboard id', frameId: 'string', body: 'string' } },
  { name: 'profile.update', description: 'Update local profile fields', arguments: { displayName: 'string', role: 'string', timezone: 'string', providerId: 'ollama, lmstudio or openai' } },
  { name: 'sync.now', description: 'Push and pull with the configured team hub', arguments: {} },
  { name: 'workspace.lock', description: 'Lock the workspace until the local account signs in again', arguments: {} },
];

export const TOOL_CATALOG_TEXT = JSON.stringify(MANAGE_TOOLS);

/** These still propose-only writes, but change shared state or access; name them in a second confirm. */
export const HIGH_IMPACT_TOOLS = ['sync.now', 'workspace.lock', 'issue.claim', 'issue.release', 'review.decide'] as const;
export const requiresSecondConfirm = (tool: string): boolean =>
  (HIGH_IMPACT_TOOLS as readonly string[]).includes(tool);

/** Tier 1 is read-only. Tier 2 is granted by the explicit human toggle and still only proposes writes. */
export type TrustTier = 1 | 2;
export const TRUST_TIERS: Record<TrustTier, readonly string[]> = {
  1: ['navigate'],
  2: MANAGE_TOOLS.map((tool) => tool.name),
};

const TEXT_BOUNDS: Record<string, number> = {
  title: 500,
  description: 4000,
  body: 4000,
  notes: 8000,
  note: 500,
  contextMd: 8000,
  decisionMd: 8000,
  tried: 4000,
  failed: 4000,
  next: 4000,
  openQuestions: 4000,
};
const ARRAY_BOUNDS: Record<string, { item: number; count: number }> = {
  options: { item: 200, count: 8 },
  labels: { item: 48, count: 12 },
  alternatives: { item: 500, count: 12 },
};

/** Reject a tool call outside the tier or with arguments beyond the reducer's limits. */
export function assertBounds(args: Record<string, unknown>, tool: string, tier: TrustTier = 2): boolean {
  if (!TRUST_TIERS[tier].includes(tool)) return false;
  for (const [key, max] of Object.entries(TEXT_BOUNDS)) {
    const value = args[key];
    if (typeof value === 'string' && value.length > max) return false;
  }
  for (const [key, limit] of Object.entries(ARRAY_BOUNDS)) {
    const value = args[key];
    if (value === undefined) continue;
    if (!Array.isArray(value) || value.length > limit.count) return false;
    if (value.some((item) => typeof item !== 'string' || item.length > limit.item)) return false;
  }
  const priority = args.priority;
  if (priority !== undefined && (typeof priority !== 'number' || !Number.isInteger(priority) || priority < 0 || priority > 4)) return false;
  const estimate = args.estimate;
  if (estimate !== undefined && (typeof estimate !== 'number' || !Number.isFinite(estimate) || estimate < 0 || estimate > 1000)) return false;
  const optionIndex = args.optionIndex;
  if (optionIndex !== undefined && (typeof optionIndex !== 'number' || !Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex > 7)) return false;
  for (const key of ['startsAt', 'endsAt', 'dueAt']) {
    const value = args[key];
    if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)) return false;
  }
  return true;
}

export type ProposalRisk = 'read-only' | 'low' | 'medium' | 'high';
export type ProposalDiff = { field: string; from: string; to: string };
export type ProposalDescription = { label: string; risk: ProposalRisk; diffs: ProposalDiff[]; lines: string[] };

const DIFF_IGNORED = new Set([
  'id', 'issueId', 'pollId', 'reviewId', 'meetingId', 'agentId', 'boardId', 'frameId',
  'sourceId', 'targetId', 'commandId', 'actor', 'expectedVersion',
]);
const formatValue = (value: unknown): string => {
  if (value === undefined || value === null) return '(none)';
  if (Array.isArray(value)) return value.length ? value.map(String).join(', ') : '(none)';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

/** Pure, field-level description of what approving a proposal would change. */
export function describeProposal(
  planned: PlannedAction | Command | null | undefined,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
): ProposalDescription {
  const action = planned && 'command' in planned ? planned : null;
  const command = action?.command ?? (planned && 'type' in planned ? planned : undefined);
  let tool: string = command && 'type' in command ? command.type : '';
  if (!tool && action?.sync) tool = 'sync.now';
  if (!tool && action?.lock) tool = 'workspace.lock';
  const input = command && 'input' in command ? command.input as Record<string, unknown> : {};
  const risk: ProposalRisk = !tool || tool === 'navigate' ? 'read-only'
    : tool === 'approval.decide' || tool === 'sync.now' || tool === 'workspace.lock' ? 'high'
    : ['issue.update', 'meeting.note', 'review.decide', 'poll.vote', 'issue.claim', 'issue.release'].includes(tool) ? 'medium'
    : 'low';
  const target = after ?? input;
  const diffs: ProposalDiff[] = [];
  for (const [field, value] of Object.entries(target)) {
    if (DIFF_IGNORED.has(field)) continue;
    const from = formatValue(before?.[field]);
    const to = formatValue(value);
    if (from !== to) diffs.push({ field, from, to });
  }
  return {
    label: tool ? tool.replace('.', ' ') : 'No change',
    risk,
    diffs,
    lines: diffs.map((diff) => `${diff.field}: ${diff.from} → ${diff.to}`),
  };
}

const str = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value : null;
const num = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;
const strings = (value: unknown): string[] | null => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : null;

export type PlannedAction = {
  command?: Command;
  view?: GuideDestination;
  profilePatch?: Partial<import('../shared').Profile>;
  relation?: { sourceId: string; targetId: string; type: string };
  sync?: boolean;
  lock?: boolean;
  summary: string;
};

/** Offline fallback when no LLM provider is running: the same bounded actions, matched by intent. */
export function planLocalAction(text: string, issues: Issue[], members: Member[], tier: TrustTier = 2): PlannedAction | null {
  const lower = text.trim().toLowerCase();
  const views: Record<string, GuideDestination> = {
    issues: 'issues', board: 'kanban', timeline: 'timeline', decisions: 'decisions',
    whiteboards: 'boards', queue: 'queue', agents: 'agents', meetings: 'meetings', profile: 'profile', settings: 'settings',
  };
  const open = lower.match(/^(?:open|go to|show)\s+(issues|board|timeline|decisions|whiteboards|queue|agents|meetings|profile|settings)/);
  if (open?.[1]) return { view: views[open[1]]!, summary: `Open ${open[1]}` };
  if (/sync now|sync with (the )?hub/.test(lower)) return { summary: 'Sync with the team hub', sync: true };
  if (/lock (the )?workspace/.test(lower)) return { summary: 'Lock the workspace', lock: true };

  const createIssue = lower.match(/(?:create|add) (?:an? )?issue (?:called|named|titled)?\s*(.+)/);
  if (createIssue?.[1]) {
    return planToolAction('issue.create', { title: createIssue[1].trim() }, issues, members, tier);
  }
  const schedule = lower.match(/(?:schedule|create) (?:a )?meeting (?:called|named|titled)?\s*(.+)/);
  if (schedule?.[1]) {
    const startsAt = Date.now() + 60_000;
    return planToolAction('meeting.create', { title: schedule[1].trim(), startsAt, endsAt: startsAt + 1_800_000 }, issues, members, tier);
  }
  const poll = lower.match(/(?:create|start) (?:a )?poll (?:called|named|titled|about)?\s*(.+)/);
  if (poll?.[1]) {
    const options = poll[1].split(/\s+or\s+|,\s*/).map((part) => part.trim()).filter(Boolean).slice(0, 8);
    return planToolAction('poll.create', { title: poll[1].trim(), options: options.length >= 2 ? options : ['Yes', 'No'] }, issues, members, tier);
  }
  const handoff = lower.match(/write (?:a )?handoff on\s+(\S+)/);
  if (handoff?.[1]) {
    return planToolAction('handoff.write', { issueId: handoff[1], tried: 'Tried so far', next: 'Next step' }, issues, members, tier);
  }
  return null;
}

export function planToolAction(
  tool: string,
  args: Record<string, unknown>,
  issues: Issue[],
  members: Member[],
  tier: TrustTier = 2,
): PlannedAction | null {
  if (!assertBounds(args, tool, tier)) return null;
  const actor = { type: 'user' as const, id: 'local' };
  const resolve = (value: unknown): string | null => {
    const id = str(value);
    if (!id) return null;
    return issues.find((issue) => issue.id === id || issue.identifier === id)?.id ?? null;
  };
  const commandId = ulid();

  switch (tool) {
    case 'navigate': {
      const views: GuideDestination[] = ['issues', 'kanban', 'timeline', 'decisions', 'boards', 'queue', 'agents', 'meetings', 'profile', 'settings'];
      const view = str(args.view);
      return view && views.includes(view as GuideDestination) ? { view: view as GuideDestination, summary: `Open ${view}` } : null;
    }
    case 'issue.create': {
      const title = str(args.title);
      if (!title) return null;
      return {
        summary: `Create issue “${title}”`,
        command: {
          type: 'issue.create', commandId, actor,
          input: {
            title,
            description: str(args.description) ?? undefined,
            stateId: str(args.stateId) ?? undefined,
            priority: num(args.priority) ?? undefined,
          },
        },
      };
    }
    case 'issue.update': {
      const id = resolve(args.id);
      if (!id) return null;
      const patch: Record<string, unknown> = { id };
      for (const key of ['title', 'description', 'stateId'] as const) {
        const value = str(args[key]);
        if (value) patch[key] = value;
      }
      if (num(args.priority) !== null) patch.priority = num(args.priority);
      const labels = strings(args.labels);
      if (labels) patch.labels = labels;
      if (num(args.estimate) !== null) patch.estimate = num(args.estimate);
      if (num(args.startAt) !== null) patch.startAt = num(args.startAt);
      if (num(args.dueAt) !== null) patch.dueAt = num(args.dueAt);
      return { summary: `Update issue ${str(args.id)}`, command: { type: 'issue.update', commandId, actor, input: patch as never } };
    }
    case 'decision.log': {
      const title = str(args.title);
      const contextMd = str(args.contextMd);
      const decisionMd = str(args.decisionMd);
      if (!title || !contextMd || !decisionMd) return null;
      return {
        summary: `Log decision “${title}”`,
        command: {
          type: 'decision.log', commandId, actor,
          input: { title, contextMd, decisionMd, alternatives: strings(args.alternatives) ?? [] },
        },
      };
    }
    case 'comment.add': {
      const issueId = resolve(args.issueId);
      const body = str(args.body);
      if (!issueId || !body) return null;
      return { summary: `Comment on issue ${issueId}`, command: { type: 'comment.add', commandId, actor, input: { issueId, body } } };
    }
    case 'poll.create': {
      const title = str(args.title);
      const options = strings(args.options)?.filter(Boolean);
      if (!title || !options || options.length < 2) return null;
      return {
        summary: `Create poll “${title}”`,
        command: {
          type: 'poll.create', commandId, actor,
          input: { title, options, issueId: resolve(args.issueId) },
        },
      };
    }
    case 'poll.vote': {
      const pollId = str(args.pollId);
      const optionIndex = num(args.optionIndex);
      if (!pollId || optionIndex === null || !Number.isInteger(optionIndex) || optionIndex < 0) return null;
      return { summary: `Vote option ${optionIndex} in poll ${pollId}`, command: { type: 'poll.vote', commandId, actor, input: { pollId, optionIndex } } };
    }
    case 'review.request': {
      const issueId = resolve(args.issueId);
      const reviewerId = str(args.reviewerId);
      if (!issueId || !reviewerId || !members.some((member) => member.id === reviewerId)) return null;
      return {
        summary: `Request review from ${reviewerId}`,
        command: { type: 'review.request', commandId, actor, input: { issueId, reviewerId, note: str(args.note) ?? '' } },
      };
    }
    case 'review.decide': {
      const id = str(args.id);
      const decision = args.decision === 'approve' ? 'approve' : args.decision === 'changes' ? 'changes' : null;
      if (!id || !decision) return null;
      return { summary: `${decision} review ${id}`, command: { type: 'review.decide', commandId, actor, input: { id, decision } } };
    }
    case 'meeting.create': {
      const title = str(args.title);
      const startsAt = num(args.startsAt);
      const endsAt = num(args.endsAt);
      if (!title || startsAt === null || endsAt === null || endsAt <= startsAt) return null;
      return {
        summary: `Schedule meeting “${title}”`,
        command: {
          type: 'meeting.create', commandId, actor,
          input: { title, startsAt, endsAt, notes: str(args.notes) ?? '', issueId: resolve(args.issueId) },
        },
      };
    }
    case 'meeting.note': {
      const id = str(args.id);
      const notes = str(args.notes);
      if (!id || notes === null) return null;
      return { summary: `Save notes on meeting ${id}`, command: { type: 'meeting.note', commandId, actor, input: { id, notes } } };
    }
    case 'handoff.write': {
      const issueId = resolve(args.issueId);
      if (!issueId) return null;
      return {
        summary: `Write handoff on ${str(args.issueId)}`,
        command: {
          type: 'issue.handoff', commandId, actor,
          input: {
            issueId,
            tried: str(args.tried) ?? '', failed: str(args.failed) ?? '',
            next: str(args.next) ?? '', openQuestions: str(args.openQuestions) ?? '',
          },
        },
      };
    }
    case 'issue.claim':
    case 'issue.release': {
      const issueId = resolve(args.issueId);
      const agentId = str(args.agentId);
      const sessionId = str(args.sessionId);
      if (!issueId || !agentId || !sessionId) return null;
      return {
        summary: `${tool === 'issue.claim' ? 'Claim' : 'Release'} ${str(args.issueId)} for ${agentId}`,
        command: {
          type: tool === 'issue.claim' ? 'issue.claim' : 'issue.release', commandId,
          actor: { type: 'agent', id: agentId, sessionId },
          input: { issueId, agentId, sessionId },
        },
      };
    }
    case 'relation.link': {
      const sourceId = resolve(args.sourceId);
      const targetId = resolve(args.targetId);
      const type = str(args.type);
      const allowed = ['blocks', 'blocked_by', 'relates_to', 'duplicates', 'implements', 'supersedes', 'discovered_from'];
      if (!sourceId || !targetId || sourceId === targetId || !type || !allowed.includes(type)) return null;
      return {
        summary: `${type} ${str(args.sourceId)} → ${str(args.targetId)}`,
        relation: { sourceId, targetId, type },
      };
    }
    case 'frame.comment': {
      const boardId = str(args.boardId);
      const frameId = str(args.frameId);
      const body = str(args.body);
      if (!boardId || !frameId || !body) return null;
      return {
        summary: `Comment on frame ${frameId}`,
        command: { type: 'comment.frame', commandId, actor, input: { boardId, frameId, body } },
      };
    }
    case 'profile.update': {
      const patch: Partial<import('../shared').Profile> = {};
      const displayName = str(args.displayName);
      const role = str(args.role);
      const timezone = str(args.timezone);
      const providerId = str(args.providerId);
      if (displayName) patch.displayName = displayName;
      if (role) patch.role = role;
      if (timezone) patch.timezone = timezone;
      if (providerId && ['ollama', 'lmstudio', 'openai'].includes(providerId)) patch.providerId = providerId;
      return Object.keys(patch).length ? { summary: 'Update local profile', profilePatch: patch } : null;
    }
    case 'sync.now':
      return { summary: 'Sync with the team hub', sync: true };
    case 'workspace.lock':
      return { summary: 'Lock the workspace', lock: true };
    default:
      return null;
  }
}
