import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { Actor } from '@purlin/core';
import { PurlinDb } from '@purlin/db';
import { createServer } from './server.js';

const agent: Actor = { type: 'agent', id: 'codex', sessionId: 's1' };
const other: Actor = { type: 'agent', id: 'claude', sessionId: 's2' };
const cleanups: Array<() => void> = [];

function ageClaim(db: PurlinDb, issueId: string, ageMs: number): void {
  const raw = new DatabaseSync(db.file);
  raw.prepare('UPDATE issue_claims SET heartbeat_at = ? WHERE issue_id = ?').run(Date.now() - ageMs, issueId);
  raw.close();
}

async function connect(db: PurlinDb, actor: Actor) {
  const server = createServer(db, actor);
  const client = new Client({ name: 'purlin-liveness-test', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

async function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-liveness-'));
  const db = PurlinDb.createWorkspace(dir, 'Liveness', { type: 'user', id: 'local' });
  cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return db;
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('shared claim liveness in MCP readiness', () => {
  it('does not advertise a claim in the 60–90s window that claim_issue still rejects', async () => {
    const db = await workspace();
    const client = await connect(db, agent);
    const second = await connect(db, other);
    const created = await client.callTool({ name: 'create_issue', arguments: { title: 'Contested', confirm: true } });
    expect(created.isError).not.toBe(true);
    const issue = db.listIssues()[0]!;
    const claimed = await client.callTool({ name: 'claim_issue', arguments: { id: issue.identifier } });
    expect(claimed.isError).not.toBe(true);

    ageClaim(db, issue.id, 70_000);

    const ready = await client.callTool({ name: 'list_ready', arguments: {} });
    expect(ready.isError).not.toBe(true);
    expect(JSON.stringify(ready)).not.toContain(issue.identifier);
    const context = await client.callTool({ name: 'get_work_context', arguments: {} });
    expect(JSON.stringify(context)).not.toContain('"identifier":"' + issue.identifier + '"');

    const contested = await second.callTool({ name: 'claim_issue', arguments: { id: issue.identifier } });
    expect(contested.isError).toBe(true);
    expect(JSON.stringify(contested)).toContain('CLAIM_ACTIVE');
  });

  it('advertises an expired claim (90s or older) as ready', async () => {
    const db = await workspace();
    const client = await connect(db, agent);
    await client.callTool({ name: 'create_issue', arguments: { title: 'Expired', confirm: true } });
    const issue = db.listIssues()[0]!;
    await client.callTool({ name: 'claim_issue', arguments: { id: issue.identifier } });

    ageClaim(db, issue.id, 95_000);

    const ready = await client.callTool({ name: 'list_ready', arguments: {} });
    expect(JSON.stringify(ready)).toContain(issue.identifier);
  });
});
