import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PurlinDb } from '@purlin/db';
import { authorize, createToken } from './auth.js';

const cleanups: Array<() => void> = [];
function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-token-'));
  const db = PurlinDb.createWorkspace(dir, 'Token', { type: 'user', id: 'local' });
  cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return db;
}
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });

describe('token lifetime', () => {
  it('authorizes a live token', () => {
    const db = workspace();
    const token = createToken(db, 'codex', ['read'], 60_000);
    expect(authorize(db, token, 'read').ok).toBe(true);
  });

  it('rejects an expired token with no actor', () => {
    const db = workspace();
    const token = createToken(db, 'codex', ['read'], -1);
    const result = authorize(db, token, 'read');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('invalid_token');
  });

  it('refuses to mint a token with an unknown scope', () => {
    const db = workspace();
    expect(() => createToken(db, 'codex', ['admin' as never])).toThrow(/scope/i);
  });
});
