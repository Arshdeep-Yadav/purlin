import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Command, Result } from '@purlin/core';
import { serializeHlc } from '@purlin/core';
import { PurlinDb } from './db.js';

const dirs: string[] = [];
const dbs: PurlinDb[] = [];
const local = { type: 'user' as const, id: 'local' };
const agent = { type: 'agent' as const, id: 'codex', sessionId: 'ses_1' };

function workspace(name = 'Test') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-memory-'));
  dirs.push(dir);
  const db = PurlinDb.createWorkspace(dir, name, local);
  dbs.push(db);
  return db;
}

function dispatch(db: PurlinDb, command: { input: Extract<Command, { type: 'memory.propose' }>['input'] }): Result<unknown, { code: string; message: string }> {
  return db.dispatch({ type: 'memory.propose', commandId: 'propose-1', actor: agent, input: command.input });
}

afterEach(() => {
  for (const db of dbs.splice(0)) {
    try { db.close(); } catch { /* already closed */ }
  }
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('workspace memory schema', () => {
  it('installs an idempotent, checksummed step 11 with both tables and the expiry index', () => {
    const db = workspace();
    const health = db.schemaHealth();
    const step = health.records.find((record) => record.version === 11);
    expect(step).toMatchObject({ name: 'workspace-memory-and-guidance' });
    expect(step?.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(health.mismatches).toEqual([]);
    expect(health.userVersion).toBeGreaterThanOrEqual(11);

    const file = db.file;
    db.close();
    const reopened = new PurlinDb(file);
    dbs.push(reopened);
    expect(reopened.schemaHealth().records.filter((record) => record.version === 11)).toHaveLength(1);
    expect(reopened.schemaHealth().mismatches).toEqual([]);
  });
});

describe('memory proposals', () => {
  it('stores an attributed, sourced proposal with a default 90-day expiry and never writes an issue or decision', () => {
    const db = workspace();
    const created = db.dispatch({ type: 'issue.create', commandId: 'issue-1', actor: local, input: { title: 'Retries' } });
    expect(created.ok).toBe(true);
    const issue = db.listIssues()[0]!;

    const result = dispatch(db, { input: {
      key: 'Retry policy', valueMd: 'Use exponential backoff', sourceRef: 'PUR-1:comment', issueId: issue.id,
    } });
    expect(result.ok).toBe(true);
    const rows = db.listMemories();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: 'Retry policy', valueMd: 'Use exponential backoff', sourceRef: 'PUR-1:comment',
      issueId: issue.id, actorType: 'agent', actorId: 'codex', sessionId: 'ses_1', status: 'proposed',
    });
    expect(rows[0]!.expiresAt - rows[0]!.createdAt).toBe(90 * 86_400_000);
    expect(rows[0]!.decidedAt).toBeNull();
    expect(db.listActiveMemories()).toHaveLength(0);
    expect(db.listDecisions()).toHaveLength(0);
    expect(db.getComments(issue.id)).toHaveLength(0);
    expect(db.listIssues()[0]).toMatchObject({ version: issue.version, title: issue.title });
    expect(db.pendingOps().some((op) => op.entity_type === 'agent_memory' && op.kind === 'memory.propose')).toBe(true);
  });

  it('rejects empty or oversized fields before any transaction and clamps TTL into 1..365 days', () => {
    const db = workspace();
    const base = { key: 'Policy', valueMd: 'Backoff', sourceRef: 'PUR-1' };
    expect(dispatch(db, { input: { ...base, key: '' } }).ok).toBe(false);
    expect(dispatch(db, { input: { ...base, key: 'k'.repeat(81) } }).ok).toBe(false);
    expect(dispatch(db, { input: { ...base, valueMd: '' } }).ok).toBe(false);
    expect(dispatch(db, { input: { ...base, valueMd: 'v'.repeat(1201) } }).ok).toBe(false);
    expect(dispatch(db, { input: { ...base, sourceRef: '  ' } }).ok).toBe(false);
    expect(db.listMemories()).toHaveLength(0);
    expect(db.pendingOps().some((op) => op.entity_type === 'agent_memory')).toBe(false);

    expect(dispatch(db, { input: { ...base, ttlDays: 0 } }).ok).toBe(true);
    expect(dispatch(db, { input: { ...base, key: 'Second', ttlDays: 9999 } }).ok).toBe(true);
    const rows = db.listMemories();
    expect(rows.find((row) => row.key === 'Policy')!.expiresAt - rows.find((row) => row.key === 'Policy')!.createdAt).toBe(86_400_000);
    expect(rows.find((row) => row.key === 'Second')!.expiresAt - rows.find((row) => row.key === 'Second')!.createdAt).toBe(365 * 86_400_000);
  });
});

describe('memory decisions', () => {
  function propose(db: PurlinDb, key: string) {
    expect(dispatch(db, { input: { key, valueMd: 'Remember this', sourceRef: 'PUR-1' } }).ok).toBe(true);
    return db.listMemories().find((row) => row.key === key)!;
  }

  it('requires a human and only promotes a proposed memory on accept', () => {
    const db = workspace();
    const memory = propose(db, 'Policy');
    const denied = db.dispatch({ type: 'memory.decide', commandId: 'decide-bad', actor: agent, input: { id: memory.id, decision: 'accept' } });
    expect(denied.ok).toBe(false);
    expect(db.listActiveMemories()).toHaveLength(0);

    const accepted = db.dispatch({ type: 'memory.decide', commandId: 'decide-1', actor: local, input: { id: memory.id, decision: 'accept' } });
    expect(accepted.ok).toBe(true);
    const active = db.listMemories('active');
    expect(active).toHaveLength(1);
    expect(active[0]!.status).toBe('active');
    expect(active[0]!.decidedAt).not.toBeNull();
    expect(db.listActiveMemories().map((row) => row.key)).toEqual(['Policy']);
    expect(db.pendingOps().some((op) => op.entity_type === 'agent_memory' && op.kind === 'memory.decide')).toBe(true);
  });

  it('rejects, forgets, filters by status and ignores expired rows in the active list', () => {
    const db = workspace();
    const rejected = propose(db, 'Rejected');
    const forgotten = propose(db, 'Forgotten');
    const expired = propose(db, 'Expired');
    expect(db.dispatch({ type: 'memory.decide', commandId: 'decide-2', actor: local, input: { id: rejected.id, decision: 'reject' } }).ok).toBe(true);
    expect(db.dispatch({ type: 'memory.decide', commandId: 'decide-3', actor: local, input: { id: forgotten.id, decision: 'forget' } }).ok).toBe(true);
    expect(db.dispatch({ type: 'memory.decide', commandId: 'decide-4', actor: local, input: { id: expired.id, decision: 'accept' } }).ok).toBe(true);
    expect(db.listMemories('rejected').map((row) => row.key)).toEqual(['Rejected']);
    expect(db.listMemories('forgotten').map((row) => row.key)).toEqual(['Forgotten']);
    expect(db.listMemories('proposed')).toHaveLength(0);
    expect(db.dispatch({ type: 'memory.decide', commandId: 'decide-5', actor: local, input: { id: rejected.id, decision: 'accept' } }).ok).toBe(false);
    expect(db.dispatch({ type: 'memory.decide', commandId: 'decide-6', actor: local, input: { id: 'missing', decision: 'accept' } }).ok).toBe(false);
    expect(db.dispatch({ type: 'memory.decide', commandId: 'decide-7', actor: local, input: { id: expired.id, decision: 'forget' } }).ok).toBe(true);

    const raw = new DatabaseSync(db.file);
    raw.prepare('UPDATE agent_memories SET expires_at = ? WHERE key = ?').run(Date.now() - 1000, 'Expired');
    raw.close();
    expect(db.listActiveMemories()).toHaveLength(0);
    expect(db.listMemories('forgotten').map((row) => row.key).sort()).toEqual(['Expired', 'Forgotten']);
  });
});

describe('standing guidance', () => {
  it('saves human-authored versions and reads the latest body', () => {
    const db = workspace();
    const denied = db.dispatch({ type: 'guidance.save', commandId: 'g-bad', actor: agent, input: { bodyMd: 'Agent guidance' } });
    expect(denied.ok).toBe(false);
    expect(db.getGuidance()).toBeNull();

    const first = db.dispatch({ type: 'guidance.save', commandId: 'g-1', actor: local, input: { bodyMd: 'Keep diffs small' } });
    expect(first.ok).toBe(true);
    expect(db.getGuidance()).toMatchObject({ bodyMd: 'Keep diffs small', version: 1, authorId: 'local' });
    const second = db.dispatch({ type: 'guidance.save', commandId: 'g-2', actor: local, input: { bodyMd: 'Small diffs, cite sources' } });
    expect(second.ok).toBe(true);
    expect(db.getGuidance()).toMatchObject({ bodyMd: 'Small diffs, cite sources', version: 2 });
    expect(db.listGuidanceVersions().map((doc) => doc.version)).toEqual([2, 1]);
    expect(db.pendingOps().some((op) => op.entity_type === 'guidance_doc' && op.kind === 'guidance.save')).toBe(true);
  });
});

describe('remote memory ops', () => {
  it('converges proposals and human decisions to a second replica using HLC ordering', () => {
    const a = workspace('A');
    const proposal = dispatch(a, { input: { key: 'Remote policy', valueMd: 'Cite sources', sourceRef: 'PUR-9' } });
    expect(proposal.ok).toBe(true);
    const memory = a.listMemories()[0]!;
    const b = workspace('B');
    for (const op of a.pendingOps()) b.applyRemoteOp({ ...op, hub_seq: 1 });
    expect(b.listMemories()[0]).toMatchObject({ key: 'Remote policy', status: 'proposed', actorId: 'codex', sourceRef: 'PUR-9' });

    const accepted = a.dispatch({ type: 'memory.decide', commandId: 'decide-remote', actor: local, input: { id: memory.id, decision: 'accept' } });
    expect(accepted.ok).toBe(true);
    const decisionOp = a.pendingOps().find((op) => op.kind === 'memory.decide')!;
    b.applyRemoteOp({ ...decisionOp, hub_seq: 2 });
    expect(b.listActiveMemories().map((row) => row.key)).toEqual(['Remote policy']);

    const staleHlc = serializeHlc({ wallMs: 1, counter: 0, deviceId: 'ancient' });
    b.applyRemoteOp({
      op_id: 'stale-decide', hlc: staleHlc, entity_type: 'agent_memory', entity_id: memory.id,
      kind: 'memory.decide', schema_ver: 1, hub_seq: 3,
      payload_json: JSON.stringify({ ...memory, status: 'rejected' }),
    });
    expect(b.listActiveMemories().map((row) => row.key)).toEqual(['Remote policy']);
  });

  it('converges two replicas that propose the same key with different ids', () => {
    const b = workspace('B');
    const base = { key: 'Shared convention', valueMd: 'Cite sources', sourceRef: 'PUR-9',
      actorType: 'agent', actorId: 'codex', status: 'proposed', workspaceId: b.getMeta()?.id ?? '',
      issueId: null, sessionId: null, createdAt: 1000, expiresAt: 9000, decidedAt: null };
    for (const id of ['memory-a', 'memory-b']) {
      b.applyRemoteOp({
        op_id: `same-key-${id}`, hlc: serializeHlc({ wallMs: 2000, counter: 0, deviceId: id }),
        entity_type: 'agent_memory', entity_id: id, kind: 'memory.propose', schema_ver: 1, hub_seq: 1,
        payload_json: JSON.stringify({ ...base, id }),
      });
    }
    expect(b.listMemories().filter((row) => row.key === 'Shared convention')).toHaveLength(1);
  });
});
