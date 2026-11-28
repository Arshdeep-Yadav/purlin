import { describe, expect, it } from 'vitest';
import {
  dismissOnboarding,
  onboardingDismissed,
  onboardingStatus,
  TRUST_SIGNALS,
} from './onboarding';

const empty = {
  issues: [] as Array<{ id: string; assigneeId: string | null }>,
  decisions: 0,
  agents: 0,
  members: 0,
  hubConfigured: false,
  hubJoined: false,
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
      agents: 1,
    }, 'solo');
    expect(status.complete).toBe(true);
    expect(status.remaining).toBe(0);
    expect(status.nextStep).toBeNull();
  });

  it('requires hub join and a completed sync for team mode', () => {
    const joined = onboardingStatus({ ...empty, issues: [{ id: 'i1', assigneeId: 'local' }], decisions: 1, hubJoined: true }, 'team');
    expect(joined.nextStep).toBe('sync');
    expect(onboardingStatus({ ...empty, issues: [{ id: 'i1', assigneeId: 'local' }], decisions: 1, hubJoined: true, synced: true }, 'team').complete).toBe(true);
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
