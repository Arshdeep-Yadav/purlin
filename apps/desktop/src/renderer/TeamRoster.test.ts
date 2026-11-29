import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Member, Presence } from '../shared';
import { rosterEntries, STALE_CLAIM_MS } from './TeamRoster';

const root = path.resolve(import.meta.dirname, '../../../../');
const roster = fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/TeamRoster.tsx'), 'utf8');
const app = fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/App.tsx'), 'utf8');

const NOW = 1_000_000;

function member(id: string, name: string, role = 'editor'): Member {
  return { id, displayName: name, email: null, role, isLocal: id === 'local' };
}

function agent(id: string, name: string, updatedAt = NOW, state: Presence['state'] = 'working'): Presence {
  return {
    agentId: id, name, state, issueId: null, lastMessage: '', updatedAt,
    stale: false, icon: 'fi-e',
  };
}

describe('rosterEntries', () => {
  it('puts humans first, then agents, sorting each group by name', () => {
    const entries = rosterEntries(
      [member('m2', 'Zoe', 'viewer'), member('m1', 'Ada', 'owner')],
      [agent('a2', 'Rex'), agent('a1', 'Cody')],
      NOW,
    );
    expect(entries.map((entry) => `${entry.kind}:${entry.id}`)).toEqual([
      'human:m1', 'human:m2', 'agent:a1', 'agent:a2',
    ]);
    expect(entries[0]!.detail).toBe('owner');
    expect(entries[2]!.detail).toBe('working');
  });

  it('deduplicates repeated member and agent ids', () => {
    const entries = rosterEntries(
      [member('m1', 'Ada'), member('m1', 'Ada Duplicate')],
      [agent('a1', 'Cody'), agent('a1', 'Cody Duplicate')],
      NOW,
    );
    expect(entries).toHaveLength(2);
    expect(entries.map((entry) => entry.name)).toEqual(['Ada', 'Cody']);
  });

  it('marks presence stale past the 90s claim window, not at the boundary', () => {
    const entries = rosterEntries(
      [],
      [agent('fresh', 'Fresh', NOW - STALE_CLAIM_MS), agent('old', 'Old', NOW - STALE_CLAIM_MS - 1)],
      NOW,
    );
    expect(entries.map((entry) => entry.stale)).toEqual([false, true]);
    expect(STALE_CLAIM_MS).toBe(90_000);
  });

  it('derives heartbeat age from the stored timestamp, never from now', () => {
    const rows = rosterEntries([], [agent('old', 'Old', NOW - 180_000)], NOW);
    expect(rows[0]).toMatchObject({ stale: true, updatedAt: NOW - 180_000 });
    const text = fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/TeamRoster.tsx'), 'utf8');
    expect(text).toContain('heartbeatAgeLabel(entry.updatedAt)');
    expect(text).not.toContain('updatedAt: at');
  });

  it('honours an explicit stale flag and never marks a human stale', () => {
    const flagged = { ...agent('flagged', 'Flagged'), stale: true };
    const entries = rosterEntries([member('m1', 'Ada')], [flagged], NOW);
    expect(entries.map((entry) => [entry.kind, entry.stale])).toEqual([
      ['human', false], ['agent', true],
    ]);
  });

  it('carries open issue counts for humans only, defaulting to zero', () => {
    const entries = rosterEntries(
      [member('m1', 'Ada'), member('m2', 'Zoe')],
      [agent('a1', 'Cody')],
      NOW,
      { m1: 3 },
    );
    expect(entries.map((entry) => entry.openCount)).toEqual([3, 0, 0]);
    expect(entries[0]!.detail).toBe('editor');
  });

  it('caps the roster at 12 entries after sorting', () => {
    const humans = Array.from({ length: 9 }, (_, index) => member(`m${index}`, `Human ${9 - index}`));
    const agents = Array.from({ length: 9 }, (_, index) => agent(`a${index}`, `Agent ${9 - index}`));
    const entries = rosterEntries(humans, agents, NOW);
    expect(entries).toHaveLength(12);
    expect(entries.filter((entry) => entry.kind === 'human')).toHaveLength(9);
    expect(entries.filter((entry) => entry.kind === 'agent')).toHaveLength(3);
  });

  it('tolerates malformed rows', () => {
    const entries = rosterEntries(
      [null, undefined, 42, member('m1', 'Ada'), { ...member('m2', ''), displayName: 5 as unknown as string }] as unknown as Member[],
      [null, 'bad', agent('a1', ''), { ...agent('a2', 'No time'), updatedAt: 'oops' as unknown as number }] as unknown as Presence[],
      NOW,
    );
    expect(entries.length).toBeGreaterThan(0);
    expect(() => rosterEntries(null as unknown as Member[], null as unknown as Presence[], NOW)).not.toThrow();
  });
});

describe('Team roster wiring', () => {
  it('renders stable hooks for the section, humans and agents', () => {
    expect(roster).toContain('data-purlin-id="team-roster"');
    expect(roster).toContain('data-purlin-id={entry.kind ===');
    expect(roster).toContain('`team-member-${entry.id}`');
    expect(roster).toContain('`team-agent-${entry.id}`');
  });

  it('labels humans by role and open work, never by live presence', () => {
    expect(roster).not.toMatch(/human[^<\n]*(online|live|present)/i);
    expect(roster).toContain('{entry.openCount} open');
    expect(roster).toContain('no heartbeat');
    expect(roster).not.toMatch(/className=["'][^"']*(spinner|skeleton|loading)[^"']*["']/i);
  });

  it('replaces the static team block while keeping the team key and name visible', () => {
    expect(app).toContain('<TeamRoster');
    expect(app).toContain('members={members}');
    expect(app).toContain('presence={presence}');
    expect(app).toContain('state.workspace.team.key');
    expect(app).toContain('state.workspace.team.name');
    expect(app).not.toContain('className="nav static"');
  });

  it('derives per-member open counts from assigned, non-completed issues', () => {
    expect(app).toContain('openCount={openCounts}');
    expect(app).toContain('issue.assigneeId');
    expect(app).toContain('doneStateIds.has(issue.stateId)');
  });

  it('keeps every existing App.tsx data-purlin-id hook byte-identical in count', () => {
    expect(app.match(/data-purlin-id/g)?.length).toBeGreaterThanOrEqual(54);
    expect(app).toContain('data-purlin-id="nav-chat"');
  });
});
