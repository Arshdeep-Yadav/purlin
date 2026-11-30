import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Claim, Digest, Meeting, Poll, PollVote, Review } from '@purlin/core';
import type {
  AgentActivity, AgentMemory, Approval, ApprovalHistoryEntry, ApprovalLatency,
  Conflict, Cycle, GuidanceDoc, Member, Presence, Profile, SyncStatus, WorkspaceInfo,
} from '../shared';
import type { MetaApi } from './workspaceMeta.js';
import { loadMeta } from './workspaceMeta.js';

function info(pending: number): WorkspaceInfo { return { path: '/ws', name: 'ws', pending }; }
function sync(pending: number): SyncStatus { return { pending, lastHubSeq: 5, lastSyncAt: 1, configured: true, url: 'https://hub' }; }
function claim(id: string): Claim { return { issueId: id, agentId: 'a', sessionId: 's', claimedAt: 1, heartbeatAt: 1 }; }
function approval(id: string): Approval { return { id, issueId: 'i', actorId: 'a', patchJson: '{}', createdAt: 1 }; }
function conflict(id: string): Conflict {
  return { id, entityType: 'issue', entityId: 'i', field: 'title', localValue: 'a', remoteValue: 'b', createdAt: 1 };
}
function presence(id: string): Presence {
  return { agentId: id, name: id, state: 'working', issueId: 'i', lastMessage: '', updatedAt: 1, stale: false, icon: 'fi-e' };
}
function member(id: string): Member { return { id, displayName: id, email: null, role: 'editor', isLocal: false }; }
function poll(id: string): Poll { return { id, issueId: null, title: id, options: ['a'], createdBy: 'u', createdAt: 1 }; }
function vote(id: string): PollVote { return { pollId: id, optionIndex: 0, actorId: 'u', createdAt: 1 }; }
function review(id: string): Review {
  return { id, issueId: 'i', requestedBy: 'u', reviewerId: 'r', status: 'requested', note: '', createdAt: 1, updatedAt: 1 };
}
function meeting(id: string): Meeting {
  return { id, title: id, startsAt: 1, endsAt: 2, issueId: null, notes: '', createdBy: 'u', createdAt: 1 };
}
function profile(id: string): Profile { return { displayName: id, role: 'lead', timezone: 'UTC', avatarIcon: 'fi-e', providerId: 'p' }; }
function history(id: string): ApprovalHistoryEntry {
  return {
    id, issueId: 'i', actorId: 'a', patchJson: '{}', status: 'approved', createdAt: 1,
    beforeJson: null, approverId: null, decidedAt: null, revertedAt: null,
  };
}
function cycle(id: string): Cycle {
  return {
    id, workspaceId: 'ws', teamId: 'team', number: 1, name: id, startsAt: 1, endsAt: 2,
    status: 'active', createdAt: 1, updatedAt: 1,
  };
}
function digest(id: string): Digest {
  return {
    id, workspaceId: 'ws', kind: 'cycle_digest', scheduleKey: 'k', windowStart: 1, windowEnd: 2,
    bodyMd: '', proposalJson: '{}', status: 'pending', createdAt: 1, resolvedAt: null,
  };
}
function activity(id: string): AgentActivity {
  return {
    id, workspaceId: 'ws', issueId: 'i', agentId: 'a', sessionId: null, kind: 'thought',
    bodyMd: id, status: 'open', createdAt: 1, resolvedAt: null,
  };
}
function memory(id: string): AgentMemory {
  return {
    id, workspaceId: 'ws', issueId: null, key: id, valueMd: id, sourceRef: 's', actorType: 'user',
    actorId: 'u', sessionId: null, status: 'active', createdAt: 1, expiresAt: 99, decidedAt: null,
  };
}
function guidance(id: string): GuidanceDoc {
  return { id, workspaceId: 'ws', bodyMd: id, version: 1, authorId: 'u', createdAt: 1 };
}
function latency(): ApprovalLatency { return { count: 2, p50Ms: 10, p95Ms: 20 }; }

