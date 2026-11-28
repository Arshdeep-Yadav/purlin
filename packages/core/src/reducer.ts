import { identifier, ulid } from './ids.js';
import { err, ok, type DomainError, type Result } from './result.js';
import type { Command } from './commands.js';
import type { Claim, Comment, Decision, Doc, DomainState, Handoff, Issue, Meeting, Poll, PollVote, Review, Whiteboard } from './types.js';

function validateTitle(title: string): Result<string, DomainError> {
  const trimmed = title.trim();
  if (!trimmed) return err({ code: 'INVALID_TITLE', message: 'Title is required', field: 'title' });
  if (trimmed.length > 500) return err({ code: 'TITLE_TOO_LONG', message: 'Title must be ≤500 chars', field: 'title' });
  return ok(trimmed);
}

function nextSortOrder(state: DomainState): string {
  return (Object.keys(state.issues).length + 1).toString().padStart(8, '0');
}

function normalizeLabels(labels: string[] | undefined): string[] {
  if (!Array.isArray(labels)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of labels) {
    const label = String(raw).trim().slice(0, 48);
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    result.push(label);
    if (result.length >= 12) break;
  }
  return result;
}

function normalizeEstimate(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const estimate = Number(value);
  if (!Number.isFinite(estimate) || estimate < 0 || estimate > 1000) return null;
  return Math.round(estimate);
}

function normalizeDate(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const date = Number(value);
  if (!Number.isFinite(date) || date <= 0) return null;
  return date;
}

