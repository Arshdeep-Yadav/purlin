import { afterEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PurlinDb } from '@purlin/db';
import { HubStore, createHubServer, listenHub } from '@purlin/hub';
import { SyncEngine } from './index.js';

const cleanups: Array<() => void> = [];
function workspace(name: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `purlin-${name}-`));
  const db = PurlinDb.createWorkspace(dir, 'Sync', { type: 'user', id: 'local' });
  cleanups.push(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return db;
}

afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });

describe('sync', () => {
  it('converges two replicas through the hub', async () => {
    const hubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-hubsync-'));
    const hubStore = new HubStore(hubDir);
    cleanups.push(() => { hubStore.close(); fs.rmSync(hubDir, { recursive: true, force: true }); });
    const server = createHubServer(hubStore);
    await listenHub(server, { port: 0 });
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    cleanups.push(() => server.close());

    const tokenA = hubStore.pair(hubStore.issueCode(), 'a')!.token;
    const tokenB = hubStore.pair(hubStore.issueCode(), 'b')!.token;
    const dbA = workspace('a');
    const dbB = workspace('b');
    dbA.dispatch({ type: 'issue.create', commandId: 'a1', actor: { type: 'user', id: 'local' }, input: { title: 'From A' } });
    dbB.dispatch({ type: 'issue.create', commandId: 'b1', actor: { type: 'user', id: 'local' }, input: { title: 'From B' } });

    const engineA = new SyncEngine(dbA, url, tokenA);
    const engineB = new SyncEngine(dbB, url, tokenB);
    const reportA = await engineA.sync();
    const reportB = await engineB.sync();
    await engineA.pull();

    expect(reportA.pushed).toBe(1);
    expect(reportB.pushed).toBe(1);
    expect(dbA.listIssues()).toHaveLength(2);
    expect(dbB.listIssues()).toHaveLength(2);
    expect(dbA.pendingOps()).toHaveLength(0);
    expect(reportB.hubSeq).toBeGreaterThan(0);
  });

  it('delivers a human-approved agent proposal to a second device', async () => {
    const hubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-hub-journey-'));
    const hubStore = new HubStore(hubDir);
    cleanups.push(() => { hubStore.close(); fs.rmSync(hubDir, { recursive: true, force: true }); });
    const server = createHubServer(hubStore);
    await listenHub(server, { port: 0 });
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    cleanups.push(() => server.close());

    const tokenA = hubStore.pair(hubStore.issueCode(), 'a')!.token;
    const tokenB = hubStore.pair(hubStore.issueCode(), 'b')!.token;
    const dbA = workspace('journey-a');
    const dbB = workspace('journey-b');

    // 1. A human creates the issue locally.
    dbA.dispatch({
      type: 'issue.create', commandId: 'journey-1', actor: { type: 'user', id: 'local' },
      input: { title: 'Shared plan' },
    });
    const issue = dbA.listIssues()[0]!;
    const target = dbA.getMeta()!.states.find((state) => state.id !== issue.stateId)!;

    // 2. An agent proposes a state change; it cannot approve its own work.
    const approvalId = dbA.createApproval(issue.id, 'codex', { stateId: target.id });
    const selfApprove = dbA.dispatch({
      type: 'approval.decide', commandId: 'journey-2',
      actor: { type: 'agent', id: 'codex', sessionId: 's1' },
      input: { id: approvalId, decision: 'approve' },
    });
    expect(selfApprove.ok).toBe(false);
    if (!selfApprove.ok) expect(selfApprove.error.code).toBe('HUMAN_REQUIRED');

    // 3. A human approves it.
    const decided = dbA.dispatch({
      type: 'approval.decide', commandId: 'journey-3', actor: { type: 'user', id: 'local' },
      input: { id: approvalId, decision: 'approve' },
    });
    expect(decided.ok).toBe(true);

    // 4. The second device receives the change through the real hub relay.
    await new SyncEngine(dbA, url, tokenA).sync();
    await new SyncEngine(dbB, url, tokenB).sync();
    const received = dbB.listIssues().find((item) => item.identifier === issue.identifier);
    expect(received).toBeDefined();
    const receivedState = dbB.getMeta()!.states.find((state) => state.id === received!.stateId)?.name;
    expect(receivedState).toBe(target.name);
    expect(dbB.listConflicts()).toHaveLength(0);
  });
});