function fakeApi(overrides: Partial<MetaApi> = {}): MetaApi {
  return {
    workspaceInfo: async () => info(7),
    syncStatus: async () => sync(3),
    claims: async () => [claim('claim')],
    approvals: async () => [approval('approval')],
    conflicts: async () => [conflict('conflict')],
    presence: async () => [presence('presence')],
    members: async () => [member('member')],
    polls: async () => [poll('poll')],
    votes: async () => [vote('vote')],
    reviews: async () => [review('review')],
    meetings: async () => [meeting('meeting')],
    profile: async () => profile('profile'),
    approvalHistory: async () => [history('history')],
    cycles: async () => [cycle('c1'), cycle('c2')],
    approvalLatency: async () => latency(),
    digests: async () => [digest('digest')],
    agentActivity: async () => [activity('activity')],
    memories: async () => [memory('memory')],
    guidance: async () => guidance('guidance'),
    cycleProgress: async (id: string) => ({ total: 2, done: id === 'c1' ? 1 : 2, estimate: 3 }),
    ...overrides,
  };
}

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (reason?: unknown) => void };

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('workspaceMeta.loadMeta', () => {
  it('binds every named field correctly when calls settle in a different order', async () => {
    const names = [
      'workspaceInfo', 'syncStatus', 'claims', 'approvals', 'conflicts', 'presence', 'members',
      'polls', 'votes', 'reviews', 'meetings', 'profile', 'approvalHistory', 'cycles',
      'approvalLatency', 'digests', 'agentActivity', 'memories', 'guidance', 'progress1', 'progress2',
    ] as const;
    const d = Object.fromEntries(names.map((key) => [key, deferred<never>()])) as Record<typeof names[number], Deferred<never>>;
    const api = fakeApi({
      workspaceInfo: () => d.workspaceInfo.promise,
      syncStatus: () => d.syncStatus.promise,
      claims: () => d.claims.promise,
      approvals: () => d.approvals.promise,
      conflicts: () => d.conflicts.promise,
      presence: () => d.presence.promise,
      members: () => d.members.promise,
      polls: () => d.polls.promise,
      votes: () => d.votes.promise,
      reviews: () => d.reviews.promise,
      meetings: () => d.meetings.promise,
      profile: () => d.profile.promise,
      approvalHistory: () => d.approvalHistory.promise,
      cycles: () => d.cycles.promise,
      approvalLatency: () => d.approvalLatency.promise,
      digests: () => d.digests.promise,
      agentActivity: () => d.agentActivity.promise,
      memories: () => d.memories.promise,
      guidance: () => d.guidance.promise,
      cycleProgress: (id: string) => (id === 'c1' ? d.progress1.promise : d.progress2.promise),
    });
    const loading = loadMeta(api);
    // Resolve in reverse order of the snapshot's field layout.
    d.progress2.resolve({ total: 2, done: 2, estimate: 3 } as never);
    d.progress1.resolve({ total: 2, done: 1, estimate: 3 } as never);
    d.guidance.resolve(guidance('guidance') as never);
    d.memories.resolve([memory('memory')] as never);
    d.agentActivity.resolve([activity('activity')] as never);
    d.digests.resolve([digest('digest')] as never);
    d.approvalLatency.resolve(latency() as never);
    d.cycles.resolve([cycle('c1'), cycle('c2')] as never);
    d.approvalHistory.resolve([history('history')] as never);
    d.profile.resolve(profile('profile') as never);
    d.meetings.resolve([meeting('meeting')] as never);
    d.reviews.resolve([review('review')] as never);
    d.votes.resolve([vote('vote')] as never);
    d.polls.resolve([poll('poll')] as never);
    d.members.resolve([member('member')] as never);
    d.presence.resolve([presence('presence')] as never);
    d.conflicts.resolve([conflict('conflict')] as never);
    d.approvals.resolve([approval('approval')] as never);
    d.claims.resolve([claim('claim')] as never);
    d.syncStatus.resolve(sync(3) as never);
    d.workspaceInfo.resolve(info(7) as never);

    const snapshot = await loading;
    expect(snapshot.pending).toBe(7);
    expect(snapshot.sync).toEqual(sync(3));
    expect(snapshot.claims).toEqual([claim('claim')]);
    expect(snapshot.approvals).toEqual([approval('approval')]);
    expect(snapshot.conflicts).toEqual([conflict('conflict')]);
    expect(snapshot.presence).toEqual([presence('presence')]);
    expect(snapshot.members).toEqual([member('member')]);
    expect(snapshot.polls).toEqual([poll('poll')]);
    expect(snapshot.votes).toEqual([vote('vote')]);
    expect(snapshot.reviews).toEqual([review('review')]);
    expect(snapshot.meetings).toEqual([meeting('meeting')]);
    expect(snapshot.profile).toEqual(profile('profile'));
    expect(snapshot.approvalHistory).toEqual([history('history')]);
    expect(snapshot.cycles).toEqual([cycle('c1'), cycle('c2')]);
    expect(snapshot.approvalLatency).toEqual(latency());
    expect(snapshot.digests).toEqual([digest('digest')]);
    expect(snapshot.agentActivity).toEqual([activity('activity')]);
    expect(snapshot.memories).toEqual([memory('memory')]);
    expect(snapshot.guidance).toEqual(guidance('guidance'));
    expect(snapshot.cycleProgress).toEqual({ c1: { total: 2, done: 1, estimate: 3 }, c2: { total: 2, done: 2, estimate: 3 } });
    expect(snapshot.rejected).toBe(0);
  });

  it('does not blank other fields when one call rejects', async () => {
    const snapshot = await loadMeta(fakeApi({ polls: async () => { throw new Error('polls down'); } }));
    expect(snapshot.polls).toEqual([]);
    expect(snapshot.rejected).toBe(1);
    expect(snapshot.approvals).toEqual([approval('approval')]);
    expect(snapshot.conflicts).toEqual([conflict('conflict')]);
    expect(snapshot.pending).toBe(7);
    expect(snapshot.cycleProgress).toEqual({ c1: { total: 2, done: 1, estimate: 3 }, c2: { total: 2, done: 2, estimate: 3 } });
  });

  it('omits fields whose calls reject so the caller keeps its previous value', async () => {
    const fail = async (): Promise<never> => { throw new Error('down'); };
    const snapshot = await loadMeta(fakeApi({
      workspaceInfo: fail, syncStatus: fail, claims: fail, profile: fail,
    }));
    expect(snapshot.pending).toBeUndefined();
    expect(snapshot.sync).toBeUndefined();
    expect(snapshot.claims).toBeUndefined();
    expect(snapshot.profile).toBeUndefined();
    expect(snapshot.rejected).toBe(4);
    expect(snapshot.approvals).toEqual([approval('approval')]);
  });

  it('never throws even when every call rejects', async () => {
    const fail = async (): Promise<never> => { throw new Error('down'); };
    const snapshot = await loadMeta(fakeApi({
      workspaceInfo: fail, syncStatus: fail, claims: fail, approvals: fail, conflicts: fail,
      presence: fail, members: fail, polls: fail, votes: fail, reviews: fail, meetings: fail,
      profile: fail, approvalHistory: fail, cycles: fail, approvalLatency: fail, digests: fail,
      agentActivity: fail, memories: fail, guidance: fail,
    }));
    expect(snapshot.rejected).toBe(19);
    expect(snapshot.approvals).toEqual([]);
    expect(snapshot.cycleProgress).toBeUndefined();
  });

  it('keeps successful cycle progress when one cycle rejects', async () => {
    const snapshot = await loadMeta(fakeApi({
      cycleProgress: async (id: string) => {
        if (id === 'c2') throw new Error('cycle down');
        return { total: 2, done: 1, estimate: 3 };
      },
    }));
    expect(snapshot.cycleProgress).toEqual({ c1: { total: 2, done: 1, estimate: 3 } });
    expect(snapshot.rejected).toBe(1);
  });

  it('treats absent optional calls as no-ops instead of failures', async () => {
    const api = fakeApi({ approvals: undefined, votes: undefined, guidance: undefined });
    const snapshot = await loadMeta(api);
    expect(snapshot.approvals).toEqual([]);
    expect(snapshot.votes).toEqual([]);
    expect(snapshot.guidance).toBeNull();
    expect(snapshot.rejected).toBe(0);
    expect(snapshot.polls).toEqual([poll('poll')]);
  });
});

describe('workspaceMeta caller contract', () => {
  const app = fs.readFileSync(path.resolve(import.meta.dirname, 'App.tsx'), 'utf8');

  it('keeps the visibility gate and 8s polling in App.tsx', () => {
    expect(app).toContain("document.visibilityState !== 'visible'");
    expect(app).toContain('setInterval(refreshMeta, 8000)');
    expect(app).toContain('loadMeta(window.purlin)');
  });

  it('binds the deep module result by named fields only', () => {
    for (const field of [
      'approvals', 'conflicts', 'presence', 'members', 'polls', 'votes', 'reviews', 'meetings',
      'approvalHistory', 'cycles', 'approvalLatency', 'digests', 'agentActivity', 'memories',
    ]) {
      expect(app).toContain(`snapshot.${field}`);
    }
    expect(app).toContain('snapshot.rejected');
    expect(app).toContain('Some workspace updates failed');
  });
});
