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
});
