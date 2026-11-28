import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PurlinDb } from './db.js';

const dirs: string[] = [];
const dbs: PurlinDb[] = [];
const local = { type: 'user' as const, id: 'local' };
const agent = { type: 'agent' as const, id: 'codex', sessionId: 'ses_1' };

function workspace(name = 'Test') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-activity-'));
  dirs.push(dir);
  const db = PurlinDb.createWorkspace(dir, name, local);
  dbs.push(db);
  return db;
}

function withIssue(db: PurlinDb): string {
  db.dispatch({ type: 'issue.create', commandId: 'issue-1', actor: local, input: { title: 'Tracked issue' } });
  return db.listIssues()[0]!.id;
}

afterEach(() => {
  for (const db of dbs.splice(0)) {
    try { db.close(); } catch { /* already closed */ }
  }
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('agent activity schema', () => {
  it('installs a checksummed, idempotent step 10 with both tables', () => {
    const db = workspace();
    const step = db.schemaHealth().records.find((record) => record.version === 10);
    expect(step).toMatchObject({ name: 'agent-activity-and-plans' });
    expect(step?.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(db.schemaHealth().mismatches).toEqual([]);

    const file = db.file;
    db.close();
    const reopened = new PurlinDb(file);
    dbs.push(reopened);
    expect(reopened.schemaHealth().records.filter((record) => record.version === 10)).toHaveLength(1);
    expect(reopened.schemaHealth().mismatches).toEqual([]);
  });
});

describe('agent activity records', () => {
  it('persists typed, attributed rows newest-first and records outbox ops', () => {
    const db = workspace();
    const issueId = withIssue(db);
    const first = db.dispatch({
      type: 'agent.activity', commandId: 'act-1', actor: agent,
      input: { issueId, kind: 'thought', bodyMd: 'Reading the retries code' },
    });
    expect(first.ok).toBe(true);
    db.dispatch({
      type: 'agent.activity', commandId: 'act-2', actor: agent,
      input: { issueId, kind: 'action', bodyMd: 'Editing scheduler' },
    });
    const rows = db.listAgentActivities(issueId);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.kind)).toEqual(['action', 'thought']);
    expect(rows[0]).toMatchObject({
      issueId, agentId: 'codex', sessionId: 'ses_1', status: 'open', resolvedAt: null,
    });
    expect(rows[0]!.bodyMd).toBe('Editing scheduler');
    expect(db.pendingOps().some((op) => op.entity_type === 'agent_activity' && op.kind === 'agent.activity')).toBe(true);
  });

  it('rejects bad actors, kinds, bodies and unknown issues before writing anything', () => {
    const db = workspace();
    const issueId = withIssue(db);
    const base = { type: 'agent.activity' as const, commandId: 'bad', input: { issueId, kind: 'thought' as const, bodyMd: 'ok' } };
    expect(db.dispatch({ ...base, actor: local }).ok).toBe(false);
    expect(db.dispatch({ ...base, actor: agent, input: { ...base.input, kind: 'chat' as never } }).ok).toBe(false);
    expect(db.dispatch({ ...base, actor: agent, input: { ...base.input, bodyMd: '  ' } }).ok).toBe(false);
    expect(db.dispatch({ ...base, actor: agent, input: { ...base.input, bodyMd: 'x'.repeat(4001) } }).ok).toBe(false);
    expect(db.dispatch({ ...base, actor: agent, input: { ...base.input, issueId: 'missing' } }).ok).toBe(false);
    expect(db.listAgentActivities()).toHaveLength(0);
    expect(db.pendingOps().some((op) => op.entity_type === 'agent_activity')).toBe(false);
  });

  it('routes an elicitation to the pending queue without writing to the issue', () => {
    const db = workspace();
    const issueId = withIssue(db);
    const before = db.listIssues()[0]!;
    const result = db.dispatch({
      type: 'agent.activity', commandId: 'el-1', actor: agent,
      input: { issueId, kind: 'elicitation', bodyMd: 'Which retry policy should we use?' },
    });
    expect(result.ok).toBe(true);
    const elicitation = db.listPendingElicitations();
    expect(elicitation).toHaveLength(1);
    expect(elicitation[0]).toMatchObject({ kind: 'elicitation', status: 'open', issueId });
    expect(db.listIssues()[0]).toMatchObject({ version: before.version, title: before.title });
    expect(db.getComments(issueId)).toHaveLength(0);
  });

  it('applies remote activity ops, including resolution status', () => {
    const a = workspace('A');
    const issueId = withIssue(a);
    a.dispatch({
      type: 'agent.activity', commandId: 'act-remote', actor: agent,
      input: { issueId, kind: 'elicitation', bodyMd: 'Need a decision' },
    });
    const localOp = a.pendingOps().find((op) => op.entity_type === 'agent_activity')!;
    const payload = JSON.parse(localOp.payload_json) as { id: string };
    const b = workspace('B');
    for (const op of a.pendingOps()) b.applyRemoteOp({ ...op, hub_seq: 1 });
    expect(b.listPendingElicitations()).toHaveLength(1);

    b.applyRemoteOp({
      op_id: 'remote-resolve', hlc: localOp.hlc, entity_type: 'agent_activity', entity_id: payload.id,
      kind: 'agent.activity', schema_ver: 1, hub_seq: 2,
      payload_json: JSON.stringify({ ...payload, status: 'resolved', resolvedAt: 1234 }),
    });
    expect(b.listPendingElicitations()).toHaveLength(0);
    expect(b.listAgentActivities(issueId)[0]).toMatchObject({ status: 'resolved', resolvedAt: 1234 });
  });
});

describe('human elicitation answers', () => {
  function elicitation(db: PurlinDb): string {
    const issueId = withIssue(db);
    const created = db.dispatch({
      type: 'agent.activity', commandId: 'el-human', actor: agent,
      input: { issueId, kind: 'elicitation', bodyMd: 'Which retry policy?' },
    });
    expect(created.ok).toBe(true);
    return db.listPendingElicitations()[0]!.id;
  }

  it('resolves an elicitation for a human, stores the response and emits an op', () => {
    const db = workspace();
    const id = elicitation(db);
    const answered = db.dispatch({
      type: 'agent.activity.resolve', commandId: 'resolve-1', actor: local,
      input: { id, response: 'Use exponential backoff' },
    });
    expect(answered.ok).toBe(true);
    expect(db.listPendingElicitations()).toHaveLength(0);
    expect(db.listAgentActivities()[0]).toMatchObject({
      id, status: 'resolved', response: 'Use exponential backoff',
    });
    expect(db.pendingOps().some((op) => op.entity_type === 'agent_activity' && op.kind === 'agent.activity.resolve')).toBe(true);
  });

  it('rejects an agent actor, unknown id or empty response before writing', () => {
    const db = workspace();
    const id = elicitation(db);
    const base = { type: 'agent.activity.resolve' as const, commandId: 'resolve-bad' };
    for (const [command, expected] of [
      [db.dispatch({ ...base, actor: agent, input: { id, response: 'Agent answer' } }), 'HUMAN_REQUIRED'],
      [db.dispatch({ ...base, actor: local, input: { id: 'missing', response: 'Answer' } }), 'NOT_FOUND'],
      [db.dispatch({ ...base, actor: local, input: { id, response: '  ' } }), 'INVALID_RESPONSE'],
    ] as const) {
      expect(command.ok).toBe(false);
      if (!command.ok) expect(command.error.code).toBe(expected);
    }
    expect(db.listPendingElicitations()).toHaveLength(1);
    expect(db.pendingOps().some((op) => op.kind === 'agent.activity.resolve')).toBe(false);
  });

  it('converges a human answer to a second replica', () => {
    const a = workspace('A');
    const id = elicitation(a);
    const b = workspace('B');
    for (const op of a.pendingOps()) b.applyRemoteOp({ ...op, hub_seq: 1 });
    expect(b.listPendingElicitations()).toHaveLength(1);

    const answered = a.dispatch({
      type: 'agent.activity.resolve', commandId: 'resolve-remote', actor: local,
      input: { id, response: 'Use jittered backoff' },
    });
    expect(answered.ok).toBe(true);
    for (const op of a.pendingOps().filter((op) => op.kind === 'agent.activity.resolve')) {
      b.applyRemoteOp({ ...op, hub_seq: 2 });
    }
    expect(b.listPendingElicitations()).toHaveLength(0);
    expect(b.listAgentActivities()[0]).toMatchObject({ id, status: 'resolved', response: 'Use jittered backoff' });
  });

  it('installs an idempotent response column step', () => {
    const db = workspace();
    const step = db.schemaHealth().records.find((record) => record.version === 13);
    expect(step?.name).toBe('agent-activity-responses');
    expect(db.schemaHealth().mismatches).toEqual([]);
    const file = db.file;
    db.close();
    const reopened = new PurlinDb(file);
    dbs.push(reopened);
    expect(reopened.schemaHealth().mismatches).toEqual([]);
    expect(reopened.schemaHealth().records.filter((record) => record.version === 13)).toHaveLength(1);
  });
});

describe('agent plans', () => {
  it('sets, reads and replaces a bounded plan while preserving completed steps', () => {
    const db = workspace();
    const issueId = withIssue(db);
    const steps = ['Inspect code', 'Patch retries', 'Verify with tests'];
    const set = db.dispatch({
      type: 'agent.plan', commandId: 'plan-1', actor: agent,
      input: { issueId, steps, replace: true },
    });
    expect(set.ok).toBe(true);
    expect(db.getPlan(issueId, 'codex').map((step) => step.text)).toEqual(steps);
    expect(db.getPlan(issueId, 'codex')[0]).toMatchObject({ stepIndex: 0, status: 'pending', agentId: 'codex' });
    expect(db.pendingOps().some((op) => op.entity_type === 'agent_plan')).toBe(true);

    const remote = db.pendingOps().find((op) => op.entity_type === 'agent_plan')!;
    const donePayload = {
      issueId, agentId: 'codex',
      steps: db.getPlan(issueId, 'codex').map((step, index) => ({
        ...step, status: index === 0 ? 'done' : 'pending', updatedAt: 2000,
      })),
    };
    db.applyRemoteOp({ ...remote, op_id: 'plan-done', hub_seq: 2, payload_json: JSON.stringify(donePayload) });
    expect(db.getPlan(issueId, 'codex')[0]!.status).toBe('done');

    db.setPlan(issueId, 'codex', ['Inspect code', 'New second step'], true);
    const plan = db.getPlan(issueId, 'codex');
    expect(plan.map((step) => step.text)).toEqual(['Inspect code', 'New second step']);
    expect(plan[0]!.status).toBe('done');
  });

  it('rejects more than 12 steps or steps longer than 200 chars before writing', () => {
    const db = workspace();
    const issueId = withIssue(db);
    const base = { type: 'agent.plan' as const, commandId: 'plan-bad', actor: agent };
    expect(db.dispatch({ ...base, input: { issueId, steps: Array.from({ length: 13 }, (_, i) => `Step ${i}`) } }).ok).toBe(false);
    expect(db.dispatch({ ...base, input: { issueId, steps: ['x'.repeat(201)] } }).ok).toBe(false);
    expect(db.dispatch({ ...base, input: { issueId, steps: ['  '] } }).ok).toBe(false);
    expect(db.dispatch({ ...base, actor: local, input: { issueId, steps: ['Fine'] } }).ok).toBe(false);
    expect(db.dispatch({ ...base, input: { issueId: 'missing', steps: ['Fine'] } }).ok).toBe(false);
    expect(db.getPlan(issueId, 'codex')).toHaveLength(0);
    expect(db.pendingOps().some((op) => op.entity_type === 'agent_plan')).toBe(false);
  });

  it('converges plan steps to a second replica', () => {
    const a = workspace('A');
    const issueId = withIssue(a);
    a.dispatch({ type: 'agent.plan', commandId: 'plan-remote', actor: agent, input: { issueId, steps: ['One', 'Two'], replace: true } });
    const b = workspace('B');
    const op = a.pendingOps().find((entry) => entry.entity_type === 'agent_plan')!;
    b.applyRemoteOp({ ...op, hub_seq: 3 });
    expect(b.getPlan(issueId, 'codex').map((step) => step.text)).toEqual(['One', 'Two']);
  });
});
