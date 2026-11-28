import { describe, expect, it } from 'vitest';
import { applyCommand } from './reducer.js';
import type { AgentActivity, DomainState } from './types.js';

function state(): DomainState {
  return {
    workspace: {
      id: 'ws1', name: 'Test', slug: 'test',
      team: { id: 'team1', key: 'PUR', name: 'Purlin', nextNumber: 1 },
      states: [{ id: 's1', teamId: 'team1', name: 'Backlog', category: 'backlog', color: '#777', position: 0 }],
    },
    issues: {}, decisions: {}, whiteboards: {}, docs: {}, comments: {}, claims: {},
    handoffs: {}, approvals: {}, polls: {}, votes: {}, reviews: {}, meetings: {},
  };
}

const agent = { type: 'agent' as const, id: 'codex', sessionId: 'ses_1' };

describe('agent activity commands in the pure reducer', () => {
  it('leaves domain state untouched for an activity record', () => {
    const base = state();
    const result = applyCommand(base, {
      type: 'agent.activity', commandId: 'a1', actor: agent,
      input: { issueId: 'i1', kind: 'thought', bodyMd: 'Checking retries' },
    }, 1000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toBe(base);
    expect(Object.keys(result.value)).toEqual(Object.keys(state()));
  });

  it('leaves domain state untouched for a plan record', () => {
    const base = state();
    const result = applyCommand(base, {
      type: 'agent.plan', commandId: 'p1', actor: agent,
      input: { issueId: 'i1', steps: ['Inspect', 'Patch'], replace: true },
    }, 1000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toBe(base);
  });
});

function openActivity(): AgentActivity {
  return {
    id: 'el-1', workspaceId: 'ws1', issueId: 'i1', agentId: 'codex', sessionId: 'ses_1',
    kind: 'elicitation', bodyMd: 'Which retry policy?', status: 'open',
    createdAt: 1000, resolvedAt: null,
  };
}

function withActivity(): DomainState {
  return { ...state(), agentActivities: { 'el-1': openActivity() } };
}

describe('agent.activity.resolve in the pure reducer', () => {
  const human = { type: 'user' as const, id: 'local' };
  const resolve = (input: { id: string; response: string }, actor = human) =>
    applyCommand(withActivity(), {
      type: 'agent.activity.resolve', commandId: 'r1', actor, input,
    }, 5000);

  it('marks the matching activity resolved and stores the human response', () => {
    const result = resolve({ id: 'el-1', response: 'Use exponential backoff' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.agentActivities?.['el-1']).toMatchObject({
      status: 'resolved', resolvedAt: 5000, response: 'Use exponential backoff',
    });
  });

  it('rejects an unknown id with a typed error', () => {
    const result = resolve({ id: 'missing', response: 'Yes' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('NOT_FOUND');
    expect(result.error.field).toBe('id');
  });

  it('rejects a missing id with a typed error', () => {
    const result = resolve({ id: '', response: 'Yes' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('INVALID_ID');
  });
});
