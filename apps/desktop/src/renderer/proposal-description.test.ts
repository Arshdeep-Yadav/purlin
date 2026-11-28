import { describe, expect, it } from 'vitest';
import type { Command } from '@purlin/core';
import { describeProposal } from './manageTools.js';

const command = (type: string, input: Record<string, unknown>): Command => ({
  type, commandId: 'c1', actor: { type: 'user', id: 'local' }, input,
} as Command);

describe('describeProposal', () => {
  it('shows field-level from/to lines for an issue patch', () => {
    const description = describeProposal(
      command('issue.update', { id: 'i1', title: 'New title', priority: 2 }),
      { id: 'i1', title: 'Old title', description: 'Unchanged', priority: 1 },
    );
    expect(description.diffs).toEqual([
      { field: 'title', from: 'Old title', to: 'New title' },
      { field: 'priority', from: '1', to: '2' },
    ]);
    expect(description.lines).toContain('title: Old title → New title');
    expect(description.lines).toContain('priority: 1 → 2');
    expect(description.risk).toBe('medium');
  });

  it('shows the decision a human is about to approve as high risk', () => {
    const description = describeProposal(command('approval.decide', { id: 'a1', decision: 'approve' }));
    expect(description.diffs).toEqual([{ field: 'decision', from: '(none)', to: 'approve' }]);
    expect(description.lines).toContain('decision: (none) → approve');
    expect(description.risk).toBe('high');
  });

  it('uses explicit after values when provided', () => {
    const description = describeProposal(
      command('issue.update', { id: 'i1' }),
      { title: 'Old title' },
      { title: 'Explicit after' },
    );
    expect(description.diffs).toEqual([{ field: 'title', from: 'Old title', to: 'Explicit after' }]);
  });

  it('labels a navigation-only proposal as read-only', () => {
    expect(describeProposal(null).risk).toBe('read-only');
    expect(describeProposal(null).lines).toEqual([]);
  });
});
