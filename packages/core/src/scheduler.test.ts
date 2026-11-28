import { describe, expect, it } from 'vitest';
import { buildDigest, dueSchedules, type ScheduleRule } from './scheduler';

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const rules: ScheduleRule[] = [
  { key: 'cycle-digest', kind: 'cycle_digest', intervalMs: WEEK },
  { key: 'stale-claims', kind: 'stale_claim_sweep', intervalMs: DAY },
  { key: 'triage-reminder', kind: 'triage_reminder', intervalMs: DAY },
];

describe('pure schedule windows', () => {
  it('emits each due window once and never twice for the same window', () => {
    const now = 1_800_000_000_000;
    const first = dueSchedules(rules, {}, now);
    expect(first).toHaveLength(3);
    expect(first.every((entry) => entry.windowStart <= now && entry.windowEnd > now)).toBe(true);

    const lastRunAt = Object.fromEntries(first.map((entry) => [entry.key, entry.windowStart]));
    expect(dueSchedules(rules, lastRunAt, now)).toEqual([]);
    expect(dueSchedules(rules, lastRunAt, now + DAY)).toHaveLength(2);
    expect(dueSchedules(rules, lastRunAt, now + WEEK)).toHaveLength(3);
  });

  it('is deterministic for the same clock value', () => {
    const now = 1_800_000_123_456;
    expect(dueSchedules(rules, {}, now)).toEqual(dueSchedules(rules, {}, now));
  });
});

describe('digest draft', () => {
  it('renders a compact, deterministic digest without writing anything', () => {
    const window = { key: 'stale-claims', kind: 'stale_claim_sweep' as const, windowStart: 1000, windowEnd: 2000 };
    const draft = buildDigest(window, { stale: 3, agents: 2 });
    expect(draft).toMatchObject({ kind: 'stale_claim_sweep', windowStart: 1000, windowEnd: 2000 });
    expect(draft.bodyMd).toContain('3 stale claims');
    expect(draft.proposalJson).toEqual([]);
    expect(buildDigest(window, { stale: 3, agents: 2 })).toEqual(draft);
  });
});
