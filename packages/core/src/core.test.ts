import { describe, expect, it } from 'vitest';
import { applyCommand } from './reducer.js';
import { ulid, identifier } from './ids.js';
import { compareHlc, nowHlc, serializeHlc } from './hlc.js';
import type { DomainState } from './types.js';

function state(): DomainState {
  return {
    workspace: {
      id: '01J00000000000000000000000',
      name: 'Test',
      slug: 'test',
      team: { id: 'team1', key: 'PUR', name: 'Purlin', nextNumber: 1 },
      states: [
        { id: 's1', teamId: 'team1', name: 'Backlog', category: 'backlog', color: '#777', position: 0 },
        { id: 's2', teamId: 'team1', name: 'In Progress', category: 'started', color: '#fc0', position: 1 },
      ],
    },
    issues: {},
    decisions: {},
    whiteboards: {},
    docs: {},
    comments: {},
    claims: {},
    handoffs: {},
    approvals: {},
    polls: {}, votes: {}, reviews: {}, meetings: {},
  };
}

const actor = { type: 'user' as const, id: 'user1' };

describe('ids', () => {
  it('makes sortable ULIDs', () => {
    const a = ulid(1_700_000_000_000);
    const b = ulid(1_700_000_000_001);
    expect(a).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(a < b).toBe(true);
    expect(identifier('PUR', 142)).toBe('PUR-142');
  });
});

describe('hlc', () => {
  it('increments within the same millisecond and sorts', () => {
    const a = nowHlc('dev-a', undefined, 1000);
    const b = nowHlc('dev-a', a, 1000);
    expect(b.counter).toBeGreaterThan(a.counter);
    expect(compareHlc(a, b)).toBeLessThan(0);
    expect(serializeHlc(b)).toMatch(/^[0-9a-f]{12}-[0-9a-f]{6}-dev-a$/);
  });
});

describe('agent claims', () => {
  it('lets one agent claim an issue and blocks a second', () => {
    const base = applyCommand(state(), {
      type: 'issue.create', commandId: 'ci', actor, input: { title: 'Claim me' },
    }, 1000);
    if (!base.ok) return;
    const issue = Object.values(base.value.issues)[0]!;
    const first = applyCommand(base.value, {
      type: 'issue.claim', commandId: 'cl1', actor,
      input: { issueId: issue.id, agentId: 'codex', sessionId: 's1' },
    }, 1001);
    expect(first.ok).toBe(true);
    const second = applyCommand(first.ok ? first.value : base.value, {
      type: 'issue.claim', commandId: 'cl2', actor,
      input: { issueId: issue.id, agentId: 'claude', sessionId: 's2' },
    }, 1002);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.code).toBe('CLAIMED');
  });
});

