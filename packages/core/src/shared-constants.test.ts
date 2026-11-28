import { describe, expect, it } from 'vitest';
import { CLAIM_LIVE_MS, isClaimLive } from './index.js';

describe('shared claim liveness', () => {
  const heartbeatAt = 1_000_000;

  it('uses one canonical 90s liveness window', () => {
    expect(CLAIM_LIVE_MS).toBe(90_000);
  });

  it('treats a claim as live at 59_999, 60_000 and 89_999ms', () => {
    for (const age of [59_999, 60_000, 89_999]) {
      expect(isClaimLive({ heartbeatAt }, heartbeatAt + age)).toBe(true);
    }
  });

  it('treats a claim at exactly 90_000ms as expired', () => {
    expect(isClaimLive({ heartbeatAt }, heartbeatAt + CLAIM_LIVE_MS)).toBe(false);
  });
});

describe('shared domain constants', () => {
  it('exposes the canonical agent activity kinds from the package barrel', async () => {
    const core = await import('./index.js');
    expect(core.AGENT_ACTIVITY_KINDS).toEqual([
      'thought', 'elicitation', 'action', 'result', 'error', 'response',
    ]);
  });

  it('exposes the canonical schedule kinds from the package barrel', async () => {
    const core = await import('./index.js');
    expect(core.SCHEDULE_KINDS).toEqual([
      'cycle_digest', 'stale_claim_sweep', 'triage_reminder',
    ]);
  });

  it('exposes the canonical digest statuses from the package barrel', async () => {
    const core = await import('./index.js');
    expect(core.DIGEST_STATUSES).toEqual([
      'pending', 'accepted', 'dismissed', 'expired',
    ]);
  });
});

describe('core public barrel surface', () => {
  it('does not expose the internal reducer normalizers', async () => {
    const core = await import('./index.js');
    expect('normalizeLabels' in core).toBe(false);
    expect('normalizeEstimate' in core).toBe(false);
    expect('normalizeDate' in core).toBe(false);
  });

  it('keeps the scheduler contract exported', async () => {
    const core = await import('./index.js');
    expect(typeof core.dueSchedules).toBe('function');
    expect(typeof core.buildDigest).toBe('function');
  });
});
