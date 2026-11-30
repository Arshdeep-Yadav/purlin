import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { onboardingStatus, TRUST_SIGNALS } from './onboarding';

const panel = fs.readFileSync(path.join(import.meta.dirname, 'OnboardingPanel.tsx'), 'utf8');
const definitions = fs.readFileSync(path.join(import.meta.dirname, 'onboarding.ts'), 'utf8');
const app = fs.readFileSync(path.join(import.meta.dirname, 'App.tsx'), 'utf8');

describe('onboarding panel', () => {
  it('renders only the next action and derives completion from records', () => {
    expect(panel).toContain('onboardingStatus(');
    expect(panel).toContain('status.nextStep');
    expect(panel).toContain('onboarding-action-${');
    expect(panel).toContain('Skip setup');
  });

  it('shows all three trust signals with stable hooks', () => {
    for (const signal of TRUST_SIGNALS) {
      expect(definitions).toContain(signal.copy);
      expect(panel).toContain(`data-purlin-id={signal.id}`);
    }
  });

  it('shows the checklist until setup is dismissed', () => {
    expect(app).toContain('useState(() => !onboardingDismissed())');
    expect(app).toContain('setOnboardingVisible(false)');
  });

  it('has no loading chrome and no stored step flags', () => {
    expect(panel).not.toMatch(/(spinner|skeleton|shimmer|loading)/i);
    expect(panel).not.toContain('stepFlags');
  });

  it('handles a completed checklist', () => {
    const status = onboardingStatus({
      issues: [{ id: 'i1', assigneeId: 'local' }], selfId: 'local', decisions: 1, agentConnections: 1,
      members: 0, hubConfigured: false, hubPaired: false, synced: false,
    }, 'solo');
    expect(status.complete).toBe(true);
    expect(status.nextStep).toBeNull();
  });
});
