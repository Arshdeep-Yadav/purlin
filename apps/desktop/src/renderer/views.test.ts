import { describe, expect, it } from 'vitest';
import type { Issue } from '@purlin/core';
import { matchesFilter, MY_WORK } from './views';

function issue(patch: Partial<Issue> = {}): Issue {
  return {
    id: 'i1', workspaceId: 'w', teamId: 't', projectId: null, number: 1, identifier: 'PUR-1',
    title: 'Issue', description: '', stateId: 'todo', priority: 2, assigneeId: 'local',
    creatorId: 'local', cycleId: null, moduleId: null, parentId: null, sortOrder: '00000001',
    version: 1, labels: ['agent'], estimate: null, triage: false, snoozedUntil: null,
    startAt: null, dueAt: null, createdAt: 1, updatedAt: 1, ...patch,
  };
}

const done = new Set(['done']);

describe('saved issue views', () => {
  it('keeps only open work assigned to the current user in My work', () => {
    expect(matchesFilter(issue(), MY_WORK.filter, 'local', done)).toBe(true);
    expect(matchesFilter(issue({ stateId: 'done' }), MY_WORK.filter, 'local', done)).toBe(false);
    expect(matchesFilter(issue({ assigneeId: 'ada' }), MY_WORK.filter, 'local', done)).toBe(false);
  });

  it('applies priority and label filters together', () => {
    const filter = { state: 'all', priority: '1', label: 'agent' };
    expect(matchesFilter(issue({ priority: 1 }), filter, 'local', done)).toBe(true);
    expect(matchesFilter(issue({ priority: 2 }), filter, 'local', done)).toBe(false);
    expect(matchesFilter(issue({ priority: 1, labels: ['other'] }), filter, 'local', done)).toBe(false);
  });

});
