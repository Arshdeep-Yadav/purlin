import { randomUUID } from 'node:crypto';
import type { PurlinDb } from '@purlin/db';

/**
 * Test-only fixture: seed an issue through the human command path.
 *
 * Agents may only propose writes, so tests must not use an MCP tool call with
 * `confirm: true` as setup sugar. This helper keeps fixtures honest without
 * weakening the human gate under test.
 */
export function seedIssue(db: PurlinDb, title: string, extra: Record<string, unknown> = {}) {
  const response = db.dispatch({
    type: 'issue.create', commandId: randomUUID(),
    actor: { type: 'user', id: 'local' },
    input: { title, ...extra },
  });
  if (!response.ok) throw new Error(`seed failed: ${response.error.code}`);
  return response.value;
}
