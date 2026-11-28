/**
 * Pure schedule-window calculation. No timers, no IO, no wall-clock reads except
 * the injected `now`, so the main-process driver and tests share one contract.
 */

export type ScheduleKind = 'cycle_digest' | 'stale_claim_sweep' | 'triage_reminder';

export interface ScheduleRule {
  key: string;
  kind: ScheduleKind;
  intervalMs: number;
}

interface DueWindow {
  key: string;
  kind: ScheduleKind;
  windowStart: number;
  windowEnd: number;
}

interface DigestDraft extends DueWindow {
  bodyMd: string;
  /** Never writes issues; materialised later as pending approvals by a human. */
  proposalJson: unknown[];
}

const LABELS: Record<ScheduleKind, Record<string, string>> = {
  cycle_digest: { done: 'completed issues', total: 'committed issues', blocked: 'blocked agents' },
  stale_claim_sweep: { stale: 'stale claims', agents: 'active agents' },
  triage_reminder: { triaged: 'untriaged issues' },
};

/** Buckets are aligned to the Unix epoch in UTC, so replicas derive identical windows. */
export function dueSchedules(
  rules: readonly ScheduleRule[],
  lastRunAt: Readonly<Record<string, number>>,
  now: number,
): DueWindow[] {
  return rules
    .filter((rule) => Number.isFinite(rule.intervalMs) && rule.intervalMs > 0 && Number.isFinite(now))
    .map((rule) => {
      const windowStart = Math.floor(now / rule.intervalMs) * rule.intervalMs;
      return { key: rule.key, kind: rule.kind, windowStart, windowEnd: windowStart + rule.intervalMs };
    })
    .filter((window) => (lastRunAt[window.key] ?? 0) < window.windowStart)
    .sort((a, b) => a.key.localeCompare(b.key) || a.windowStart - b.windowStart);
}

export function buildDigest(window: DueWindow, metrics: Readonly<Record<string, number>>): DigestDraft {
  const labels = LABELS[window.kind];
  const lines = Object.keys(metrics).sort().map((key) => {
    const label = labels[key] ?? key.replace(/_/g, ' ');
    return `- ${metrics[key]} ${label}`;
  });
  return {
    ...window,
    bodyMd: [`# ${window.kind}`, '', ...lines].join('\n'),
    proposalJson: [],
  };
}
