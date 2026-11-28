import type { Issue } from '@purlin/core';

export interface IssueFilter {
  state: string;
  priority: string;
  label: string;
  assignee?: string;
}

export interface SavedView {
  id: string;
  name: string;
  filter: IssueFilter;
}

/** One pinned default. Full named-view CRUD is deliberately not needed yet. */
export const MY_WORK: SavedView = {
  id: 'my-work',
  name: 'My work',
  filter: { state: 'open', priority: 'all', label: 'all', assignee: 'me' },
};

export function matchesFilter(
  issue: Issue,
  filter: IssueFilter,
  currentUserId: string,
  doneStateIds: ReadonlySet<string>,
): boolean {
  if (filter.state === 'open' && doneStateIds.has(issue.stateId)) return false;
  if (filter.state !== 'all' && filter.state !== 'open' && issue.stateId !== filter.state) return false;
  if (filter.priority !== 'all' && issue.priority !== Number(filter.priority)) return false;
  if (filter.label !== 'all' && !issue.labels.includes(filter.label)) return false;
  if (filter.assignee === 'me' && issue.assigneeId !== currentUserId) return false;
  return true;
}
