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

const actor = { type: 'user' as const, id: 'local' };

describe('agent memory reducer', () => {
  it('returns ok(state) without mutating state for proposal, decision and guidance commands', () => {
    const before = state();
    const commands = [
      {
        type: 'memory.propose', commandId: 'm1', actor,
        input: { key: 'Retry policy', valueMd: 'Use exponential backoff', sourceRef: 'PUR-1' },
      },
      { type: 'memory.decide', commandId: 'm2', actor, input: { id: 'mem1', decision: 'accept' } },
      { type: 'guidance.save', commandId: 'm3', actor, input: { bodyMd: 'Keep diffs small' } },
    ];
    for (const command of commands) {
      const result = applyCommand(before, command as never, 1000);
      expect(result.ok).toBe(true);
      expect(result.ok ? result.value : null).toBe(before);
    }
  });
});
