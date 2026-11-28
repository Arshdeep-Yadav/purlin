import { buildDigest, CLAIM_LIVE_MS, dueSchedules, type ScheduleKind, type ScheduleRule } from '@purlin/core';
import type { Digest, DigestStatus } from '@purlin/core';

/** A claim with no heartbeat for this long is treated as stale by the sweep. */
export const STALE_CLAIM_MS = CLAIM_LIVE_MS;
export const SCHEDULER_INTERVAL_MS = 60_000;

/** The four digest methods plus read-only projections used to render metrics. */
export interface DigestStore {
  listDigests(): Digest[];
  createDigest(input: {
    kind: Digest['kind'];
    scheduleKey: string;
    windowStart: number;
    windowEnd: number;
    bodyMd: string;
    proposalJson?: unknown[];
  }): Digest;
  resolveDigest(id: string, status: DigestStatus): Digest | null;
  lastDigestRun(key: string): number | null;
  cycleProgress(id: string): { total: number; done: number; estimate: number };
  listCycles(): Array<{ id: string }>;
  listClaims(): Array<{ agentId: string; issueId: string; heartbeatAt: number }>;
  listPresence(): Array<{ state: string; stale?: boolean }>;
  listIssues(): Array<{ triage: boolean; snoozedUntil?: number | null }>;
  /** Optional: an activated local recipe replaces the hardcoded digest rules. */
  activeRecipe?(): { rulesJson: string; id?: string; version?: number } | null;
}

export const DIGEST_RULES: readonly ScheduleRule[] = [
  { key: 'cycle-digest', kind: 'cycle_digest', intervalMs: 604_800_000 },
  { key: 'stale-claims', kind: 'stale_claim_sweep', intervalMs: 86_400_000 },
  { key: 'triage-reminder', kind: 'triage_reminder', intervalMs: 86_400_000 },
];

const SCHEDULE_KINDS: ScheduleKind[] = ['cycle_digest', 'stale_claim_sweep', 'triage_reminder'];

/** Same key namespace as versioned recipes, so switching sources cannot duplicate a window. */
const DEFAULT_RULES: readonly ScheduleRule[] = DIGEST_RULES.map((rule) => ({ ...rule, key: `default-${rule.key}` }));

/** Parse the active recipe defensively; corrupt or empty bodies keep the defaults. */
function activeRules(store: DigestStore): readonly ScheduleRule[] {
  const recipe = store.activeRecipe?.();
  if (!recipe) return DEFAULT_RULES;
  try {
    const parsed: unknown = JSON.parse(recipe.rulesJson);
    if (!Array.isArray(parsed)) return DEFAULT_RULES;
    // Scope keys by version so activating a new recipe resets the last-run clock.
    const prefix = recipe.version ? `v${recipe.version}-` : '';
    const rules = parsed.flatMap((entry): ScheduleRule[] => {
      if (!entry || typeof entry !== 'object') return [];
      const value = entry as Record<string, unknown>;
      const key = typeof value.key === 'string' ? value.key.trim() : '';
      const kind = String(value.kind ?? '');
      const intervalMs = Number(value.intervalMs);
      if (!key || !SCHEDULE_KINDS.includes(kind as ScheduleKind) || !Number.isFinite(intervalMs) || intervalMs <= 0) {
        console.warn('purlin scheduler ignored a malformed recipe rule', value);
        return [];
      }
      return [{ key: `${prefix}${key}`, kind: kind as ScheduleKind, intervalMs }];
    });
    return rules.length ? rules : DEFAULT_RULES;
  } catch (error) {
    console.error('purlin scheduler could not parse the active recipe', error);
    return DEFAULT_RULES;
  }
}

function collectMetrics(store: DigestStore, kind: ScheduleKind, now: number): Record<string, number> {
  if (kind === 'cycle_digest') {
    const totals = store.listCycles().reduce((sum, cycle) => {
      const progress = store.cycleProgress(cycle.id);
      return { done: sum.done + progress.done, total: sum.total + progress.total };
    }, { done: 0, total: 0 });
    const blocked = store.listPresence().filter((agent) => agent.state === 'blocked' && !agent.stale).length;
    return { done: totals.done, total: totals.total, blocked };
  }

  if (kind === 'stale_claim_sweep') {
    const claims = store.listClaims();
    const stale = claims.filter((claim) => now - claim.heartbeatAt > STALE_CLAIM_MS).length;
    const agents = store.listPresence().filter((agent) =>
      !agent.stale && (agent.state === 'working' || agent.state === 'blocked')).length;
    return { stale, agents };
  }

  const triaged = store.listIssues().filter((issue) =>
    issue.triage && (issue.snoozedUntil == null || issue.snoozedUntil <= now)).length;
  return { triaged };
}

/**
 * Materialises due proposal digests. This never dispatches commands or writes
 * issues: a digest is only a pending proposal until a human resolves it.
 * `createDigest` dedupes per (scheduleKey, windowStart) with INSERT OR IGNORE.
 */
export function runSchedulerOnce(store: DigestStore, now: number = Date.now()): Digest[] {
  const rules = activeRules(store);
  const lastRuns: Record<string, number> = {};
  for (const rule of rules) lastRuns[rule.key] = store.lastDigestRun(rule.key) ?? 0;

  const created: Digest[] = [];
  for (const window of dueSchedules(rules, lastRuns, now)) {
    const draft = buildDigest(window, collectMetrics(store, window.kind, now));
    const { key, ...rest } = draft;
    created.push(store.createDigest({ ...rest, scheduleKey: key, proposalJson: draft.proposalJson }));
  }
  return created;
}

/** Start the main-process timer. Returns a stop callback for shutdown. */
export function startScheduler(
  store: DigestStore,
  opts: { now?: () => number; intervalMs?: number } = {},
): () => void {
  const clock = opts.now ?? Date.now;
  const tick = () => {
    try {
      runSchedulerOnce(store, clock());
    } catch (error) {
      // Swallow: a transient DB error must never crash the main process.
      // The next tick retries the same window and dedupes any partial writes.
      // Log it so a permanent failure is not invisible forever.
      console.error('purlin scheduler tick failed', error);
    }
  };
  tick();
  const timer = setInterval(tick, opts.intervalMs ?? SCHEDULER_INTERVAL_MS);
  (timer as unknown as { unref?: () => void }).unref?.();
  return () => clearInterval(timer);
}
