import type { AiFailure, SyncConfig, SyncReport } from '../shared';

/** Minimal engine seam so `sync:now` can be tested without a real hub or database. */
export type SyncEngineLike = { sync(): Promise<SyncReport> };

export interface SyncDeps {
  makeEngine(config: SyncConfig): SyncEngineLike;
  onFailure(message: string): void;
  onSuccess(): void;
}

const NOT_CONFIGURED: AiFailure = {
  ok: false,
  code: 'NOT_CONFIGURED',
  message: 'Set a hub URL and pairing token in Settings',
};

/** Maps a persisted lastError string to the renderer-facing nullable field. */
export function toLastError(value: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

export async function runSync(config: SyncConfig, deps: SyncDeps): Promise<SyncReport | AiFailure> {
  if (!config.url || !config.token) return NOT_CONFIGURED;
  try {
    const report = await deps.makeEngine(config).sync();
    deps.onSuccess();
    return {
      pushed: report.pushed,
      pulled: report.pulled,
      conflicts: report.conflicts,
      hubSeq: report.hubSeq,
    } satisfies SyncReport;
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : String(caught);
    deps.onFailure(message);
    return { ok: false, code: 'SYNC_FAILED', message } satisfies AiFailure;
  }
}