describe('boards', () => {
  it('creates a board with a scene payload', () => {
    const result = applyCommand(state(), {
      type: 'board.save', commandId: 'cb', actor,
      input: { title: 'Retry flow', sceneJson: '{"type":"excalidraw","elements":[]}' },
    }, 1000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const board = Object.values(result.value.whiteboards)[0]!;
    expect(board.title).toBe('Retry flow');
    expect(board.sceneJson).toContain('elements');
  });
});

describe('reducer', () => {
  it('creates an issue with a stable identifier and increments the team counter', () => {
    const result = applyCommand(state(), {
      type: 'issue.create',
      commandId: 'c1',
      actor,
      input: { title: 'Retry billing webhooks' },
    }, 1000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const issue = Object.values(result.value.issues)[0]!;
    expect(issue.identifier).toBe('PUR-1');
    expect(result.value.workspace.team.nextNumber).toBe(2);
    expect(issue.version).toBe(1);
  });

  it('rejects an empty title without mutating state', () => {
    const before = state();
    const result = applyCommand(before, {
      type: 'issue.create', commandId: 'c2', actor, input: { title: '   ' },
    });
    expect(result.ok).toBe(false);
    expect(before.workspace.team.nextNumber).toBe(1);
  });

  it('updates with optimistic version checking', () => {
    const created = applyCommand(state(), {
      type: 'issue.create', commandId: 'c3', actor, input: { title: 'A' },
    }, 1000);
    if (!created.ok) throw new Error('setup failed');
    const id = Object.keys(created.value.issues)[0]!;
    const good = applyCommand(created.value, {
      type: 'issue.update', commandId: 'c4', actor,
      input: { id, title: 'B', expectedVersion: 1 },
    }, 1001);
    expect(good.ok).toBe(true);
    if (good.ok) expect(good.value.issues[id]!.version).toBe(2);

    const bad = applyCommand(created.value, {
      type: 'issue.update', commandId: 'c5', actor,
      input: { id, title: 'C', expectedVersion: 9 },
    });
    expect(bad.ok).toBe(false);
  });
});

describe('scheduling, labels and estimates', () => {
  const created = () => {
    const result = applyCommand(state(), { type: 'issue.create', commandId: 'c1', actor, input: { title: 'A' } }, 1000);
    if (!result.ok) throw new Error('setup failed');
    return { value: result.value, id: Object.keys(result.value.issues)[0]! };
  };

  it('creates issues with empty labels, no estimate and no dates', () => {
    const { value } = created();
    const issue = Object.values(value.issues)[0]!;
    expect(issue.labels).toEqual([]);
    expect(issue.estimate).toBeNull();
    expect(issue.startAt).toBeNull();
    expect(issue.dueAt).toBeNull();
  });

  it('normalizes labels: trims, dedupes case-insensitively, caps', () => {
    const result = applyCommand(state(), {
      type: 'issue.create', commandId: 'c1', actor,
      input: { title: 'A', labels: [' bug ', 'BUG', 'agent-ready', '', 'design', 'x'.repeat(60)] },
    }, 1000);
    if (!result.ok) throw new Error('setup failed');
    const issue = Object.values(result.value.issues)[0]!;
    expect(issue.labels).toEqual(['bug', 'agent-ready', 'design', 'x'.repeat(48)]);
  });

  it('rejects a due date before the start date', () => {
    const { value, id } = created();
    const bad = applyCommand(value, {
      type: 'issue.update', commandId: 'c2', actor,
      input: { id, startAt: 2000, dueAt: 1500 },
    }, 1001);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe('INVALID_RANGE');
    const create = applyCommand(state(), {
      type: 'issue.create', commandId: 'c3', actor, input: { title: 'A', startAt: 2000, dueAt: 1500 },
    }, 1000);
    expect(create.ok).toBe(false);
  });

  it('persists scheduling fields and estimates', () => {
    const { value, id } = created();
    const updated = applyCommand(value, {
      type: 'issue.update', commandId: 'c2', actor,
      input: { id, startAt: 1000, dueAt: 5000, estimate: 3, labels: ['design'] },
    }, 1001);
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const issue = updated.value.issues[id]!;
    expect(issue.startAt).toBe(1000);
    expect(issue.dueAt).toBe(5000);
    expect(issue.estimate).toBe(3);
    expect(issue.labels).toEqual(['design']);
  });
});

describe('polls, reviews and meetings', () => {
  it('creates a poll and keeps one vote per actor', () => {
    const poll = applyCommand(state(), {
      type: 'poll.create', commandId: 'p1', actor, input: { title: 'Pick a path', options: ['A', 'B', 'A'] },
    });
    expect(poll.ok).toBe(true);
    if (!poll.ok) return;
    const id = Object.keys(poll.value.polls)[0]!;
    expect(poll.value.polls[id]!.options).toEqual(['A', 'B']);
    const voted = applyCommand(poll.value, {
      type: 'poll.vote', commandId: 'p2', actor, input: { pollId: id, optionIndex: 1 },
    });
    expect(voted.ok).toBe(true);
    const changed = applyCommand(voted.ok ? voted.value : poll.value, {
      type: 'poll.vote', commandId: 'p3', actor, input: { pollId: id, optionIndex: 0 },
    });
    expect(changed.ok).toBe(true);
    if (changed.ok) expect(Object.keys(changed.value.votes)).toHaveLength(1);
  });

  it('requires a human decision on reviews', () => {
    const created = applyCommand(state(), {
      type: 'issue.create', commandId: 'p1', actor, input: { title: 'Review me' },
    });
    if (!created.ok) throw new Error('setup failed');
    const issueId = Object.keys(created.value.issues)[0]!;
    const requested = applyCommand(created.value, {
      type: 'review.request', commandId: 'p2', actor, input: { issueId, reviewerId: 'ada' },
    });
    expect(requested.ok).toBe(true);
    if (!requested.ok) return;
    const id = Object.keys(requested.value.reviews)[0]!;
    const decided = applyCommand(requested.value, {
      type: 'review.decide', commandId: 'p3', actor, input: { id, decision: 'changes', note: 'Split it' },
    });
    expect(decided.ok).toBe(true);
    if (decided.ok) expect(decided.value.reviews[id]!.status).toBe('changes');
  });

  it('schedules a meeting with notes and rejects an empty range', () => {
    const bad = applyCommand(state(), {
      type: 'meeting.create', commandId: 'p1', actor, input: { title: 'Bad', startsAt: 2000, endsAt: 1000 },
    });
    expect(bad.ok).toBe(false);
    const good = applyCommand(state(), {
      type: 'meeting.create', commandId: 'p2', actor, input: { title: 'Standup', startsAt: 1000, endsAt: 2000 },
    });
    expect(good.ok).toBe(true);
    if (!good.ok) return;
    const id = Object.keys(good.value.meetings)[0]!;
    const noted = applyCommand(good.value, {
      type: 'meeting.note', commandId: 'p3', actor, input: { id, notes: 'Discussed blockers' },
    });
    expect(noted.ok).toBe(true);
    if (noted.ok) expect(noted.value.meetings[id]!.notes).toContain('blockers');
  });
});

describe('triage intake', () => {
  it('files an incoming issue straight into triage without a snooze', () => {
    const result = applyCommand(state(), {
      type: 'issue.create', commandId: 't1', actor, input: { title: 'Incoming report', triage: true },
    }, 1000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const issue = Object.values(result.value.issues)[0]!;
    expect(issue.triage).toBe(true);
    expect(issue.snoozedUntil).toBeNull();
  });

  it('leaves ordinary issues out of triage', () => {
    const result = applyCommand(state(), {
      type: 'issue.create', commandId: 't2', actor, input: { title: 'Planned' },
    }, 1000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.values(result.value.issues)[0]!.triage).toBe(false);
  });

  it('defers triage validation and persistence to the DB path', () => {
    const base = state();
    const result = applyCommand(base, {
      type: 'issue.triage', commandId: 't3', actor, input: { id: 'missing', action: 'accept' },
    }, 1000);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe(base);
  });
});

describe('reversible approvals', () => {
  const approved = () => ({
    ...state(),
    approvals: {
      a1: { id: 'a1', issueId: 'i1', actorId: 'codex', patchJson: '{}', status: 'approved' as const, createdAt: 1 },
      a2: { id: 'a2', issueId: 'i1', actorId: 'codex', patchJson: '{}', status: 'pending' as const, createdAt: 2 },
    },
  });

  it('marks only approved writes as reverted', () => {
    const reverted = applyCommand(approved(), { type: 'approval.revert', commandId: 'r1', actor, input: { id: 'a1' } });
    expect(reverted.ok).toBe(true);
    if (reverted.ok) {
      expect(reverted.value.approvals.a1!.revertedAt).toBeGreaterThan(0);
      expect(reverted.value.approvals.a2!.revertedAt).toBeUndefined();
      expect(applyCommand(reverted.value, { type: 'approval.revert', commandId: 'r2', actor, input: { id: 'a1' } }).ok).toBe(false);
    }
    expect(applyCommand(approved(), { type: 'approval.revert', commandId: 'r3', actor, input: { id: 'a2' } }).ok).toBe(false);
    expect(applyCommand(approved(), { type: 'approval.revert', commandId: 'r4', actor, input: { id: 'missing' } }).ok).toBe(false);
  });
});
