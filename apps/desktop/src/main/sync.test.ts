import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runSync, toLastError, type SyncEngineLike } from './sync.js';

const config = { url: 'http://hub.test', token: 'purlin_hub_token', enabled: true };

function sink() {
  return { onFailure: vi.fn(), onSuccess: vi.fn() };
}

describe('runSync', () => {
  it('clears the stored error and returns the report after a good sync', async () => {
    const events = sink();
    const engine: SyncEngineLike = {
      sync: async () => ({ pushed: 2, pulled: 1, conflicts: 0, hubSeq: 7 }),
    };

    const result = await runSync(config, {
      ...events,
      makeEngine: () => engine,
    });

    expect(result).toEqual({ pushed: 2, pulled: 1, conflicts: 0, hubSeq: 7 });
    expect(events.onSuccess).toHaveBeenCalledOnce();
    expect(events.onFailure).not.toHaveBeenCalled();
  });

  it.each(['hub push failed: 401', 'hub pull failed: 401'])('records %s instead of reporting success', async (message) => {
    const events = sink();
    const engine: SyncEngineLike = { sync: async () => { throw new Error(message); } };

    const result = await runSync(config, { ...events, makeEngine: () => engine });

    expect(result).toEqual({ ok: false, code: 'SYNC_FAILED', message });
    expect(events.onFailure).toHaveBeenCalledWith(message);
    expect(events.onSuccess).not.toHaveBeenCalled();
  });

  it('does not touch the stored error when sync is not configured', async () => {
    const events = sink();

    const result = await runSync({ ...config, token: '' }, { ...events, makeEngine: () => ({ sync: async () => ({ pushed: 0, pulled: 0, conflicts: 0, hubSeq: 0 }) }) });

    expect(result).toEqual({
      ok: false,
      code: 'NOT_CONFIGURED',
      message: 'Set a hub URL and pairing token in Settings',
    });
    expect(events.onFailure).not.toHaveBeenCalled();
    expect(events.onSuccess).not.toHaveBeenCalled();
  });
});

describe('lastError contract', () => {
  it('maps an empty persisted setting to null and keeps real messages', () => {
    expect(toLastError(null)).toBeNull();
    expect(toLastError('')).toBeNull();
    expect(toLastError('   ')).toBeNull();
    expect(toLastError('hub pull failed: 401')).toBe('hub pull failed: 401');
  });

  it('wires sync status to the persisted lastError setting', () => {
    const source = fs.readFileSync(path.resolve(import.meta.dirname, 'index.ts'), 'utf8');
    expect(source).toContain("getSetting('hub.lastError')");
    expect(source).toContain("handle('sync:pair'");
    expect(source).toContain("handle('sync:devices'");
    expect(source).toContain('saveSyncConfig({ ...config, token: result.value.token, enabled: true })');
  });
});
