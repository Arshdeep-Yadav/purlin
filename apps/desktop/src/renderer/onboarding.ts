export type OnboardingMode = 'solo' | 'team';

export interface OnboardingRecords {
  issues: ReadonlyArray<{ id: string; assigneeId: string | null }>;
  /** The workspace's local member id; only this counts as "you". */
  selfId: string;
  decisions: number;
  /** Persisted agent connections (claims), not temporary presence rows. */
  agentConnections: number;
  members: number;
  hubConfigured: boolean;
  /** A stored hub token, not merely another member record. */
  hubPaired: boolean;
  /** A successful sync completed at least once. */
  synced: boolean;
}

export interface OnboardingStep {
  id: string;
  label: string;
  copy: string;
  action: string;
  done: boolean;
}

export interface OnboardingStatus {
  steps: OnboardingStep[];
  remaining: number;
  nextStep: string | null;
  complete: boolean;
}

const DISMISS_KEY = 'purlin.onboarding.dismissed';

const BASE_STEPS: ReadonlyArray<Omit<OnboardingStep, 'done'>> = [
  {
    id: 'create-issue',
    label: 'Capture one issue',
    copy: "Press c, type what needs doing, then press Enter. You'll see it here right away.",
    action: 'Create issue',
  },
  {
    id: 'assign-issue',
    label: 'Give it an owner',
    copy: 'Open the issue and set the assignee to you. My work will show it.',
    action: 'Open issue',
  },
  {
    id: 'log-decision',
    label: 'Record a decision',
    copy: 'Log a decision so you can see what changed and why.',
    action: 'Log decision',
  },
];

export const TRUST_SIGNALS = [
  {
    id: 'trust-approval-boundary',
    copy: 'Agents propose changes. Nothing is written until you approve it.',
  },
  {
    id: 'trust-local-folder',
    copy: 'Your workspace is one local folder you can copy and back up.',
  },
  {
    id: 'trust-agent-access',
    copy: 'Agents use scoped MCP tokens, never ambient access.',
  },
] as const;

/** Status is derived from records only — no stored step flags to drift. */
export function onboardingStatus(records: OnboardingRecords, mode: OnboardingMode): OnboardingStatus {
  const steps: OnboardingStep[] = BASE_STEPS.map((step) => ({ ...step, done: false }));
  steps[0]!.done = records.issues.length > 0;
  steps[1]!.done = records.issues.some((issue) => issue.assigneeId != null && issue.assigneeId === records.selfId);
  steps[2]!.done = records.decisions > 0;

  if (mode === 'solo') {
    steps.push({
      id: 'register-agent',
      label: 'Connect an agent',
      copy: 'Have an agent claim an issue. You approve every write it proposes.',
      action: 'Register agent',
      done: records.agentConnections > 0,
    });
  } else {
    steps.push({
      id: 'join-hub',
      label: 'Join your hub',
      copy: 'Join your hub and sync. You’ll see the same issue on your other device.',
      action: 'Join hub',
      done: records.hubPaired,
    });
    if (records.hubPaired) {
      steps.push({
        id: 'sync',
        label: 'Sync once',
        copy: 'Sync now to bring your other device up to date.',
        action: 'Sync now',
        done: records.synced,
      });
    }
  }

  const remaining = steps.filter((step) => !step.done).length;
  return {
    steps,
    remaining,
    nextStep: steps.find((step) => !step.done)?.id ?? null,
    complete: remaining === 0,
  };
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function onboardingDismissed(storage: StorageLike = localStorage): boolean {
  try {
    return storage.getItem(DISMISS_KEY) === 'true';
  } catch {
    return false;
  }
}

export function dismissOnboarding(storage: StorageLike = localStorage): void {
  try {
    storage.setItem(DISMISS_KEY, 'true');
  } catch {
    // Storage may be blocked; the panel is dismissible for this session only.
  }
}
