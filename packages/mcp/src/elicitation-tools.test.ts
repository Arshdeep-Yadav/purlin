import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { Actor } from '@purlin/core';
import { PurlinDb } from '@purlin/db';
import { createServer } from './server.js';
import { seedIssue } from './seed-fixture.js';

const agent: Actor = { type: 'agent', id: 'codex', sessionId: 's1' };
const human: Actor = { type: 'user', id: 'local' };
const cleanups: Array<() => void> = [];

async function connect(db: PurlinDb, actor: Actor) {
  const server = createServer(db, actor);
  const client = new Client({ name: 'purlin-elicitation-test', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

async function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-elicitation-'));
  const db = PurlinDb.createWorkspace(dir, 'Elicitation', human);
  cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return db;
}

async function pendingElicitation(db: PurlinDb): Promise<string> {
  const client = await connect(db, agent);
  seedIssue(db, 'Needs an answer');
  const issue = db.listIssues()[0]!;
  const logged = await client.callTool({
    name: 'log_agent_activity',
    arguments: { id: issue.identifier, kind: 'elicitation', bodyMd: 'Which retry policy?' },
  });
  expect(logged.isError).not.toBe(true);
  return db.listPendingElicitations()[0]!.id;
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('answer_elicitation', () => {
  it('is listed as a tool', async () => {
    const db = await workspace();
    const client = await connect(db, human);
    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toContain('answer_elicitation');
  });

  it('rejects an agent actor with HUMAN_REQUIRED', async () => {
    const db = await workspace();
    const id = await pendingElicitation(db);
    const client = await connect(db, agent);
    const denied = await client.callTool({
      name: 'answer_elicitation', arguments: { id, response: 'Agent self-answer' },
    });
    expect(denied.isError).toBe(true);
    expect(JSON.stringify(denied)).toContain('HUMAN_REQUIRED');
    expect(db.listPendingElicitations()).toHaveLength(1);
  });

  it('lets a human resolve the elicitation and store the response', async () => {
    const db = await workspace();
    const id = await pendingElicitation(db);
    const client = await connect(db, human);
    const answered = await client.callTool({
      name: 'answer_elicitation', arguments: { id, response: 'Use exponential backoff' },
    });
    expect(answered.isError).not.toBe(true);
    expect(db.listPendingElicitations()).toHaveLength(0);
    expect(db.listAgentActivities()[0]).toMatchObject({ id, status: 'resolved', response: 'Use exponential backoff' });
  });

  it('returns a resolved answer to the asking agent', async () => {
    const db = await workspace();
    const id = await pendingElicitation(db);
    const humanClient = await connect(db, human);
    await humanClient.callTool({ name: 'answer_elicitation', arguments: { id, response: 'Use exponential backoff' } });

    const client = await connect(db, agent);
    const answered = await client.callTool({ name: 'get_elicitation', arguments: { id } });
    expect(answered.isError).not.toBe(true);
    expect(JSON.stringify(answered)).toContain('Use exponential backoff');
    const data = (answered as unknown as { structuredContent: { elicitation: { ageMs: number } } }).structuredContent;
    expect(data.elicitation.ageMs).toBeGreaterThanOrEqual(0);

    const context = await client.callTool({ name: 'get_work_context', arguments: {} });
    expect(JSON.stringify(context)).toContain('Use exponential backoff');
  });

  it('returns a structured error for an unknown id', async () => {
    const db = await workspace();
    const client = await connect(db, human);
    const answer = await client.callTool({
      name: 'answer_elicitation', arguments: { id: 'missing', response: 'Answer' },
    });
    expect(answer.isError).toBe(true);
    expect(JSON.stringify(answer)).toContain('NOT_FOUND');
  });
});
