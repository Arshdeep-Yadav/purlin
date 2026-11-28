import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { Actor } from '@purlin/core';
import type { PurlinDb } from '@purlin/db';
import { createServer } from './server.js';

const actor: Actor = { type: 'agent', id: 'test-agent', sessionId: 's1' };

function stubDb(dispatch: () => unknown): PurlinDb {
  return {
    findIssueByRef: () => ({ id: 'i1', identifier: 'PUR-1' }),
    dispatch,
  } as unknown as PurlinDb;
}

async function callRelease(db: PurlinDb) {
  const server = createServer(db, actor);
  const client = new Client({ name: 'purlin-release-test', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return client.callTool({ name: 'release_issue', arguments: { id: 'PUR-1' } });
}

describe('release_issue error propagation', () => {
  it('reports a failed dispatch as an error instead of claiming success', async () => {
    const response = await callRelease(stubDb(() => ({
      ok: false,
      error: { code: 'CLAIM_NOT_HELD', message: 'Claim is held by another session' },
    })));
    expect(response.isError).toBe(true);
    const text = JSON.stringify(response);
    expect(text).toContain('CLAIM_NOT_HELD');
    expect(text).toContain('Claim is held by another session');
    expect(text).not.toContain('"released"');
  });

  it('reports success only when dispatch succeeds', async () => {
    const response = await callRelease(stubDb(() => ({ ok: true, value: null })));
    expect(response.isError).not.toBe(true);
    expect(JSON.stringify(response)).toContain('"released":"PUR-1"');
  });
});
