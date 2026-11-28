import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { Actor } from '@purlin/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { PurlinDb } from '@purlin/db';
import { authorize, createToken, sessionFromTokenId } from './auth.js';
import { createServer } from './server.js';
import { registerTools } from './tools.js';

const cleanups: Array<() => void> = [];

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-auth-actor-'));
  const db = PurlinDb.createWorkspace(dir, 'AuthActor', { type: 'user', id: 'local' });
  cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return db;
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function connect(db: PurlinDb, actor: Actor) {
  const server = createServer(db, actor);
  const client = new Client({ name: 'purlin-auth-actor-test', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

describe('MCP token actor binding', () => {
  it('binds actor id to the immutable token id, not the chosen token name', () => {
    const db = workspace();
    const token = createToken(db, 'shared-name', ['write:issues']);
    const hash = createHash('sha256').update(token).digest('hex');
    const meta = JSON.parse(db.getSetting(`mcp.token.${hash}`)!) as { id: string; name: string };
    const auth = authorize(db, token, 'write:issues');
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;
    expect(auth.actor.id).toBe(meta.id);
    expect(auth.actor.id).not.toBe(meta.name);
    expect(auth.actor.sessionId).toBe(sessionFromTokenId(meta.id));
  });

  it('prevents two identically named tokens from impersonating each other', async () => {
    const db = workspace();
    const tokenA = createToken(db, 'twin', ['write:issues']);
    const tokenB = createToken(db, 'twin', ['write:issues']);
    const authA = authorize(db, tokenA, 'write:issues');
    const authB = authorize(db, tokenB, 'write:issues');
    expect(authA.ok && authB.ok).toBe(true);
    if (!authA.ok || !authB.ok) return;
    expect(authA.actor.id).not.toBe(authB.actor.id);
    expect(authA.actor.sessionId).not.toBe(authB.actor.sessionId);

    const first = await connect(db, authA.actor);
    await first.callTool({ name: 'create_issue', arguments: { title: 'Bound claim', confirm: true } });
    const issue = db.listIssues()[0]!;
    const claimed = await first.callTool({ name: 'claim_issue', arguments: { id: issue.identifier } });
    expect(claimed.isError).not.toBe(true);
    expect(db.listClaims()[0]).toMatchObject({ agentId: authA.actor.id, sessionId: authA.actor.sessionId });

    const second = await connect(db, authB.actor);
    const spoofedHeartbeat = await second.callTool({
      name: 'heartbeat',
      arguments: { id: issue.identifier, agentId: authA.actor.id, sessionId: authA.actor.sessionId },
    });
    expect(spoofedHeartbeat.isError).toBe(true);
    const spoofedRelease = await second.callTool({
      name: 'release_issue',
      arguments: { id: issue.identifier, agentId: authA.actor.id, sessionId: authA.actor.sessionId },
    });
    expect(spoofedRelease.isError).toBe(true);
    expect(db.listClaims()[0]).toMatchObject({ agentId: authA.actor.id, sessionId: authA.actor.sessionId });
  });

  it('rejects agentId/sessionId overrides in claim, heartbeat and presence handlers', () => {
    const db = workspace();
    db.dispatch({
      type: 'issue.create', commandId: 'seed', actor: { type: 'user', id: 'local' },
      input: { title: 'Override target' },
    });
    const issue = db.listIssues()[0]!;
    const handlers = new Map<string, (args: unknown) => { isError?: boolean }>();
    const server = {
      registerTool(name: string, _config: unknown, handler: (args: unknown) => { isError?: boolean }) {
        handlers.set(name, handler);
      },
    } as unknown as McpServer;
    registerTools(server, db, { type: 'agent', id: 'codex', sessionId: 's1' });
    const cases = [
      ['claim_issue', { id: issue.identifier, agentId: 'victim' }],
      ['heartbeat', { id: issue.identifier, sessionId: 'victim-session' }],
      ['agent_status', { state: 'working', agentId: 'victim', sessionId: 'victim-session' }],
    ] as const;
    for (const [name, args] of cases) {
      const response = handlers.get(name)!(args);
      expect(response.isError, name).toBe(true);
      expect(JSON.stringify(response)).toContain('ACTOR_OVERRIDE_FORBIDDEN');
    }
    expect(db.listClaims()).toHaveLength(0);
    expect(db.listPresence()).toHaveLength(0);
  });
});
