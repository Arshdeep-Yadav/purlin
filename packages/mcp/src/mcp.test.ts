import { afterEach, describe, expect, it } from 'vitest';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { PurlinDb } from '@purlin/db';
import { createServer } from './server.js';
import { createToken } from './auth.js';
import { createHttpServer } from './http.js';
import { seedIssue } from './seed-fixture.js';

const cleanups: Array<() => void> = [];

async function connected() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-mcp-'));
  const db = PurlinDb.createWorkspace(dir, 'MCP', { type: 'user', id: 'local' });
  cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const server = createServer(db, { type: 'agent', id: 'test-agent', sessionId: 's1' });
  const client = new Client({ name: 'purlin-test', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, db };
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('MCP 2026-07-28 server', () => {
  it('lists the agent tool surface', async () => {
    const { client } = await connected();
    const tools = await client.listTools();
    expect(tools.tools.length).toBeGreaterThanOrEqual(15);
    for (const name of ['workspace_brief', 'claim_issue', 'get_work_context', 'list_decisions_pending', 'list_agents']) {
      expect(tools.tools.map((tool) => tool.name)).toContain(name);
    }
  });

  it('proposes but never lets an agent confirm its own write', async () => {
    const { client, db } = await connected();
    const brief = await client.callTool({ name: 'workspace_brief', arguments: {} });
    expect(brief.isError).not.toBe(true);

    const proposal = await client.callTool({ name: 'create_issue', arguments: { title: 'From agent' } });
    expect(proposal.isError).not.toBe(true);
    expect(db.listIssues()).toHaveLength(0);

    const confirmed = await client.callTool({ name: 'create_issue', arguments: { title: 'From agent', confirm: true } });
    expect(confirmed.isError).toBe(true);
    expect((confirmed as unknown as { structuredContent: Record<string, unknown> }).structuredContent)
      .toMatchObject({ code: 'HUMAN_REQUIRED' });
    expect(db.listIssues()).toHaveLength(0);
  });

  it('lists projects without a placeholder projects field', async () => {
    const { client } = await connected();
    const response = await client.callTool({ name: 'list_projects', arguments: {} });
    expect(response.isError).not.toBe(true);
    const data = (response as unknown as { structuredContent: Record<string, unknown> }).structuredContent;
    expect(data).not.toHaveProperty('projects');
    expect(data).toHaveProperty('team');
    expect(data).toHaveProperty('states');
  });

  it('logs decisions and appends attributed comments', async () => {
    const { client, db } = await connected();
    seedIssue(db, 'Evidence');
    const issue = db.listIssues()[0]!;
    const comment = await client.callTool({ name: 'add_comment', arguments: { id: issue.identifier, body: 'Tests: 12 pass' } });
    expect(comment.isError).not.toBe(true);
    expect(db.getComments(issue.id)[0]?.authorId).toBe('test-agent');

    const decision = await client.callTool({ name: 'log_decision', arguments: { title: 'Use jitter', context: 'Herd', decision: '±20%', alternatives: ['fixed'] } });
    expect(decision.isError).not.toBe(true);
    expect(db.listDecisions()).toHaveLength(1);
  });

  it('serves stateless HTTP with scoped bearer tokens', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-http-'));
    const db = PurlinDb.createWorkspace(dir, 'HTTP', { type: 'user', id: 'local' });
    const token = createToken(db, 'http-agent', ['read']);
    const server = createHttpServer(db, 0);
    await once(server, 'listening');
    const port = (server.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': 'tools/call',
        'mcp-name': 'workspace_brief',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'workspace_brief', arguments: {}, _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': {},
          'io.modelcontextprotocol/clientInfo': { name: 'purlin-test', version: '0.1.0' },
        } } }),
    });
    expect(response.status).toBe(200);
    const payload = await response.json() as { result?: { content?: unknown[] }; error?: unknown };
    expect(payload.result?.content).toBeDefined();

    const denied = await fetch(`http://127.0.0.1:${port}/mcp/readonly`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'create_issue', arguments: { title: 'x', confirm: true } } }),
    });
    expect(denied.status).toBe(403);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('claims atomically and produces a resumable handoff', async () => {
    const { client, db } = await connected();
    seedIssue(db, 'Handoff target');
    const issue = db.listIssues()[0]!;
    const first = await client.callTool({ name: 'claim_issue', arguments: { id: issue.identifier } });
    expect(first.isError).not.toBe(true);
    const released = await client.callTool({ name: 'release_issue', arguments: { id: issue.identifier } });
    expect(released.isError).not.toBe(true);
    const handoff = await client.callTool({ name: 'write_handoff', arguments: { id: issue.identifier, tried: 'A', failed: 'B', next: 'C', openQuestions: 'D' } });
    expect(handoff.isError).not.toBe(true);
    const context = await client.callTool({ name: 'get_work_context', arguments: {} });
    expect(JSON.stringify(context)).toContain('Handoff target');
  });

  it('publishes agent status and surfaces blocked agents in the decision queue', async () => {
    const { client, db } = await connected();
    const status = await client.callTool({
      name: 'agent_status',
      arguments: { state: 'blocked', message: 'Need a decision on scope', name: 'Codex', icon: 'fi-10' },
    });
    expect(status.isError).not.toBe(true);
    expect(db.listPresence()[0]).toMatchObject({ name: 'Codex', state: 'blocked', stale: false, icon: 'fi-10' });
    const pending = await client.callTool({ name: 'list_decisions_pending', arguments: {} });
    expect(JSON.stringify(pending)).toContain('Need a decision on scope');
  });

  it('keeps a stale blocked agent visible in the decision queue', async () => {
    const { client, db } = await connected();
    const status = await client.callTool({
      name: 'agent_status',
      arguments: { state: 'blocked', message: 'Stuck on scope', name: 'Stuck', icon: 'fi-10' },
    });
    expect(status.isError).not.toBe(true);
    const stuck = db.listPresence()[0]!;
    expect(stuck.stale).toBe(false);
    db.upsertPresence(stuck.agentId, stuck.name, 'blocked', stuck.issueId, stuck.lastMessage, Date.now() - 120_000);
    expect(db.listPresence()[0]!.stale).toBe(true);

    const pending = await client.callTool({ name: 'list_decisions_pending', arguments: {} });
    const data = (pending as unknown as { structuredContent: { blockedAgents: Array<Record<string, unknown>> } }).structuredContent;
    expect(data.blockedAgents).toHaveLength(1);
    expect(data.blockedAgents[0]).toMatchObject({ name: 'Stuck', stale: true });
    expect(Number(data.blockedAgents[0]!.staleForMs)).toBeGreaterThan(90_000);
  });

  it('propagates a human-approved agent proposal to a replica', async () => {
    const { client, db } = await connected();
    seedIssue(db, 'Approval propagation');
    const issue = db.listIssues()[0]!;
    const target = db.getMeta()!.states.find((state) => state.id !== issue.stateId)!;

    const proposal = await client.callTool({
      name: 'update_issue', arguments: { id: issue.identifier, stateId: target.id, confirm: true },
    });
    expect(JSON.stringify(proposal)).toContain('approval');
    expect(db.listIssues()[0]!.stateId).toBe(issue.stateId);
    const approval = db.pendingApprovals()[0]!;

    const selfApprove = await client.callTool({ name: 'approve_change', arguments: { id: approval.id, decision: 'approve' } });
    expect(selfApprove.isError).toBe(true);
    expect(JSON.stringify(selfApprove)).toContain('HUMAN_REQUIRED');

    const decided = db.dispatch({
      type: 'approval.decide', commandId: 'human-e2e', actor: { type: 'user', id: 'local' },
      input: { id: approval.id, decision: 'approve' },
    });
    expect(decided.ok).toBe(true);
    expect(db.listIssues()[0]!.stateId).toBe(target.id);
    const approvalOp = db.pendingOps().find((op) => op.kind === 'approval.decide');
    expect(approvalOp).toBeDefined();

    const replicaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-replica-'));
    const replica = PurlinDb.createWorkspace(replicaDir, 'Replica', { type: 'user', id: 'local' });
    cleanups.push(() => { replica.close(); fs.rmSync(replicaDir, { recursive: true, force: true }); });
    for (const op of db.pendingOps()) replica.applyRemoteOp({ ...op, hub_seq: 0 });
    // State ids are workspace-local: convergence means the same named state.
    const targetName = db.getMeta()!.states.find((state) => state.id === target.id)!.name;
    const replicaStateId = replica.listIssues()[0]!.stateId;
    const replicaName = replica.getMeta()!.states.find((state) => state.id === replicaStateId)?.name;
    expect(replicaName).toBe(targetName);
  });

  it('queues agent status changes for human approval and applies them on approval', async () => {
    const { client, db } = await connected();
    seedIssue(db, 'Needs a state change');
    const issue = db.listIssues()[0]!;
    const target = db.getMeta()!.states.find((state) => state.id !== issue.stateId)!;
    const proposal = await client.callTool({
      name: 'update_issue',
      arguments: { id: issue.identifier, stateId: target.id, confirm: true },
    });
    expect(JSON.stringify(proposal)).toContain('approval');
    expect(db.listIssues()[0]!.stateId).toBe(issue.stateId);
    const approval = db.pendingApprovals()[0]!;
    const selfApprove = await client.callTool({ name: 'approve_change', arguments: { id: approval.id, decision: 'approve' } });
    expect(selfApprove.isError).toBe(true);
    expect(JSON.stringify(selfApprove)).toContain('HUMAN_REQUIRED');
    const decided = db.dispatch({
      type: 'approval.decide', commandId: 'human-1', actor: { type: 'user', id: 'local' },
      input: { id: approval.id, decision: 'approve' },
    });
    expect(decided.ok).toBe(true);
    expect(db.listIssues()[0]!.stateId).toBe(target.id);
    expect(db.pendingApprovals()).toHaveLength(0);
  });

  it('returns a structured error for unknown issues', async () => {
    const { client } = await connected();
    const result = await client.callTool({ name: 'get_issue', arguments: { id: 'PUR-999' } });
    expect(result.isError).toBe(true);
  });
});

