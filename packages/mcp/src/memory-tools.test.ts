import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { Actor } from '@purlin/core';
import { PurlinDb } from '@purlin/db';
import { createServer } from './server.js';
import { permissionLines } from './tool-catalog.js';

const cleanups: Array<() => void> = [];

async function connected(actor: Actor = { type: 'agent', id: 'test-agent', sessionId: 's1' }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-memory-tools-'));
  const db = PurlinDb.createWorkspace(dir, 'MCP', { type: 'user', id: 'local' });
  cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const server = createServer(db, actor);
  const client = new Client({ name: 'purlin-test', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, db };
}

function text(result: unknown): string {
  return JSON.stringify(result);
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('workspace memory MCP tools', () => {
  it('exposes list_memory, propose_memory and get_guidance', async () => {
    const { client } = await connected();
    const tools = await client.listTools();
    const names = tools.tools.map((tool) => tool.name);
    for (const name of ['list_memory', 'propose_memory', 'get_guidance']) expect(names).toContain(name);
  });

  it('proposes memory without writing an issue or a decision', async () => {
    const { client, db } = await connected();
    await client.callTool({ name: 'create_issue', arguments: { title: 'Retries', confirm: true } });
    const issue = db.listIssues()[0]!;

    const proposed = await client.callTool({
      name: 'propose_memory',
      arguments: { key: 'Retry policy', valueMd: 'Use exponential backoff', sourceRef: 'PUR-1:comment', issueId: issue.id, ttlDays: 30 },
    });
    expect(proposed.isError).not.toBe(true);
    expect(text(proposed)).toContain('proposed');
    expect(db.listMemories().map((row) => row.key)).toEqual(['Retry policy']);
    expect(db.listDecisions()).toHaveLength(0);
    expect(db.getComments(issue.id)).toHaveLength(0);
    expect(db.listIssues()[0]).toMatchObject({ version: issue.version, title: issue.title });

    const listed = await client.callTool({ name: 'list_memory', arguments: {} });
    expect(listed.isError).not.toBe(true);
    expect(text(listed)).toContain('Retry policy');
    expect(text(listed)).toContain('PUR-1:comment');
    expect(db.listActiveMemories()).toHaveLength(0);
  });

  it('reads standing guidance and includes memory context in get_work_context', async () => {
    const { client, db } = await connected();
    db.saveGuidance('Keep diffs small and cite sources');
    const guidance = await client.callTool({ name: 'get_guidance', arguments: {} });
    expect(guidance.isError).not.toBe(true);
    expect(text(guidance)).toContain('Keep diffs small and cite sources');

    const context = await client.callTool({ name: 'get_work_context', arguments: {} });
    expect(context.isError).not.toBe(true);
    const payload = JSON.parse(text(context)) as { structuredContent?: Record<string, unknown> };
    const body = payload.structuredContent ?? {};
    expect(body).toHaveProperty('list_active_memories');
    expect(body).toHaveProperty('get_guidance');
    expect(text(context)).toContain('Keep diffs small and cite sources');
  });
});

describe('memory tool permissions', () => {
  it('declares read and proposal scopes for the new tools', () => {
    const output = permissionLines().join('\n');
    expect(output).toContain('list_memory');
    expect(output).toContain('get_guidance');
    expect(output).toContain('propose_memory');
  });
});
