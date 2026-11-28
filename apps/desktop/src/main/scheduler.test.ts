import { describe, expect, it, vi } from 'vitest';
import type { Claim, Digest, DigestStatus, Issue } from '@purlin/core';
import { runSchedulerOnce, startScheduler, type DigestStore } from './scheduler';

const DAY = 86_400_000;
const now = 1_800_000_000_000;

type Presence = { agentId: string; name: string; state: 'idle' | 'working' | 'blocked' | 'done'; issueId: string | null; lastMessage: string; updatedAt: number; stale: boolean; icon: string };

function fakeStore(overrides: Partial<DigestStore> = {}): DigestStore & { created: Digest[] } {
  const created: Digest[] = [];
  const store: DigestStore & { created: Digest[] } = {
    created,
    listDigests: () => [...created],
    createDigest: (input) => {
      const existing = created.find((d) => d.scheduleKey === input.scheduleKey && d.windowStart === input.windowStart);
      if (existing) return existing;
      const digest: Digest = {
        id: `${input.scheduleKey}-${input.windowStart}`,
        workspaceId: 'ws',
        kind: input.kind,
        scheduleKey: input.scheduleKey,
        windowStart: input.windowStart,
        windowEnd: input.windowEnd,
        bodyMd: input.bodyMd,
        proposalJson: JSON.stringify(input.proposalJson ?? []),
        status: 'pending',
        createdAt: now,
        resolvedAt: null,
      };
      created.push(digest);
      return digest;
    },
    resolveDigest: (id: string, status: DigestStatus) => {
      const digest = created.find((d) => d.id === id) ?? null;
      if (!digest) return null;
      digest.status = status;
      digest.resolvedAt = now;
      return digest;
    },
    lastDigestRun: (key: string) => {
      const runs = created.filter((d) => d.scheduleKey === key).map((d) => d.windowStart);
      return runs.length ? Math.max(...runs) : null;
    },
    cycleProgress: (id: string) => id === 'c1' ? { total: 5, done: 2, estimate: 8 } : { total: 3, done: 1, estimate: 4 },
    listCycles: () => [
      { id: 'c1', workspaceId: 'ws', teamId: 't', number: 1, name: 'One', startsAt: 0, endsAt: now, status: 'active' as const, createdAt: 0, updatedAt: 0 },
      { id: 'c2', workspaceId: 'ws', teamId: 't', number: 2, name: 'Two', startsAt: 0, endsAt: now, status: 'active' as const, createdAt: 0, updatedAt: 0 },
    ],
    listClaims: () => [
      { issueId: 'i1', agentId: 'a1', sessionId: 's1', claimedAt: now - 200_000, heartbeatAt: now - 100_001 },
      { issueId: 'i2', agentId: 'a2', sessionId: 's2', claimedAt: now - 200_000, heartbeatAt: now - 100_001 },
      { issueId: 'i3', agentId: 'a3', sessionId: 's3', claimedAt: now - 100, heartbeatAt: now },
    ] as Claim[],
    listPresence: () => [
      { agentId: 'a1', name: 'A1', state: 'blocked', issueId: 'i1', lastMessage: '', updatedAt: now, stale: false, icon: 'fi-e' },
      { agentId: 'a3', name: 'A3', state: 'working', issueId: 'i3', lastMessage: '', updatedAt: now, stale: false, icon: 'fi-e' },
    ] as Presence[],
    listIssues: () => ([
      { triage: true, snoozedUntil: null },
      { triage: true, snoozedUntil: null },
      { triage: true, snoozedUntil: now + 1000 },
      { triage: false, snoozedUntil: null },
    ] as unknown as Issue[]),
    ...overrides,
  };
  return store;
}

describe('main scheduler', () => {
  it('creates one digest per due schedule window with real metrics', () => {
    const store = fakeStore();
    const created = runSchedulerOnce(store, now);
    expect(created.map((d) => d.kind)).toEqual(['cycle_digest', 'stale_claim_sweep', 'triage_reminder']);
    expect(created.every((d) => d.status === 'pending')).toBe(true);
    expect(created.every((d) => d.windowStart <= now && d.windowEnd > now)).toBe(true);

    const cycle = created.find((d) => d.kind === 'cycle_digest')!;
    expect(cycle.bodyMd).toContain('3 completed issues');
    expect(cycle.bodyMd).toContain('8 committed issues');
    expect(cycle.bodyMd).toContain('1 blocked agents');

    const sweep = created.find((d) => d.kind === 'stale_claim_sweep')!;
    expect(sweep.bodyMd).toContain('2 stale claims');
    expect(sweep.bodyMd).toContain('2 active agents');

    const triage = created.find((d) => d.kind === 'triage_reminder')!;
    expect(triage.bodyMd).toContain('2 untriaged issues');
  });

  it('does not duplicate a window on a second run, but emits a new daily window later', () => {
    const store = fakeStore();
    runSchedulerOnce(store, now);
    expect(runSchedulerOnce(store, now)).toEqual([]);
    expect(store.created).toHaveLength(3);

    const later = runSchedulerOnce(store, now + DAY);
    expect(later.map((d) => d.kind)).toEqual(['stale_claim_sweep', 'triage_reminder']);
    expect(store.created).toHaveLength(5);
    expect(runSchedulerOnce(store, now + DAY)).toEqual([]);
  });

  it('uses an active recipe rule set in place of the default windows', () => {
    const store = fakeStore({
      activeRecipe: () => ({ rulesJson: JSON.stringify([{ key: 'custom-triage', kind: 'triage_reminder', intervalMs: DAY }]) }),
    } as unknown as Partial<DigestStore>);
    const created = runSchedulerOnce(store, now);
    expect(created.map((digest) => digest.scheduleKey)).toEqual(['custom-triage']);
    expect(created[0]!.windowStart).toBe(Math.floor(now / DAY) * DAY);
    expect(created[0]!.windowEnd).toBe(Math.floor(now / DAY) * DAY + DAY);
    expect(store.created.some((digest) => digest.scheduleKey === 'triage-reminder')).toBe(false);
    expect(runSchedulerOnce(store, now)).toEqual([]);
  });

  it('falls back to the default rules when a recipe body is unusable', () => {
    const broken = fakeStore({ activeRecipe: () => ({ rulesJson: '{nope' }) } as unknown as Partial<DigestStore>);
    expect(runSchedulerOnce(broken, now).map((digest) => digest.scheduleKey)).toEqual([
      'default-cycle-digest', 'default-stale-claims', 'default-triage-reminder',
    ]);
    const empty = fakeStore({ activeRecipe: () => ({ rulesJson: '[]' }) } as unknown as Partial<DigestStore>);
    expect(runSchedulerOnce(empty, now).map((digest) => digest.scheduleKey)).toEqual([
      'default-cycle-digest', 'default-stale-claims', 'default-triage-reminder',
    ]);
  });

  it('swallows store errors and can be stopped without crashing main', () => {
    vi.useFakeTimers();
    try {
      const store = fakeStore({ lastDigestRun: () => { throw new Error('db busy'); } });
      const stop = startScheduler(store, { now: () => now, intervalMs: 1000 });
      expect(() => vi.advanceTimersByTime(3000)).not.toThrow();
      expect(store.created).toEqual([]);
      stop();
      expect(() => vi.advanceTimersByTime(5000)).not.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });
});
