import { describe, expect, it } from 'vitest';
import {
  dismissOnboarding,
  onboardingDismissed,
  onboardingStatus,
  TRUST_SIGNALS,
} from './onboarding';

const empty = {
  issues: [] as Array<{ id: string; assigneeId: string | null }>,
  selfId: 'local',
  decisions: 0,
  agentConnections: 0,
  members: 0,
  hubConfigured: false,
  hubPaired: false,
  synced: false,
};

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

describe('onboarding status', () => {
  it('derives steps from real records, not stored flags', () => {
    const status = onboardingStatus(empty, 'solo');
    expect(status.complete).toBe(false);
    expect(status.remaining).toBe(4);
    expect(status.nextStep).toBe('create-issue');
    expect(status.steps.map((step) => step.id)).toEqual(['create-issue', 'assign-issue', 'log-decision', 'register-agent']);
    expect(onboardingStatus(empty, 'team').steps.at(-1)?.id).toBe('join-hub');
  });

  it('advances in order and handles out-of-order records', () => {
    const status = onboardingStatus({
      ...empty,
      issues: [{ id: 'i1', assigneeId: 'local' }],
      decisions: 1,
      agentConnections: 1,
    }, 'solo');
    expect(status.complete).toBe(true);
    expect(status.remaining).toBe(0);
    expect(status.nextStep).toBeNull();
  });

  it('requires an explicit hub pairing and a completed sync for team mode', () => {
    const records = { ...empty, issues: [{ id: 'i1', assigneeId: 'local' }], decisions: 1 };
    expect(onboardingStatus({ ...records, hubPaired: true }, 'team').nextStep).toBe('sync');
    expect(onboardingStatus({ ...records, hubPaired: true, synced: true }, 'team').complete).toBe(true);
  });

  it('does not accept another user as self-assignment or presence as agent connection', () => {
    const records = {
      ...empty,
      issues: [{ id: 'i1', assigneeId: 'teammate' }],
      decisions: 1,
      members: 4,
      agentConnections: 0,
    };
    const status = onboardingStatus(records, 'solo');
    expect(status.steps.find((step) => step.id === 'assign-issue')?.done).toBe(false);
    expect(status.steps.find((step) => step.id === 'register-agent')?.done).toBe(false);
    expect(status.nextStep).toBe('assign-issue');
    const joinedByMembers = onboardingStatus({ ...records, hubPaired: false, members: 3 }, 'team');
    expect(joinedByMembers.steps.find((step) => step.id === 'join-hub')?.done).toBe(false);
  });
});

describe('onboarding copy and dismissal', () => {
  it('states the approval boundary, local folder and scoped tokens', () => {
    expect(TRUST_SIGNALS.map((signal) => signal.id)).toEqual([
      'trust-approval-boundary', 'trust-local-folder', 'trust-agent-access',
    ]);
    expect(TRUST_SIGNALS[0]?.copy).toContain('Nothing is written until you approve it');
    expect(TRUST_SIGNALS[1]?.copy).toContain('one local folder');
    expect(TRUST_SIGNALS[2]?.copy).toContain('scoped MCP tokens');
  });

  it('remembers only dismissal, never auth state', () => {
    const store = storage();
    expect(onboardingDismissed(store)).toBe(false);
    dismissOnboarding(store);
    expect(onboardingDismissed(store)).toBe(true);
    expect(store.getItem('purlin.onboarding.dismissed')).toBe('true');
  });
});