/** Pure reducer shared by Main and the optimistic renderer. */
export function applyCommand(state: DomainState, command: Command, now = Date.now()): Result<DomainState, DomainError> {
  switch (command.type) {
    case 'issue.create': {
      const title = validateTitle(command.input.title);
      if (!title.ok) return err(title.error);
      const startAt = normalizeDate(command.input.startAt);
      const dueAt = normalizeDate(command.input.dueAt);
      if (startAt != null && dueAt != null && startAt > dueAt) {
        return err({ code: 'INVALID_RANGE', message: 'Start date must be before the due date', field: 'startAt' });
      }
      const team = state.workspace.team;
      const number = team.nextNumber;
      const issue: Issue = {
        id: ulid(now),
        workspaceId: state.workspace.id,
        teamId: team.id,
        projectId: command.input.projectId ?? null,
        number,
        identifier: identifier(team.key, number),
        title: title.value,
        description: command.input.description ?? '',
        stateId: command.input.stateId ?? state.workspace.states[0]?.id ?? '',
        priority: command.input.priority ?? 0,
        assigneeId: command.input.assigneeId ?? null,
        creatorId: command.actor.id,
        cycleId: command.input.cycleId ?? null,
        moduleId: command.input.moduleId ?? null,
        parentId: command.input.parentId ?? null,
        sortOrder: nextSortOrder(state),
        version: 1,
        labels: normalizeLabels(command.input.labels),
        estimate: normalizeEstimate(command.input.estimate),
        startAt,
        dueAt,
        triage: command.input.triage ?? false,
        snoozedUntil: null,
        createdAt: now,
        updatedAt: now,
      };
      return ok({
        ...state,
        workspace: { ...state.workspace, team: { ...team, nextNumber: number + 1 } },
        issues: { ...state.issues, [issue.id]: issue },
      });
    }

    case 'issue.update': {
      const existing = state.issues[command.input.id];
      if (!existing) return err({ code: 'NOT_FOUND', message: 'Issue not found', field: 'id' });
      if (command.input.expectedVersion !== undefined && command.input.expectedVersion !== existing.version) {
        return err({ code: 'VERSION_CONFLICT', message: 'Issue changed since it was loaded', field: 'expectedVersion' });
      }
      if (command.input.title !== undefined) {
        const title = validateTitle(command.input.title);
        if (!title.ok) return err(title.error);
      }
      const patch = { ...command.input } as Partial<Issue>;
      delete (patch as { id?: string }).id;
      delete (patch as { expectedVersion?: number }).expectedVersion;
      if (command.input.labels !== undefined) patch.labels = normalizeLabels(command.input.labels);
      if (command.input.estimate !== undefined) patch.estimate = normalizeEstimate(command.input.estimate);
      if (command.input.startAt !== undefined) patch.startAt = normalizeDate(command.input.startAt);
      if (command.input.dueAt !== undefined) patch.dueAt = normalizeDate(command.input.dueAt);
      const start = patch.startAt !== undefined ? patch.startAt : existing.startAt;
      const due = patch.dueAt !== undefined ? patch.dueAt : existing.dueAt;
      if (start != null && due != null && start > due) {
        return err({ code: 'INVALID_RANGE', message: 'Start date must be before the due date', field: 'startAt' });
      }
      return ok({
        ...state,
        issues: {
          ...state.issues,
          [existing.id]: { ...existing, ...patch, version: existing.version + 1, updatedAt: now },
        },
      });
    }

    case 'decision.log': {
      const title = validateTitle(command.input.title);
      if (!title.ok) return err(title.error);
      const record: Decision = {
        id: ulid(now),
        workspaceId: state.workspace.id,
        title: title.value,
        contextMd: command.input.contextMd,
        decisionMd: command.input.decisionMd,
        alternatives: command.input.alternatives,
        status: 'accepted',
        actor: command.actor,
        createdAt: now,
        updatedAt: now,
      };
      return ok({ ...state, decisions: { ...state.decisions, [record.id]: record } });
    }

    case 'board.save': {
      const existing = command.input.id ? state.whiteboards[command.input.id] : undefined;
      const title = validateTitle(command.input.title);
      if (!title.ok) return err(title.error);
      const board: Whiteboard = {
        id: existing?.id ?? command.input.id ?? ulid(now),
        workspaceId: state.workspace.id,
        title: title.value,
        sceneJson: command.input.sceneJson,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      return ok({ ...state, whiteboards: { ...state.whiteboards, [board.id]: board } });
    }

    case 'doc.create': {
      const title = validateTitle(command.input.title);
      if (!title.ok) return err(title.error);
      const doc: Doc = {
        id: ulid(now),
        workspaceId: state.workspace.id,
        title: title.value,
        bodyMd: command.input.bodyMd ?? '',
        createdAt: now,
        updatedAt: now,
      };
      return ok({ ...state, docs: { ...state.docs, [doc.id]: doc } });
    }

    case 'comment.add': {
      const body = validateTitle(command.input.body);
      if (!body.ok) return err(body.error);
      const comment: Comment = {
        id: ulid(now),
        issueId: command.input.issueId,
        authorType: command.actor.type === 'agent' ? 'agent' : 'user',
        authorId: command.actor.id,
        sessionId: command.actor.sessionId ?? null,
        body: body.value,
        createdAt: now,
      };
      return ok({ ...state, comments: { ...state.comments, [comment.id]: comment } });
    }

    case 'issue.claim': {
      const { issueId, agentId, sessionId } = command.input;
      if (!state.issues[issueId]) return err({ code: 'NOT_FOUND', message: 'Issue not found', field: 'issueId' });
      const claim = state.claims[issueId];
      if (claim && (claim.agentId !== agentId || claim.sessionId !== sessionId) && now - claim.heartbeatAt < 60_000) {
        return err({ code: 'CLAIMED', message: `Issue claimed by ${claim.agentId}`, field: 'issueId' });
      }
      const nextClaim: Claim = { issueId, agentId, sessionId, claimedAt: now, heartbeatAt: now };
      return ok({ ...state, claims: { ...state.claims, [issueId]: nextClaim } });
    }

    case 'issue.heartbeat': {
      const claim = state.claims[command.input.issueId];
      if (!claim || claim.sessionId !== command.input.sessionId) {
        return err({ code: 'NOT_CLAIMED', message: 'No claim for this session' });
      }
      return ok({ ...state, claims: { ...state.claims, [claim.issueId]: { ...claim, heartbeatAt: now } } });
    }

    case 'issue.release': {
      const claim = state.claims[command.input.issueId];
      if (!claim || claim.sessionId !== command.input.sessionId) return ok(state);
      const claims = { ...state.claims };
      delete claims[claim.issueId];
      return ok({ ...state, claims });
    }

    case 'issue.handoff': {
      if (!state.issues[command.input.issueId]) return err({ code: 'NOT_FOUND', message: 'Issue not found' });
      const handoff: Handoff = { ...command.input, authorId: command.actor.id, updatedAt: now };
      return ok({ ...state, handoffs: { ...state.handoffs, [handoff.issueId]: handoff } });
    }

    case 'comment.frame':
      return ok(state);

    // Triage is validated and persisted in the DB command path; the optimistic
    // renderer deliberately leaves its issue map untouched until dispatch returns.
    case 'issue.triage':
      return ok(state);

    case 'approval.decide': {
      const approval = state.approvals[command.input.id];
      if (!approval) return err({ code: 'NOT_FOUND', message: 'Approval not found' });
      const status = command.input.decision === 'approve' ? 'approved' : 'rejected';
      return ok({ ...state, approvals: { ...state.approvals, [approval.id]: { ...approval, status } } });
    }

    case 'approval.revert': {
      const approval = state.approvals[command.input.id];
      if (!approval) return err({ code: 'NOT_FOUND', message: 'Approval not found' });
      if (approval.status !== 'approved' || approval.revertedAt != null) {
        return err({ code: 'INVALID_APPROVAL', message: 'Only an unreverted approved change can be reverted' });
      }
      return ok({ ...state, approvals: { ...state.approvals, [approval.id]: { ...approval, revertedAt: now } } });
    }

    // Cycles are persisted and validated in the DB command path; the pure
    // renderer state does not duplicate planning metadata.
    case 'cycle.create':
    case 'cycle.update':
    case 'digest.create':
    case 'digest.resolve':
      return ok(state);

    case 'poll.create': {
      const title = validateTitle(command.input.title);
      if (!title.ok) return err(title.error);
      const options = [...new Set((command.input.options ?? []).map((option) => option.trim()).filter(Boolean))].slice(0, 8);
      if (options.length < 2) return err({ code: 'INVALID_OPTIONS', message: 'A poll needs at least two options' });
      const id = ulid(now);
      const poll: Poll = {
        id, title: title.value, options, issueId: command.input.issueId ?? null,
        createdBy: command.actor.id, createdAt: now,
      };
      return ok({ ...state, polls: { ...state.polls, [id]: poll } });
    }

    case 'poll.vote': {
      const poll = state.polls[command.input.pollId];
      if (!poll) return err({ code: 'NOT_FOUND', message: 'Poll not found' });
      if (!Number.isInteger(command.input.optionIndex) || command.input.optionIndex < 0 || command.input.optionIndex >= poll.options.length) {
        return err({ code: 'INVALID_OPTION', message: 'Choose one of the poll options' });
      }
      const id = `${poll.id}:${command.actor.id}`;
      const vote: PollVote = { pollId: poll.id, optionIndex: command.input.optionIndex, actorId: command.actor.id, createdAt: now };
      return ok({ ...state, votes: { ...state.votes, [id]: vote } });
    }

    case 'review.request': {
      const issue = state.issues[command.input.issueId];
      if (!issue) return err({ code: 'NOT_FOUND', message: 'Issue not found' });
      const id = ulid(now);
      const review: Review = {
        id, issueId: issue.id, requestedBy: command.actor.id, reviewerId: command.input.reviewerId,
        status: 'requested', note: command.input.note?.slice(0, 500) ?? '', createdAt: now, updatedAt: now,
      };
      return ok({ ...state, reviews: { ...state.reviews, [id]: review } });
    }

    case 'review.decide': {
      const review = state.reviews[command.input.id];
      if (!review) return err({ code: 'NOT_FOUND', message: 'Review not found' });
      const status = command.input.decision === 'approve' ? 'approved' : 'changes';
      const note = command.input.note?.slice(0, 500) ?? '';
      return ok({
        ...state,
        reviews: { ...state.reviews, [review.id]: { ...review, status, note: note || review.note, updatedAt: now } },
      });
    }

    case 'meeting.create': {
      const title = validateTitle(command.input.title);
      if (!title.ok) return err(title.error);
      if (!Number.isFinite(command.input.startsAt) || !Number.isFinite(command.input.endsAt) || command.input.endsAt <= command.input.startsAt) {
        return err({ code: 'INVALID_RANGE', message: 'Meeting must end after it starts' });
      }
      const id = ulid(now);
      const meeting: Meeting = {
        id, title: title.value, startsAt: command.input.startsAt, endsAt: command.input.endsAt,
        issueId: command.input.issueId ?? null, notes: command.input.notes?.slice(0, 8000) ?? '',
        createdBy: command.actor.id, createdAt: now,
      };
      return ok({ ...state, meetings: { ...state.meetings, [id]: meeting } });
    }

    case 'meeting.note': {
      const meeting = state.meetings[command.input.id];
      if (!meeting) return err({ code: 'NOT_FOUND', message: 'Meeting not found' });
      return ok({
        ...state,
        meetings: { ...state.meetings, [meeting.id]: { ...meeting, notes: command.input.notes.slice(0, 8000) } },
      });
    }

    case 'agent.activity.resolve': {
      const id = typeof command.input.id === 'string' ? command.input.id.trim() : '';
      if (!id) return err({ code: 'INVALID_ID', message: 'Activity id is required', field: 'id' });
      const activity = state.agentActivities?.[id];
      if (!activity) return err({ code: 'NOT_FOUND', message: 'Activity not found', field: 'id' });
      if (activity.status === 'resolved') {
        return err({ code: 'INVALID_STATUS', message: 'Activity already resolved', field: 'id' });
      }
      const response = typeof command.input.response === 'string' ? command.input.response.trim() : '';
      if (!response) return err({ code: 'INVALID_RESPONSE', message: 'A response is required', field: 'response' });
      return ok({
        ...state,
        agentActivities: {
          ...state.agentActivities,
          [id]: { ...activity, status: 'resolved', response, resolvedAt: now },
        },
      });
    }

    // Activity and plan rows are validated and persisted in the DB command
    // path; the optimistic renderer has no activity state to update.
    case 'agent.activity':
    case 'agent.plan':
    // Memory and guidance are validated, attributed and decided in the DB
    // command path. The optimistic renderer must never promote a proposal.
    case 'memory.propose':
    case 'memory.decide':
    case 'guidance.save':
    // Recipe versions and activation are validated and persisted in the DB
    // command path. The optimistic renderer has no recipe state to update.
    case 'recipe.save':
    case 'recipe.activate':
      return ok(state);
  }
}