describe('triage intake tools', () => {
  async function connectedAsHuman() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-mcp-human-'));
    const db = PurlinDb.createWorkspace(dir, 'MCP human', { type: 'user', id: 'local' });
    cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
    const server = createServer(db, { type: 'user', id: 'local', sessionId: 'ui' });
    const client = new Client({ name: 'purlin-human-test', version: '0.1.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return { client, db };
  }

  it('lists only triaged issues that are not snoozed', async () => {
    const { client, db } = await connected();
    for (const [title, triage] of [['Incoming', true], ['Planned', false], ['Snoozed', true]] as const) {
      seedIssue(db, title, { triage });
    }
    const snoozed = db.listIssues().find((issue) => issue.title === 'Snoozed')!;
    db.dispatch({
      type: 'issue.triage', commandId: 'm1', actor: { type: 'user', id: 'local' },
      input: { id: snoozed.id, action: 'snooze', until: Date.now() + 60_000 },
    });
    const listed = await client.callTool({ name: 'list_triage', arguments: {} });
    expect(listed.isError).not.toBe(true);
    const text = JSON.stringify(listed);
    expect(text).toContain('Incoming');
    expect(text).not.toContain('Planned');
    expect(text).not.toContain('Snoozed');
  });

  it('refuses triage decisions from an agent actor', async () => {
    const { client, db } = await connected();
    seedIssue(db, 'Agent filed', { triage: true });
    const issue = db.listIssues()[0]!;
    const denied = await client.callTool({ name: 'triage_issue', arguments: { id: issue.id, action: 'accept' } });
    expect(denied.isError).toBe(true);
    expect(JSON.stringify(denied)).toContain('HUMAN_REQUIRED');
    expect(db.listIssues()[0]!.triage).toBe(true);
  });

  it('lets a human accept a triaged issue through MCP', async () => {
    const { client, db } = await connectedAsHuman();
    seedIssue(db, 'Human triage', { triage: true });
    const issue = db.listIssues()[0]!;
    const accepted = await client.callTool({ name: 'triage_issue', arguments: { id: issue.id, action: 'accept' } });
    expect(accepted.isError).not.toBe(true);
    expect(db.listIssues()[0]).toMatchObject({ triage: false, snoozedUntil: null });
  });
});

describe('stable agent sessions', () => {
  it('derives the same HTTP session id from the same token', async () => {
    const { sessionFromToken } = await import('./auth.js');
    const token = 'purlin_pat_test_token';
    expect(sessionFromToken(token)).toBe(sessionFromToken(token));
    expect(sessionFromToken(token)).not.toBe(sessionFromToken('purlin_pat_other'));
  });
});
