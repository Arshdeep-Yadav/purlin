import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { Actor } from '@purlin/core';
import { PurlinDb } from '@purlin/db';
import { createServer } from './server.js';

const agent: Actor = { type: 'agent', id: 'codex', sessionId: 's1' };
const cleanups: Array<() => void> = [];

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-context-'));
  const db = PurlinDb.createWorkspace(dir, 'Context', { type: 'user', id: 'local' });
  cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return db;
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function connect(db: PurlinDb, actor: Actor) {
  const server = createServer(db, actor);
  const client = new Client({ name: 'purlin-context-test', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

type Context = {
  workspace: unknown;
  handoffs: unknown;
  ready: unknown;
  decisions: unknown;
  pendingApprovals: unknown;
  conflicts: unknown;
  list_active_memories: unknown;
  get_guidance: unknown;
  elicitations: Array<{ bodyMd: string }>;
  claims: Array<{ issueId: string; agentId: string }>;
  presence: Array<{ agentId: string; stale: boolean }>;
  plan: Array<{ issueId: string; steps: Array<{ text: string }> }>;
  activeCycle: { name: string; status: string } | null;
};

function structured(response: unknown): Record<string, unknown> {
  return (response as unknown as { structuredContent: Record<string, unknown> }).structuredContent;
}

describe('MCP session context', () => {
  it('surfaces agent state and the active cycle without instructions', async () => {
    const db = workspace();
    const created = db.dispatch({
      type: 'cycle.create', commandId: 'cycle-1', actor: { type: 'user', id: 'local' },
      input: { name: 'Sprint 1', startsAt: 1000, endsAt: 2000 },
    });
    if (!created.ok) throw new Error('cycle.create failed');
    const cycleId = (created.value as { id: string }).id;
    db.dispatch({
      type: 'cycle.update', commandId: 'cycle-2', actor: { type: 'user', id: 'local' },
      input: { id: cycleId, status: 'active' },
    });

    const client = await connect(db, agent);
    await client.callTool({ name: 'create_issue', arguments: { title: 'Context issue', confirm: true } });
    const issue = db.listIssues()[0]!;
    await client.callTool({ name: 'claim_issue', arguments: { id: issue.identifier } });
    await client.callTool({ name: 'set_agent_plan', arguments: { id: issue.identifier, steps: ['Step one'] } });
    await client.callTool({
      name: 'log_agent_activity',
      arguments: { id: issue.identifier, kind: 'elicitation', bodyMd: 'Which approach?' },
    });
    await client.callTool({ name: 'agent_status', arguments: { state: 'working', message: 'On it' } });

    const response = await client.callTool({ name: 'get_work_context', arguments: {} });
    expect(response.isError).not.toBe(true);
    const body = structured(response) as unknown as Context;
    for (const key of [
      'workspace', 'handoffs', 'ready', 'decisions', 'pendingApprovals',
      'conflicts', 'list_active_memories', 'get_guidance',
    ] as const) {
      expect(body, key).toHaveProperty(key);
    }
    expect(body.elicitations).toEqual(expect.arrayContaining([expect.objectContaining({ bodyMd: 'Which approach?' })]));
    expect(body.claims).toEqual(expect.arrayContaining([expect.objectContaining({ issueId: issue.id, agentId: agent.id })]));
    expect(body.presence).toEqual(expect.arrayContaining([expect.objectContaining({ agentId: agent.id, stale: false })]));
    expect(JSON.stringify(body.plan)).toContain('Step one');
    expect(body.activeCycle).toMatchObject({ name: 'Sprint 1', status: 'active' });
    expect(JSON.stringify(body)).not.toMatch(/autonomous|you should|system prompt/i);

    const brief = await client.callTool({ name: 'workspace_brief', arguments: {} });
    expect(brief.isError).not.toBe(true);
    expect((structured(brief) as unknown as { activeCycle: Context['activeCycle'] }).activeCycle).toMatchObject({ name: 'Sprint 1' });
  });

  it('reports no active cycle when the workspace has none', async () => {
    const db = workspace();
    const client = await connect(db, agent);
    const response = await client.callTool({ name: 'get_work_context', arguments: {} });
    expect((structured(response) as unknown as Context).activeCycle).toBeNull();
  });
});
