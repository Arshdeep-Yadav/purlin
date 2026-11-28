import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Activity, Member } from '../shared';
import { ACTIVITY_CAP, actorLabel, filterActivities, groupActivities, verbLabel } from './ChangesPanel';

const root = path.resolve(import.meta.dirname, '../../../../');
const panel = fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/ChangesPanel.tsx'), 'utf8');
const app = fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/App.tsx'), 'utf8');

describe('verb labels', () => {
  it('turns command verbs into readable words', () => {
    expect(verbLabel('issue:update')).toBe('updated');
    expect(verbLabel('meeting:create')).toBe('created');
    expect(verbLabel('meeting.note')).toBe('meeting.noted');
    expect(verbLabel(undefined)).toBe('changed');
  });
});

function row(overrides: Partial<Activity> = {}): Activity {
  return {
    actor_type: 'user', actor_id: 'local', entity_type: 'issue', entity_id: 'i1',
    verb: 'updated', created_at: 100,
    ...overrides,
  };
}

describe('groupActivities', () => {
  it('groups by entityType:entityId and preserves newest-first order', () => {
    const groups = groupActivities([
      row({ entity_id: 'i1', created_at: 300, verb: 'moved' }),
      row({ entity_id: 'i2', created_at: 200 }),
      row({ entity_id: 'i1', created_at: 100, verb: 'created' }),
    ]);

    expect(groups.map((group) => group.key)).toEqual(['issue:i1', 'issue:i2']);
    expect(groups[0]!.rows.map((entry) => entry.verb)).toEqual(['moved', 'created']);
    expect(groups[0]!.entityType).toBe('issue');
    expect(groups[0]!.entityId).toBe('i1');
  });

  it('keeps identical ids with different entity types in separate groups', () => {
    const groups = groupActivities([
      row({ entity_type: 'issue', entity_id: 'x', created_at: 2 }),
      row({ entity_type: 'decision', entity_id: 'x', created_at: 1 }),
    ]);
    expect(groups.map((group) => group.key)).toEqual(['issue:x', 'decision:x']);
  });

  it(`caps the feed at ${ACTIVITY_CAP} rows`, () => {
    const rows = Array.from({ length: ACTIVITY_CAP + 25 }, (_, index) => row({ entity_id: `e${index}` }));
    const groups = groupActivities(rows);
    expect(groups).toHaveLength(ACTIVITY_CAP);
    expect(groups[0]!.entityId).toBe('e0');
    expect(groups.at(-1)!.entityId).toBe(`e${ACTIVITY_CAP - 1}`);
  });

  it('tolerates malformed rows without throwing and skips non-objects', () => {
    const groups = groupActivities([
      null, undefined, 'broken', 42, [],
      row({ entity_type: undefined, entity_id: undefined }),
      row({ entity_type: 7 as unknown as string, entity_id: '' as unknown as string }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.key).toBe('unknown:unknown');
    expect(groups[0]!.rows).toHaveLength(2);
    expect(groupActivities(null as unknown as Activity[])).toEqual([]);
    expect(groupActivities(undefined as unknown as Activity[])).toEqual([]);
  });
});

describe('actorLabel', () => {
  it('labels agents, local humans and other ids distinctly', () => {
    expect(actorLabel(row({ actor_type: 'agent', actor_id: 'codex' }))).toBe('agent codex');
    expect(actorLabel(row({ actor_type: 'user', actor_id: 'local' }))).toBe('you');
    expect(actorLabel(row({ actor_type: 'user', actor_id: 'alice' }))).toBe('alice');
    expect(actorLabel(row({ actor_id: 'service' }))).toBe('service');
  });

  it('is tolerant of malformed rows', () => {
    expect(actorLabel(null)).toBe('unknown');
    expect(actorLabel(undefined)).toBe('unknown');
    expect(actorLabel(row({ actor_id: undefined }))).toBe('unknown');
    expect(actorLabel(row({ actor_type: 'agent', actor_id: undefined }))).toBe('agent unknown');
  });

  it('resolves named humans from a member list, falling back to the id', () => {
    const members: Member[] = [
      { id: 'm1', displayName: 'Ada Lovelace', email: null, role: 'owner', isLocal: false },
      { id: 'local', displayName: 'You (local)', email: null, role: 'editor', isLocal: true },
    ];
    expect(actorLabel(row({ actor_type: 'user', actor_id: 'm1' }), members)).toBe('Ada Lovelace');
    expect(actorLabel(row({ actor_type: 'user', actor_id: 'ghost' }), members)).toBe('ghost');
    expect(actorLabel(row({ actor_type: 'user', actor_id: 'local' }), members)).toBe('you');
    expect(actorLabel(row({ actor_type: 'agent', actor_id: 'codex' }), members)).toBe('agent codex');
    expect(actorLabel(row({ actor_type: 'user', actor_id: '' }), members)).toBe('unknown');
  });

  it('also accepts a member map keyed by member id', () => {
    const members = new Map([['m2', { displayName: 'Grace Hopper' }]]);
    expect(actorLabel(row({ actor_type: 'user', actor_id: 'm2' }), members)).toBe('Grace Hopper');
    expect(actorLabel(row({ actor_type: 'user', actor_id: 'm3' }), members)).toBe('m3');
  });
});

describe('filterActivities', () => {
  it('splits human and agent rows and leaves all intact', () => {
    const rows = [
      row({ actor_type: 'user', actor_id: 'local', entity_id: 'a' }),
      row({ actor_type: 'agent', actor_id: 'codex', entity_id: 'b' }),
      row({ actor_type: 'user', actor_id: 'alice', entity_id: 'c' }),
    ];
    expect(filterActivities(rows, 'all').map((entry) => entry.entity_id)).toEqual(['a', 'b', 'c']);
    expect(filterActivities(rows, 'human').map((entry) => entry.entity_id)).toEqual(['a', 'c']);
    expect(filterActivities(rows, 'agent').map((entry) => entry.entity_id)).toEqual(['b']);
  });

  it(`caps each filter at ${ACTIVITY_CAP} rows and tolerates malformed input`, () => {
    const rows = Array.from({ length: ACTIVITY_CAP + 5 }, (_, index) =>
      row({ actor_type: index % 2 ? 'agent' : 'user', actor_id: `a${index}`, entity_id: `e${index}` }));
    expect(filterActivities(rows, 'all')).toHaveLength(ACTIVITY_CAP);
    expect(filterActivities(rows, 'agent')).toHaveLength(ACTIVITY_CAP / 2);
    expect(filterActivities([null, undefined, 9, row({ actor_id: 'local' })] as unknown as Activity[], 'human')).toHaveLength(1);
    expect(filterActivities(null as unknown as Activity[], 'all')).toEqual([]);
  });
});

describe('Changes panel wiring', () => {
  it('fetches activity once on mount from the existing IPC surface', () => {
    expect(panel).toContain('window.purlin.activity()');
    expect(panel).toContain('useEffect(');
    expect(app.match(/window\.purlin\.activity\(\)/g)?.length).toBe(1);
  });

  it('exposes a labelled filter and stable group hooks', () => {
    expect(panel).toContain('data-purlin-id="changes-filter"');
    expect(panel).toContain('aria-label="Filter changes by actor"');
    expect(panel).toContain('data-purlin-id={`changes-group-${group.entityId}`}');
  });

  it('is read-only, shows entity/verb/actor/time and has no loading chrome', () => {
    expect(panel).toContain('group.entityType');
    expect(panel).toContain('row.verb');
    expect(panel).toContain('actorLabel(row, members)');
    expect(panel).toContain('<time');
    expect(panel).not.toMatch(/window\.purlin\.(dispatch|approval|saveProfile|agentStatus)/);
    expect(panel).not.toMatch(/className=["'][^"']*(spinner|skeleton|loading)[^"']*["']/i);
  });

  it('adds a reducer-driven nav item and a changes view without duplicating the fetch', () => {
    expect(panel).toContain('data-purlin-id="nav-changes"');
    expect(app).toContain('<ChangesNavButton');
    expect(app).toContain('<ChangesPanel members={members} />');
    expect(app).toContain('type: \'navigate\', view: CHANGES_VIEW');
    expect(app).toContain('useReducer(navigationReducer, initialNavigation)');
  });

  it('passes workspace members into the actor labels', () => {
    expect(panel).toContain('window.purlin.members()');
    expect(panel).toContain('members?: Member[]');
    expect(app).toContain('<ChangesPanel members={members} />');
  });
});
