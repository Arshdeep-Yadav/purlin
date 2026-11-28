import { describe, expect, it } from 'vitest';
import { applyCommand } from './reducer.js';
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
      ],
    },
    issues: {}, decisions: {}, whiteboards: {}, docs: {}, comments: {},
    claims: {}, handoffs: {}, approvals: {}, polls: {}, votes: {}, reviews: {}, meetings: {},
  };
}

const actor = { type: 'user' as const, id: 'local' };

describe('recipe commands in the pure reducer', () => {
  it('accepts a save command without mutating optimistic domain state', () => {
    const base = state();
    const saved = applyCommand(base, {
      type: 'recipe.save', commandId: 'r1', actor,
      input: { name: 'Daily', rules: [{ key: 'triage', kind: 'triage_reminder', intervalMs: 3_600_000 }] },
    });
    expect(saved.ok).toBe(true);
    expect(saved.ok ? saved.value : null).toEqual(base);
  });

  it('accepts an activate command without mutating optimistic domain state', () => {
    const base = state();
    const activated = applyCommand(base, {
      type: 'recipe.activate', commandId: 'r2', actor, input: { id: 'recipe-1' },
    });
    expect(activated.ok).toBe(true);
    expect(activated.ok ? activated.value : null).toEqual(base);
  });
});
