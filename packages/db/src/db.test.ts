import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { nowHlc, serializeHlc, type Command, type RecipeSaveInput } from '@purlin/core';
import { PurlinDb } from './db.js';

const dirs: string[] = [];
const dbs: PurlinDb[] = [];
function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-db-'));
  dirs.push(dir);
  const db = PurlinDb.createWorkspace(dir, 'Test', { type: 'user', id: 'local' });
  dbs.push(db);
  return db;
}

afterEach(() => {
  for (const db of dbs.splice(0)) {
    try { db.close(); } catch { /* already closed */ }
  }
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('PurlinDb', () => {
  it('creates a workspace with stable identifiers', () => {
    const db = workspace();
    const meta = db.getMeta();
    expect(meta?.team.key).toBe('PUR');
    expect(meta?.states.length).toBe(5);
    expect(fs.existsSync(path.join(db.file))).toBe(true);
    db.close();
  });

  it('creates, updates, searches and backs up issues', () => {
    const db = workspace();
    const created = db.dispatch({
      type: 'issue.create', commandId: 'c1', actor: { type: 'user', id: 'local' },
      input: { title: 'Retry billing webhooks', description: 'Use exponential backoff' },
    });
    expect(created.ok).toBe(true);
    if (!created.ok || !created.value) return;
    expect(created.value).toMatchObject({ identifier: 'PUR-1', version: 1 });

    const updated = db.dispatch({
      type: 'issue.update', commandId: 'c2', actor: { type: 'user', id: 'local' },
      input: { id: (created.value as { id: string }).id, title: 'Retry failed billing webhooks', expectedVersion: 1 },
    });
    expect(updated.ok).toBe(true);

    const hits = db.search('billing');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.entityType).toBe('issue');

    const boot = db.bootstrap();
    expect(boot?.issues[0]?.identifier).toBe('PUR-1');
    expect(boot?.counts.backlog).toBe(1);

    const backupPath = path.join(path.dirname(db.file), 'backup.db');
    db.backup(backupPath);
    expect(fs.existsSync(backupPath)).toBe(true);
    const mode = fs.statSync(backupPath).mode & 0o777;
    if (process.platform === 'win32') expect(mode & 0o222).toBeGreaterThan(0);
    else expect(mode).toBe(0o600);
    db.close();
  });

  it('persists boards and extracts frame text for search', () => {
    const db = workspace();
    const scene = JSON.stringify({ type: 'excalidraw', version: 2, elements: [
      { type: 'frame', name: 'Retry flow' },
      { type: 'text', text: 'exponential backoff' },
    ] });
    const result = db.dispatch({
      type: 'board.save', commandId: 'b1', actor: { type: 'user', id: 'local' },
      input: { title: 'Billing retries', sceneJson: scene },
    });
    expect(result.ok).toBe(true);
    expect(db.listBoards()).toHaveLength(1);
    expect(db.search('backoff')[0]?.entityType).toBe('whiteboard');
    db.close();
  });

  it('stores attachments once by content hash and links them to entities', () => {
    const db = workspace();
    const file = path.join(path.dirname(db.file), 'note.txt');
    fs.writeFileSync(file, 'same bytes');
    const first = db.attachFile(file, 'issue', 'i1');
    const second = db.attachFile(file, 'document', 'd1');
    expect(second.sha256).toBe(first.sha256);
    expect(db.listAttachments('issue', 'i1')).toHaveLength(1);
    expect(db.listAttachments('document', 'd1')).toHaveLength(1);
    expect(db.attachmentPath(first.sha256)).toContain(first.sha256);
    expect(db.attachmentPath('bad')).toBeNull();
    db.removeAttachment(first.id);
    expect(db.listAttachments('issue', 'i1')).toHaveLength(0);
    db.close();
  });

  it('persists human and agent comments with attribution', () => {
    const db = workspace();
    const issue = db.dispatch({
      type: 'issue.create', commandId: 'c1', actor: { type: 'user', id: 'local' },
      input: { title: 'Evidence' },
    });
    if (!issue.ok || !issue.value) return;
    db.dispatch({
      type: 'comment.add', commandId: 'c2', actor: { type: 'agent', id: 'claude-code', sessionId: 's1' },
      input: { issueId: (issue.value as { id: string }).id, body: 'Tests: 12 pass' },
    });
    const comments = db.getComments((issue.value as { id: string }).id);
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ authorType: 'agent', authorId: 'claude-code', sessionId: 's1' });
    db.close();
  });

  it('persists decisions as first-class records', () => {
    const db = workspace();
    const result = db.dispatch({
      type: 'decision.log', commandId: 'c3', actor: { type: 'user', id: 'local' },
      input: { title: 'Backoff with jitter', contextMd: 'Herd', decisionMd: '1s/4s/16s', alternatives: ['fixed 30s'] },
    });
    expect(result.ok).toBe(true);
    expect(db.listDecisions()).toHaveLength(1);
    db.close();
  });
});

describe('scheduling persistence and local accounts', () => {
  it('persists labels, estimate, start/due dates across reload', () => {
    const db = workspace();
    const created = db.dispatch({
      type: 'issue.create', commandId: 's1', actor: { type: 'user', id: 'local' },
      input: { title: 'Plan', labels: ['design'], estimate: 5, startAt: 1000, dueAt: 5000 },
    });
    expect(created.ok).toBe(true);
    const file = db.file;
    db.close();
    const reopened = new PurlinDb(file);
    dbs.push(reopened);
    const issues = reopened.bootstrap(100)!.issues;
    expect(issues).toHaveLength(1);
    expect(issues[0]!.labels).toEqual(['design']);
    expect(issues[0]!.estimate).toBe(5);
    expect(issues[0]!.startAt).toBe(1000);
    expect(issues[0]!.dueAt).toBe(5000);
  });

  it('stores one local account without keeping the password', () => {
    const db = workspace();
    expect(db.hasAccount()).toBe(false);
    const account = db.createAccount('Ada', 'ada@example.com', 'hash', 'salt');
    expect(db.hasAccount()).toBe(true);
    expect(account.passwordHash).toBe('hash');
    expect(JSON.stringify(db.getAccount())).not.toContain('password123');
    expect(db.getAccount()!.email).toBe('ada@example.com');
    expect(() => db.createAccount('B', 'b@example.com', 'h', 's')).toThrow(/already has an account/);
    db.touchAccountLogin();
    expect(db.getAccount()!.lastLoginAt).not.toBeNull();
  });

  it('lists workspace members including the local user', () => {
    const db = workspace();
    const members = db.listMembers();
    expect(members.some((member) => member.isLocal)).toBe(true);
  });
});

describe('human-only commands', () => {
  it('refuses agent and system actors for approvals and rule changes', () => {
    const db = workspace();
    const cases: Array<{ type: 'approval.decide' | 'approval.revert' | 'memory.decide' | 'guidance.save' }> = [
      { type: 'approval.decide' }, { type: 'approval.revert' },
      { type: 'memory.decide' }, { type: 'guidance.save' },
    ];
    for (const actor of [
      { type: 'agent' as const, id: 'codex', sessionId: 's1' },
      { type: 'system' as const, id: 'scheduler' },
    ]) {
      for (const { type } of cases) {
        const result = db.dispatch({ type, commandId: `ho-${type}`, actor, input: {} } as never);
        expect(result.ok, `${type}/${actor.type}`).toBe(false);
        if (!result.ok) expect(result.error.code).toBe('HUMAN_REQUIRED');
      }
    }
  });
});

describe('replicated approval state mapping', () => {
  it('preserves the current state and records a conflict for an unknown workflow state', () => {
    const source = workspace();
    source.dispatch({ type: 'issue.create', commandId: 'state-map-1', actor: { type: 'user', id: 'local' }, input: { title: 'State mapping' } });
    const issue = source.listIssues()[0]!;
    const target = source.getMeta()!.states.find((state) => state.id !== issue.stateId)!;
    const approvalId = source.createApproval(issue.id, 'codex', { stateId: target.id });
    const decided = source.dispatch({
      type: 'approval.decide', commandId: 'state-map-2', actor: { type: 'user', id: 'local' },
      input: { id: approvalId, decision: 'approve' },
    });
    expect(decided.ok).toBe(true);
    const ops = source.pendingOps();
    const createOp = ops.find((op) => op.kind === 'issue.create')!;
    const approvalOp = ops.find((op) => op.kind === 'approval.decide')!;
    const requestedName = (JSON.parse(approvalOp.payload_json) as { patch: { stateName: string } }).patch.stateName;
    expect(requestedName).toBeTruthy();

    const replica = workspace();
    replica.applyRemoteOp({ ...createOp, hub_seq: 0 });
    const before = replica.getMeta()!.states[1]!.id;
    const raw = new DatabaseSync(replica.file);
    raw.prepare('UPDATE issues SET state_id = ? WHERE id = ?').run(before, replica.listIssues()[0]!.id);
    raw.prepare('UPDATE states SET name = ? WHERE name = ?').run('Renamed workflow state', requestedName);
    raw.close();

    const result = replica.applyRemoteOp({ ...approvalOp, op_id: 'state-map-unknown', hub_seq: 1 });
    expect(result.applied).toBe(true);
    expect(replica.listIssues()[0]!.stateId).toBe(before);
    expect(replica.listConflicts().some((conflict) => conflict.field === 'state')).toBe(true);
  });
});

describe('hub roster', () => {
  it('imports a hub device as a non-local member once', () => {
    const db = workspace();
    expect(db.importHubDevice('device-abc', 'Ada')).toBe(true);
    expect(db.importHubDevice('device-abc', 'Ada')).toBe(true);
    const member = db.listMembers().find((entry) => entry.id === 'device-abc');
    expect(member).toMatchObject({ id: 'device-abc', displayName: 'Ada', isLocal: false });
    expect(db.listMembers().filter((entry) => entry.id === 'device-abc')).toHaveLength(1);
  });
});

describe('atomic claims', () => {
  it('refuses a second live claim on the same issue', () => {
    const db = workspace();
    db.dispatch({ type: 'issue.create', commandId: 'ac0', actor: { type: 'user', id: 'local' }, input: { title: 'Contested' } });
    const issue = db.listIssues()[0]!;
    const claim = (id: string, agentId: string, sessionId: string) => db.dispatch({
      type: 'issue.claim', commandId: id, actor: { type: 'agent', id: agentId, sessionId },
      input: { issueId: issue.id, agentId, sessionId },
    });
    expect(claim('ac1', 'codex', 's1').ok).toBe(true);
    const second = claim('ac2', 'claude', 's2');
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.code).toBe('CLAIM_ACTIVE');
    expect(db.listClaims()[0]).toMatchObject({ agentId: 'codex', sessionId: 's1' });
    // The owner may re-claim its own issue (heartbeat-like renewal).
    expect(claim('ac3', 'codex', 's1').ok).toBe(true);
  });

  it('reports a lost claim instead of silently refreshing another agent\'s', () => {
    const db = workspace();
    db.dispatch({ type: 'issue.create', commandId: 'lc0', actor: { type: 'user', id: 'local' }, input: { title: 'Lost claim' } });
    const issue = db.listIssues()[0]!;
    db.dispatch({ type: 'issue.claim', commandId: 'lc1', actor: { type: 'agent', id: 'codex', sessionId: 's1' },
      input: { issueId: issue.id, agentId: 'codex', sessionId: 's1' } });
    const before = db.listClaims()[0]!;
    const lost = db.dispatch({ type: 'issue.heartbeat', commandId: 'lc2', actor: { type: 'agent', id: 'claude', sessionId: 's2' },
      input: { issueId: issue.id, agentId: 'claude', sessionId: 's2' } });
    expect(lost.ok).toBe(false);
    if (!lost.ok) {
      expect(lost.error.code).toBe('CLAIM_LOST');
      expect(lost.error.message).toContain('codex');
    }
    expect(db.listClaims()[0]).toMatchObject({ agentId: 'codex', sessionId: 's1' });
    expect(db.listClaims()[0]!.heartbeatAt).toBe(before.heartbeatAt);
    expect(db.listPresence().some((agent) => agent.agentId === 'claude')).toBe(false);
  });

  it('ignores a stale remote replay that would steal a live claim', () => {
    const a = workspace();
    a.dispatch({ type: 'issue.create', commandId: 'ac4', actor: { type: 'user', id: 'local' }, input: { title: 'Replicated claim' } });
    const issue = a.listIssues()[0]!;
    a.dispatch({ type: 'issue.claim', commandId: 'ac5', actor: { type: 'agent', id: 'codex', sessionId: 's1' },
      input: { issueId: issue.id, agentId: 'codex', sessionId: 's1' } });
    const claimOp = a.pendingOps().find((op) => op.kind === 'issue.claim')!;
    const b = workspace();
    for (const op of a.pendingOps()) b.applyRemoteOp({ ...op, hub_seq: 1 });
    expect(b.listClaims()[0]).toMatchObject({ agentId: 'codex', sessionId: 's1' });
    const older = JSON.parse(claimOp.payload_json) as Record<string, unknown>;
    b.applyRemoteOp({
      op_id: 'stale-claim-replay', hlc: claimOp.hlc, entity_type: 'claim', entity_id: issue.id,
      kind: 'issue.claim', schema_ver: 1, hub_seq: 2,
      payload_json: JSON.stringify({ ...older, agentId: 'claude', sessionId: 's2', createdAt: 1 }),
    });
    expect(b.listClaims()[0]).toMatchObject({ agentId: 'codex', sessionId: 's1' });
  });
});

describe('agent reliability', () => {
  it('refreshes presence on heartbeat and marks old working agents stale', () => {
    const db = workspace();
    db.dispatch({
      type: 'issue.create', commandId: 'a1', actor: { type: 'user', id: 'local' }, input: { title: 'Claimed' },
    });
    const issue = db.listIssues()[0]!;
    db.dispatch({
      type: 'issue.claim', commandId: 'a2', actor: { type: 'agent', id: 'codex', sessionId: 's1' },
      input: { issueId: issue.id, agentId: 'codex', sessionId: 's1' },
    });
    expect(db.listPresence()[0]).toMatchObject({ state: 'working', stale: false });
    db.dispatch({
      type: 'issue.heartbeat', commandId: 'a3', actor: { type: 'agent', id: 'codex', sessionId: 's1' },
      input: { issueId: issue.id, agentId: 'codex', sessionId: 's1' },
    });
    expect(db.listPresence()[0]!.lastMessage).toBe('heartbeat');
    db.upsertPresence('codex', 'codex', 'working', issue.id, 'heartbeat', Date.now() - 120_000);
    expect(db.listPresence()[0]!.stale).toBe(true);
  });

  it('applies approved patches to every schedule field', () => {
    const db = workspace();
    db.dispatch({
      type: 'issue.create', commandId: 'a1', actor: { type: 'user', id: 'local' }, input: { title: 'Patched' },
    });
    const issue = db.listIssues()[0]!;
    const id = db.createApproval(issue.id, 'codex', { labels: ['agent'], estimate: 3, startAt: 1000, dueAt: 5000 });
    const decided = db.dispatch({
      type: 'approval.decide', commandId: 'a2', actor: { type: 'user', id: 'local' },
      input: { id, decision: 'approve' },
    });
    expect(decided.ok).toBe(true);
    const updated = db.listIssues()[0]!;
    expect(updated.labels).toEqual(['agent']);
    expect(updated.estimate).toBe(3);
    expect(updated.startAt).toBe(1000);
    expect(updated.dueAt).toBe(5000);
    expect(updated.version).toBe(issue.version + 1);
  });
});

describe('poll, review and meeting persistence', () => {
  it('stores polls, votes, reviews and meeting notes across reload', () => {
    const db = workspace();
    db.dispatch({ type: 'issue.create', commandId: 'c1', actor: { type: 'user', id: 'local' }, input: { title: 'Collaborate' } });
    const issue = db.listIssues()[0]!;
    const poll = db.dispatch({
      type: 'poll.create', commandId: 'c2', actor: { type: 'user', id: 'local' },
      input: { title: 'Which path?', options: ['A', 'B'], issueId: issue.id },
    });
    expect(poll.ok).toBe(true);
    const createdPoll = poll.ok ? poll.value as { id: string } : null;
    if (!createdPoll) throw new Error('poll not created');
    db.dispatch({
      type: 'poll.vote', commandId: 'c3', actor: { type: 'user', id: 'local' },
      input: { pollId: createdPoll.id, optionIndex: 1 },
    });
    const review = db.dispatch({
      type: 'review.request', commandId: 'c4', actor: { type: 'user', id: 'local' },
      input: { issueId: issue.id, reviewerId: 'ada', note: 'Check this' },
    });
    expect(review.ok).toBe(true);
    const meeting = db.dispatch({
      type: 'meeting.create', commandId: 'c5', actor: { type: 'user', id: 'local' },
      input: { title: 'Review sync', startsAt: 1000, endsAt: 2000, issueId: issue.id },
    });
    expect(meeting.ok).toBe(true);
    const createdMeeting = meeting.ok ? meeting.value as { id: string } : null;
    if (!createdMeeting) throw new Error('meeting not created');
    db.dispatch({
      type: 'meeting.note', commandId: 'c6', actor: { type: 'user', id: 'local' },
      input: { id: createdMeeting.id, notes: 'Agreed on plan' },
    });
    const file = db.file;
    db.close();
    const reopened = new PurlinDb(file);
    dbs.push(reopened);
    expect(reopened.listPolls()).toHaveLength(1);
    expect(reopened.listVotes()[0]!.optionIndex).toBe(1);
    expect(reopened.listReviews()[0]!.status).toBe('requested');
    expect(reopened.listMeetings()[0]!.notes).toBe('Agreed on plan');
  });
});

describe('agent icons', () => {
  it('keeps a chosen icon across heartbeats', () => {
    const db = workspace();
    db.upsertPresence('codex', 'Codex', 'working', null, 'claimed', Date.now(), 'fi-10');
    expect(db.listPresence()[0]!.icon).toBe('fi-10');
    db.dispatch({
      type: 'issue.create', commandId: 'i1', actor: { type: 'user', id: 'local' }, input: { title: 'Icon test' },
    });
    const issue = db.listIssues()[0]!;
    db.dispatch({
      type: 'issue.heartbeat', commandId: 'i2', actor: { type: 'agent', id: 'codex', sessionId: 's1' },
      input: { issueId: issue.id, agentId: 'codex', sessionId: 's1' },
    });
    expect(db.listPresence()[0]!.icon).toBe('fi-10');
  });
});

describe('workspace integrity (P0 slice)', () => {
  it('bootstraps the whole workspace instead of the first 100 issues', () => {
    const db = workspace();
    for (let i = 0; i < 105; i += 1) {
      db.dispatch({ type: 'issue.create', commandId: `full-${i}`, actor: { type: 'user', id: 'local' }, input: { title: `Issue ${i}` } });
    }
    const boot = db.bootstrap()!;
    expect(boot.issues).toHaveLength(105);
    expect(Object.values(boot.counts).reduce((a, b) => a + b, 0)).toBe(105);
  });

  it('detects a newer local edit as a conflict and keeps cascade children intact', () => {
    const db = workspace();
    db.dispatch({ type: 'issue.create', commandId: 'c1', actor: { type: 'user', id: 'local' }, input: { title: 'Original' } });
    const issue = db.listIssues()[0]!;
    db.dispatch({ type: 'comment.add', commandId: 'c2', actor: { type: 'user', id: 'local' }, input: { issueId: issue.id, body: 'Keep me' } });
    const localHlc = serializeHlc(nowHlc('local', undefined, Date.now() + 60_000));
    db.setIssueHlc(issue.id, localHlc);
    db.dispatch({ type: 'issue.update', commandId: 'c3', actor: { type: 'user', id: 'local' }, input: { id: issue.id, title: 'Local edit', expectedVersion: issue.version } });
    db.setIssueHlc(issue.id, localHlc);
    const remoteHlc = serializeHlc(nowHlc('hub', undefined, Date.now()));
    const outcome = db.applyRemoteOp({
      op_id: 'remote-1', hlc: remoteHlc, entity_type: 'issue', entity_id: issue.id,
      kind: 'issue.update', payload_json: JSON.stringify({ ...issue, title: 'Remote edit' }),
      schema_ver: 1, hub_seq: 1,
    });
    expect(outcome.conflict).toBe(true);
    expect(db.listIssues()[0]!.title).toBe('Local edit');
    expect(db.getComments(issue.id)).toHaveLength(1);
    const conflict = db.listConflicts()[0]!;
    db.resolveConflict(String(conflict.id), 'remote');
    expect(db.listIssues()[0]!.title).toBe('Remote edit');
    expect(db.getComments(issue.id)).toHaveLength(1);
    expect(db.listConflicts()).toHaveLength(0);
  });

  it('records outbox ops for polls, reviews, meetings and approvals', () => {
    const db = workspace();
    db.dispatch({ type: 'issue.create', commandId: 'o1', actor: { type: 'user', id: 'local' }, input: { title: 'Ops' } });
    const issue = db.listIssues()[0]!;
    const before = db.pendingOps().length;
    db.dispatch({ type: 'poll.create', commandId: 'o2', actor: { type: 'user', id: 'local' }, input: { title: 'Pick', options: ['A', 'B'] } });
    db.dispatch({ type: 'meeting.create', commandId: 'o3', actor: { type: 'user', id: 'local' }, input: { title: 'Sync', startsAt: 1000, endsAt: 2000 } });
    db.dispatch({ type: 'review.request', commandId: 'o4', actor: { type: 'user', id: 'local' }, input: { issueId: issue.id, reviewerId: 'ada' } });
    const approvalId = db.createApproval(issue.id, 'codex', { title: 'Approved title' });
    db.dispatch({ type: 'approval.decide', commandId: 'o5', actor: { type: 'user', id: 'local' }, input: { id: approvalId, decision: 'approve' } });
    const kinds = db.pendingOps().slice(before).map((op) => op.kind);
    expect(kinds).toEqual(expect.arrayContaining(['poll.create', 'meeting.create', 'review.request', 'approval.decide']));
  });
});

describe('sync propagation and cheap fixes', () => {
  it('escapes FTS queries and keeps vote actors distinct', () => {
    const db = workspace();
    db.dispatch({ type: 'issue.create', commandId: 'f1', actor: { type: 'user', id: 'local' }, input: { title: 'Auth retry "oauth"', description: 'billing' } });
    expect(db.search('auth "oauth"').length).toBeGreaterThan(0);
    expect(() => db.search('auth * OR -bar')).not.toThrow();
    db.dispatch({ type: 'poll.create', commandId: 'f2', actor: { type: 'user', id: 'local' }, input: { title: 'Pick', options: ['A', 'B'] } });
    const poll = db.listPolls()[0]!;
    db.dispatch({ type: 'poll.vote', commandId: 'f3', actor: { type: 'agent', id: 'codex', sessionId: 's1' }, input: { pollId: poll.id, optionIndex: 0 } });
    db.dispatch({ type: 'poll.vote', commandId: 'f4', actor: { type: 'agent', id: 'claude', sessionId: 's2' }, input: { pollId: poll.id, optionIndex: 1 } });
    expect(db.listVotes()).toHaveLength(2);
    expect(db.listVotes().map((vote) => vote.actorId)).toEqual(expect.arrayContaining(['codex', 'claude']));
  });

  it('applies comments, claims and handoffs on a second replica', () => {
    const a = workspace();
    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-replica-'));
    dirs.push(dirB);
    const b = PurlinDb.createWorkspace(dirB, 'Replica B', { type: 'user', id: 'local' });
    dbs.push(b);
    a.dispatch({ type: 'issue.create', commandId: 'r1', actor: { type: 'user', id: 'local' }, input: { title: 'Shared issue' } });
    const issue = a.listIssues()[0]!;
    a.dispatch({ type: 'comment.add', commandId: 'r2', actor: { type: 'user', id: 'local' }, input: { issueId: issue.id, body: 'Evidence from A' } });
    a.dispatch({ type: 'issue.claim', commandId: 'r3', actor: { type: 'agent', id: 'codex', sessionId: 's1' }, input: { issueId: issue.id, agentId: 'codex', sessionId: 's1' } });
    a.dispatch({ type: 'issue.handoff', commandId: 'r4', actor: { type: 'agent', id: 'codex', sessionId: 's1' }, input: { issueId: issue.id, tried: 'A', failed: 'B', next: 'C', openQuestions: 'D' } });
    for (const op of a.pendingOps()) {
      b.applyRemoteOp({ op_id: op.op_id, hlc: op.hlc, entity_type: op.entity_type, entity_id: op.entity_id, kind: op.kind, payload_json: op.payload_json, schema_ver: op.schema_ver, hub_seq: 0 });
    }
    expect(b.getComments(issue.id)).toHaveLength(1);
    expect(b.listClaims()[0]?.agentId).toBe('codex');
    expect(b.getHandoff(issue.id)?.next).toBe('C');
  });

  it('propagates a conflict resolution with a fresh HLC', () => {
    const a = workspace();
    a.dispatch({ type: 'issue.create', commandId: 'p1', actor: { type: 'user', id: 'local' }, input: { title: 'Original' } });
    const issue = a.listIssues()[0]!;
    const localHlc = serializeHlc(nowHlc('local', undefined, Date.now() + 60_000));
    a.setIssueHlc(issue.id, localHlc);
    const remoteHlc = serializeHlc(nowHlc('hub', undefined, Date.now()));
    a.applyRemoteOp({
      op_id: 'conflict-op', hlc: remoteHlc, entity_type: 'issue', entity_id: issue.id,
      kind: 'issue.update', payload_json: JSON.stringify({ ...issue, title: 'Remote title' }), schema_ver: 1, hub_seq: 1,
    });
    const conflict = a.listConflicts()[0]!;
    const beforeOps = a.pendingOps().length;
    a.resolveConflict(String(conflict.id), 'remote');
    const resolutionOp = a.pendingOps().slice(beforeOps).find((op) => op.kind === 'conflict.resolve');
    expect(resolutionOp).toBeDefined();
    expect(resolutionOp!.hlc).not.toBe(remoteHlc);
    expect(a.listIssues()[0]!.title).toBe('Remote title');
  });
});

describe('reversible approvals', () => {
  const actor = { type: 'user' as const, id: 'local' };

  it('stores a before-image and reverts an approved write as a compensating op', () => {
    const a = workspace();
    a.dispatch({ type: 'issue.create', commandId: 'rv1', actor, input: {
      title: 'Original title', description: 'Keep this description', labels: ['keep'], estimate: 2,
    } });
    const issue = a.listIssues()[0]!;
    const approvalId = a.createApproval(issue.id, 'codex', {
      title: 'Agent title', labels: ['agent'], estimate: 8,
    });
    a.dispatch({ type: 'approval.decide', commandId: 'rv2', actor, input: { id: approvalId, decision: 'approve' } });
    const patched = a.listIssues()[0]!;
    expect(patched.title).toBe('Agent title');
    expect(patched.labels).toEqual(['agent']);
    expect(patched.estimate).toBe(8);

    const approved = a.listApprovalHistory().find((entry) => entry.id === approvalId);
    expect(approved?.approverId).toBe('local');
    expect(approved?.decidedAt).toBeGreaterThan(0);
    expect(approved?.beforeJson).toContain('Original title');

    const reverted = a.dispatch({ type: 'approval.revert', commandId: 'rv3', actor, input: { id: approvalId } });
    expect(reverted.ok).toBe(true);
    const restored = a.listIssues()[0]!;
    expect(restored.title).toBe('Original title');
    expect(restored.description).toBe(issue.description);
    expect(restored.labels).toEqual(['keep']);
    expect(restored.estimate).toBe(2);
    expect(restored.version).toBe(patched.version + 1);
    expect(a.listApprovalHistory().find((entry) => entry.id === approvalId)?.revertedAt).toBeGreaterThan(0);
    expect(a.pendingOps().some((op) => op.kind === 'approval.revert')).toBe(true);

    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-revert-replica-'));
    dirs.push(dirB);
    const b = PurlinDb.createWorkspace(dirB, 'Replica B', actor);
    dbs.push(b);
    for (const op of a.pendingOps()) {
      b.applyRemoteOp({ ...op, hub_seq: 0 });
    }
    expect(b.listIssues()[0]?.title).toBe('Original title');
    expect(b.listIssues()[0]?.labels).toEqual(['keep']);
    expect(b.listIssues()[0]?.estimate).toBe(2);
  });

  it('reports approval decision latency percentiles', () => {
    const db = workspace();
    db.dispatch({ type: 'issue.create', commandId: 'lat1', actor, input: { title: 'Latency' } });
    const issue = db.listIssues()[0]!;
    for (const [id, delay] of [['l1', 1000], ['l2', 2000], ['l3', 3000], ['l4', 4000]] as const) {
      const approvalId = db.createApproval(issue.id, 'codex', { title: `Patch ${id}` }, Date.now() - delay);
      db.dispatch({ type: 'approval.decide', commandId: id, actor, input: { id: approvalId, decision: 'approve' } });
    }
    const metric = db.approvalLatency();
    expect(metric.count).toBe(4);
    expect(metric.p50Ms).toBeGreaterThanOrEqual(1800);
    expect(metric.p95Ms).toBeGreaterThanOrEqual(3800);
    expect(metric.p50Ms).toBeLessThanOrEqual(metric.p95Ms);
  });

  it('refuses to revert pending, rejected, missing or twice-reverted approvals', () => {
    const db = workspace();
    db.dispatch({ type: 'issue.create', commandId: 'rv4', actor, input: { title: 'Issue' } });
    const issue = db.listIssues()[0]!;
    const pending = db.createApproval(issue.id, 'codex', { title: 'Pending' });
    const rejected = db.createApproval(issue.id, 'codex', { title: 'Rejected' });
    db.dispatch({ type: 'approval.decide', commandId: 'rv5', actor, input: { id: rejected, decision: 'reject' } });
    const approved = db.createApproval(issue.id, 'codex', { title: 'Approved' });
    db.dispatch({ type: 'approval.decide', commandId: 'rv6', actor, input: { id: approved, decision: 'approve' } });

    expect(db.dispatch({ type: 'approval.revert', commandId: 'rv7', actor, input: { id: pending } }).ok).toBe(false);
    expect(db.dispatch({ type: 'approval.revert', commandId: 'rv8', actor, input: { id: rejected } }).ok).toBe(false);
    expect(db.dispatch({ type: 'approval.revert', commandId: 'rv9', actor, input: { id: 'missing' } }).ok).toBe(false);
    expect(db.dispatch({ type: 'approval.revert', commandId: 'rv10', actor, input: { id: approved } }).ok).toBe(true);
    expect(db.dispatch({ type: 'approval.revert', commandId: 'rv11', actor, input: { id: approved } }).ok).toBe(false);
    expect(db.listIssues()[0]?.title).toBe('Issue');
  });
});

describe('cycles', () => {
  const actor = { type: 'user' as const, id: 'local' };

  it('creates, activates and syncs cycles with issue progress', () => {
    const a = workspace();
    const created = a.dispatch({ type: 'cycle.create', commandId: 'cy1', actor, input: {
      name: 'Week 1', startsAt: 1000, endsAt: 5000,
    } });
    expect(created.ok).toBe(true);
    const cycle = created.ok ? created.value as { id: string; number: number; status: string } : null;
    if (!cycle) throw new Error('cycle not created');
    expect(cycle).toMatchObject({ number: 1, status: 'upcoming' });
    expect(a.listCycles()).toHaveLength(1);

    a.dispatch({ type: 'cycle.update', commandId: 'cy2a', actor, input: { id: cycle.id, status: 'active' } });
    const second = a.dispatch({ type: 'cycle.create', commandId: 'cy2', actor, input: {
      name: 'Week 2', startsAt: 5001, endsAt: 9000,
    } });
    expect(second.ok).toBe(true);
    const secondId = second.ok ? (second.value as { id: string }).id : '';
    a.dispatch({ type: 'cycle.update', commandId: 'cy3', actor, input: { id: secondId, status: 'active' } });
    expect(a.listCycles().find((c) => c.id === secondId)?.status).toBe('active');
    expect(a.listCycles().find((c) => c.id === cycle.id)?.status).toBe('completed');
    expect(a.cycleProgress(secondId)).toMatchObject({ total: 0, done: 0, estimate: 0 });

    a.dispatch({ type: 'issue.create', commandId: 'cy4', actor, input: { title: 'Planned', estimate: 3, cycleId: secondId } });
    expect(a.cycleProgress(secondId)).toMatchObject({ total: 1, estimate: 3 });

    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-cycle-replica-'));
    dirs.push(dirB);
    const b = PurlinDb.createWorkspace(dirB, 'Replica B', actor);
    dbs.push(b);
    for (const op of a.pendingOps()) {
      b.applyRemoteOp({ ...op, hub_seq: 0 });
    }
    expect(b.listCycles().find((c) => c.id === secondId)).toMatchObject({ name: 'Week 2', status: 'active' });
  });

  it('refuses invalid cycle dates and unknown cycle updates', () => {
    const db = workspace();
    expect(db.dispatch({ type: 'cycle.create', commandId: 'cy5', actor, input: {
      name: 'Broken', startsAt: 5000, endsAt: 1000,
    } }).ok).toBe(false);
    expect(db.dispatch({ type: 'cycle.create', commandId: 'cy6', actor, input: {
      name: '   ', startsAt: 1000, endsAt: 2000,
    } }).ok).toBe(false);
    expect(db.dispatch({ type: 'cycle.update', commandId: 'cy7', actor, input: {
      id: 'missing', status: 'active',
    } }).ok).toBe(false);
  });

  it('refuses invalid cycle updates before entering the transaction', () => {
    const db = workspace();
    const created = db.dispatch({ type: 'cycle.create', commandId: 'cy8', actor, input: {
      name: 'Week 1', startsAt: 1000, endsAt: 5000,
    } });
    if (!created.ok) throw new Error('setup failed');
    const cycle = created.value as { id: string };

    const blankName = db.dispatch({ type: 'cycle.update', commandId: 'cy9', actor, input: {
      id: cycle.id, name: '   ',
    } });
    expect(blankName.ok).toBe(false);
    const badRange = db.dispatch({ type: 'cycle.update', commandId: 'cy10', actor, input: {
      id: cycle.id, startsAt: 5000, endsAt: 1000,
    } });
    expect(badRange.ok).toBe(false);
    expect(db.listCycles()[0]).toMatchObject({ name: 'Week 1', startsAt: 1000, endsAt: 5000 });
  });
});

describe('triage intake', () => {
  const actor = { type: 'user' as const, id: 'local' };
  const sevenDays = 7 * 24 * 60 * 60 * 1000;

  function incoming(db: PurlinDb, title = 'Incoming report'): { id: string } {
    const created = db.dispatch({ type: 'issue.create', commandId: 'tc', actor, input: { title, triage: true } });
    if (!created.ok || !created.value) throw new Error('setup failed');
    return created.value as { id: string };
  }

  function triage(db: PurlinDb, input: { id: string; action: 'accept' | 'decline' | 'snooze' | 'duplicate'; targetId?: string; until?: number }, commandId = 'tr') {
    return db.dispatch({ type: 'issue.triage', commandId, actor, input });
  }

  it('persists the triage flag and snooze timestamp across reload', () => {
    const db = workspace();
    incoming(db);
    expect(db.listIssues()[0]).toMatchObject({ triage: true, snoozedUntil: null });
    const file = db.file;
    db.close();
    const reopened = new PurlinDb(file);
    dbs.push(reopened);
    expect(reopened.listIssues()[0]).toMatchObject({ triage: true, snoozedUntil: null });
  });

  it('accept clears triage and records a full-issue outbox op', () => {
    const db = workspace();
    const issue = incoming(db);
    const before = db.pendingOps().length;
    const accepted = triage(db, { id: issue.id, action: 'accept' });
    expect(accepted.ok).toBe(true);
    const updated = db.listIssues()[0]!;
    expect(updated).toMatchObject({ triage: false, snoozedUntil: null });
    expect(updated.version).toBe(2);
    const op = db.pendingOps().slice(before)[0]!;
    expect(op).toMatchObject({ entity_type: 'issue', entity_id: issue.id, kind: 'issue.triage' });
    expect(JSON.parse(op.payload_json)).toMatchObject({ id: issue.id, title: 'Incoming report', triage: false, snoozedUntil: null });
  });

  it('decline moves the issue to the canceled state without changing the states schema', () => {
    const db = workspace();
    const issue = incoming(db);
    const canceled = db.getMeta()!.states.find((state) => state.category === 'canceled')!;
    expect(triage(db, { id: issue.id, action: 'decline' }).ok).toBe(true);
    expect(db.listIssues()[0]).toMatchObject({ stateId: canceled.id, triage: false, snoozedUntil: null });
  });

  it('snooze keeps triage and defaults to seven days, or honors an explicit timestamp', () => {
    const db = workspace();
    const issue = incoming(db);
    const before = Date.now();
    expect(triage(db, { id: issue.id, action: 'snooze' }).ok).toBe(true);
    const snoozed = db.listIssues()[0]!;
    expect(snoozed.triage).toBe(true);
    expect(snoozed.snoozedUntil).toBeGreaterThanOrEqual(before + sevenDays);
    expect(snoozed.snoozedUntil).toBeLessThanOrEqual(Date.now() + sevenDays);

    const second = incoming(db, 'Explicit snooze');
    expect(triage(db, { id: second.id, action: 'snooze', until: 123456 }, 'tr2').ok).toBe(true);
    expect(db.listIssues().find((row) => row.id === second.id)?.snoozedUntil).toBe(123456);
  });

  it('duplicate clears triage and links to the canonical issue', () => {
    const db = workspace();
    const canonical = incoming(db, 'Canonical');
    const duplicate = incoming(db, 'Duplicate');
    expect(triage(db, { id: duplicate.id, action: 'duplicate', targetId: canonical.id }, 'tr3').ok).toBe(true);
    expect(db.listIssues().find((row) => row.id === duplicate.id)).toMatchObject({ triage: false, snoozedUntil: null });
    expect(db.listRelations()).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceId: duplicate.id, targetId: canonical.id, type: 'duplicates' }),
    ]));
  });

  it('returns typed errors before the transaction for bad ids, actions and duplicate targets', () => {
    const db = workspace();
    const issue = incoming(db);
    const before = db.pendingOps().length;
    const missing = triage(db, { id: 'missing', action: 'accept' }, 'tr4');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toMatchObject({ code: 'NOT_FOUND', field: 'id' });
    const badAction = triage(db, { id: issue.id, action: 'nope' as never }, 'tr5');
    expect(badAction.ok).toBe(false);
    if (!badAction.ok) expect(badAction.error.code).toBe('INVALID_ACTION');
    const self = triage(db, { id: issue.id, action: 'duplicate', targetId: issue.id }, 'tr6');
    expect(self.ok).toBe(false);
    if (!self.ok) expect(self.error.code).toBe('INVALID_TARGET');
    const badTarget = triage(db, { id: issue.id, action: 'duplicate', targetId: 'missing' }, 'tr7');
    expect(badTarget.ok).toBe(false);
    expect(db.pendingOps()).toHaveLength(before);
    expect(db.listIssues()[0]!.triage).toBe(true);
  });

  it('converges triage state on a second replica', () => {
    const a = workspace();
    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-triage-replica-'));
    dirs.push(dirB);
    const b = PurlinDb.createWorkspace(dirB, 'Replica B', actor);
    dbs.push(b);
    const issue = incoming(a, 'Shared triage');
    for (const op of a.pendingOps()) b.applyRemoteOp({ ...op, hub_seq: 0 });
    expect(b.listIssues().find((row) => row.id === issue.id)).toMatchObject({ triage: true, snoozedUntil: null });

    triage(a, { id: issue.id, action: 'snooze', until: 123456 }, 'tr8');
    triage(a, { id: issue.id, action: 'accept' }, 'tr9');
    for (const op of a.pendingOps()) b.applyRemoteOp({ ...op, hub_seq: 0 });
    expect(b.listIssues().find((row) => row.id === issue.id)).toMatchObject({ triage: false, snoozedUntil: null });
  });
});

describe('single-row lookups', () => {
  it('finds an issue by id or identifier without scanning the whole table', () => {
    const db = workspace();
    db.dispatch({ type: 'issue.create', commandId: 'lookup1', actor: { type: 'user', id: 'local' }, input: { title: 'Lookup' } });
    const issue = db.listIssues()[0]!;
    expect(db.findIssueByRef(issue.id)?.id).toBe(issue.id);
    expect(db.findIssueByRef(issue.identifier)?.id).toBe(issue.id);
    expect(db.findIssueByRef('PUR-999')).toBeNull();
  });
});

describe('proposal digests', () => {
  const actor = { type: 'user' as const, id: 'local' };
  const input = {
    kind: 'cycle_digest' as const, scheduleKey: 'cycle-digest',
    windowStart: 1000, windowEnd: 2000, bodyMd: '# cycle_digest\n\n- 2 completed issues',
  };

  it('creates one digest per schedule window and resolves it by human action', () => {
    const db = workspace();
    const created = db.dispatch({ type: 'digest.create', commandId: 'd1', actor, input });
    expect(created.ok).toBe(true);
    const digest = created.ok ? created.value as { id: string; status: string } : null;
    if (!digest) throw new Error('digest not created');
    expect(digest).toMatchObject({ status: 'pending' });
    expect(db.listDigests()).toHaveLength(1);
    expect(db.lastDigestRun('cycle-digest')).toBe(1000);

    expect(db.dispatch({ type: 'digest.create', commandId: 'd2', actor, input }).ok).toBe(true);
    expect(db.listDigests()).toHaveLength(1);

    const resolved = db.dispatch({
      type: 'digest.resolve', commandId: 'd3', actor,
      input: { id: digest.id, status: 'accepted' },
    });
    expect(resolved.ok).toBe(true);
    expect(db.listDigests()[0]).toMatchObject({ status: 'accepted', resolvedAt: expect.any(Number) });
    expect(db.pendingOps().some((op) => op.kind === 'digest.create' || op.kind === 'digest.resolve')).toBe(true);
  });

  it('emits outbox ops even when the scheduler calls DB methods directly', () => {
    const db = workspace();
    const before = db.pendingOps().length;
    const digest = db.createDigest(input);
    db.resolveDigest(digest.id, 'accepted');
    const kinds = db.pendingOps().slice(before).map((op) => op.kind);
    expect(kinds).toEqual(expect.arrayContaining(['digest.create', 'digest.resolve']));
  });

  it('rejects invalid digest dates and unknown resolutions, and converges to a replica', () => {
    const a = workspace();
    expect(a.dispatch({ type: 'digest.create', commandId: 'd4', actor, input: { ...input, windowStart: 2000 } }).ok).toBe(false);
    expect(a.dispatch({ type: 'digest.resolve', commandId: 'd5', actor, input: { id: 'missing', status: 'accepted' } }).ok).toBe(false);
    const created = a.dispatch({ type: 'digest.create', commandId: 'd6', actor, input });
    const id = created.ok ? (created.value as { id: string }).id : '';
    a.dispatch({ type: 'digest.resolve', commandId: 'd7', actor, input: { id, status: 'dismissed' } });

    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'purlin-digest-replica-'));
    dirs.push(dirB);
    const b = PurlinDb.createWorkspace(dirB, 'Replica B', actor);
    dbs.push(b);
    for (const op of a.pendingOps()) {
      b.applyRemoteOp({ ...op, hub_seq: 0 });
    }
    expect(b.listDigests()[0]).toMatchObject({ id, status: 'dismissed', scheduleKey: 'cycle-digest' });
  });
});

describe('schema migration ledger', () => {
  it('adds triage columns in a checksummed, idempotent schema step 8', () => {
    const db = workspace();
    const health = db.schemaHealth();
    const step = health.records.find((record) => record.version === 8);
    expect(step).toMatchObject({ name: 'triage-intake' });
    expect(step?.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(health.userVersion).toBe(health.records.at(-1)?.version);
    const file = db.file;
    db.close();
    const reopened = new PurlinDb(file);
    dbs.push(reopened);
    expect(reopened.schemaHealth().records.filter((record) => record.version === 8)).toHaveLength(1);
    expect(reopened.schemaHealth().mismatches).toEqual([]);
  });
  it('records ordered checksummed migrations on a fresh workspace', () => {
    const db = workspace();
    const health = db.schemaHealth();
    expect(health.mismatches).toEqual([]);
    expect(health.records.length).toBeGreaterThanOrEqual(6);
    expect(health.records.map((record) => record.version)).toEqual(
      [...health.records.map((record) => record.version)].sort((a, b) => a - b),
    );
    for (const record of health.records) {
      expect(record.checksum).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(health.userVersion).toBe(health.records.at(-1)?.version);
  });

  it('does not duplicate records when an existing workspace is reopened', () => {
    const db = workspace();
    const before = db.schemaHealth().records;
    db.close();
    const reopened = new PurlinDb(db.file);
    dbs.push(reopened);
    expect(reopened.schemaHealth().records).toEqual(before);
    expect(reopened.schemaHealth().mismatches).toEqual([]);
  });

  it('heals a legacy database by recording migrations without rewriting data', () => {
    const db = workspace();
    db.dispatch({ type: 'issue.create', commandId: 'm1', actor: { type: 'user', id: 'local' }, input: { title: 'Keep me' } });
    const issue = db.listIssues()[0]!;
    db.forgetSchemaLedger();
    expect(db.schemaHealth().records.map((record) => record.version)).toEqual([1]);
    db.close();

    const reopened = new PurlinDb(db.file);
    dbs.push(reopened);
    const health = reopened.schemaHealth();
    expect(health.mismatches).toEqual([]);
    expect(health.records.length).toBeGreaterThanOrEqual(6);
    expect(reopened.listIssues()[0]?.title).toBe('Keep me');
    expect(reopened.listIssues()[0]?.id).toBe(issue.id);
  });
});

describe('presentations', () => {
  it('saves and reloads a slide deck for a board', () => {
    const db = workspace();
    const slides = [
      { title: 'Problem', bullets: ['Context loss', 'Duplicate work'] },
      { title: 'Plan', bullets: ['One shared plan'], note: 'Mention handoffs' },
    ];
    db.savePresentation('board-1', 'Demo deck', slides);
    const deck = db.getPresentation('board-1');
    expect(deck?.title).toBe('Demo deck');
    expect(deck?.slides).toEqual(slides);
    db.savePresentation('board-1', 'Demo deck v2', slides.slice(0, 1));
    expect(db.getPresentation('board-1')?.slides).toHaveLength(1);
    expect(db.getPresentation('missing')).toBeNull();
  });
});

describe('remote applier adapter map (D-001)', () => {
  const remoteEntityTypes = [
    'issue', 'decision', 'whiteboard', 'document', 'poll', 'poll_vote', 'review',
    'meeting', 'approval', 'comment', 'claim', 'handoff', 'frame_comment', 'cycle',
    'digest', 'agent_activity', 'agent_plan', 'agent_memory', 'guidance_doc', 'loop_recipe',
  ] as const;

  it('keeps one internal applier per handled entity type', () => {
    const db = workspace();
    const appliers = (db as unknown as { remoteAppliers?: Record<string, unknown> }).remoteAppliers;
    expect(appliers).toBeDefined();
    expect(Object.keys(appliers!).sort()).toEqual([...remoteEntityTypes].sort());
    for (const type of remoteEntityTypes) expect(typeof appliers![type]).toBe('function');
  });

  it('round-trips every handled entity type to a fresh replica', () => {
    const a = workspace();
    const local = { type: 'user' as const, id: 'local' };
    const agent = { type: 'agent' as const, id: 'codex', sessionId: 'ses_matrix' };
    const send = (command: Command) => expect(a.dispatch(command).ok).toBe(true);

    const created = a.dispatch({
      type: 'issue.create', commandId: 'mx-issue', actor: local, input: { title: 'Matrix issue' },
    });
    if (!created.ok || !created.value) throw new Error('issue setup failed');
    const issue = created.value as { id: string };
    const boardId = 'board-matrix';

    send({ type: 'board.save', commandId: 'mx-board', actor: local, input: { id: boardId, title: 'Matrix board', sceneJson: '[]' } });
    send({ type: 'decision.log', commandId: 'mx-decision', actor: local, input: {
      title: 'Matrix decision', contextMd: 'Context', decisionMd: 'Decision', alternatives: [],
    } });
    send({ type: 'doc.create', commandId: 'mx-doc', actor: local, input: { title: 'Matrix doc', bodyMd: 'Body' } });
    send({ type: 'comment.add', commandId: 'mx-comment', actor: local, input: { issueId: issue.id, body: 'Matrix comment' } });
    send({ type: 'issue.claim', commandId: 'mx-claim', actor: agent, input: {
      issueId: issue.id, agentId: agent.id, sessionId: agent.sessionId,
    } });
    send({ type: 'issue.handoff', commandId: 'mx-handoff', actor: agent, input: {
      issueId: issue.id, tried: 'A', failed: 'B', next: 'C', openQuestions: 'D',
    } });
    send({ type: 'comment.frame', commandId: 'mx-frame', actor: local, input: {
      boardId, frameId: 'frame-1', body: 'Matrix frame comment',
    } });
    send({ type: 'cycle.create', commandId: 'mx-cycle', actor: local, input: {
      name: 'Matrix cycle', startsAt: 1000, endsAt: 2000,
    } });
    send({ type: 'digest.create', commandId: 'mx-digest', actor: local, input: {
      kind: 'cycle_digest', scheduleKey: 'matrix', windowStart: 1000, windowEnd: 2000, bodyMd: 'Matrix digest',
    } });
    send({ type: 'digest.resolve', commandId: 'mx-digest-resolve', actor: local, input: {
      id: a.listDigests()[0]!.id, status: 'accepted',
    } });
    send({ type: 'poll.create', commandId: 'mx-poll', actor: local, input: { title: 'Matrix poll', options: ['A', 'B'] } });
    send({ type: 'poll.vote', commandId: 'mx-vote', actor: agent, input: {
      pollId: a.listPolls()[0]!.id, optionIndex: 0,
    } });
    send({ type: 'review.request', commandId: 'mx-review', actor: local, input: {
      issueId: issue.id, reviewerId: 'ada',
    } });
    send({ type: 'meeting.create', commandId: 'mx-meeting', actor: local, input: {
      title: 'Matrix meeting', startsAt: 1000, endsAt: 2000,
    } });
    const approvalId = a.createApproval(issue.id, agent.id, { title: 'Matrix patch' });
    send({ type: 'approval.decide', commandId: 'mx-approval', actor: local, input: {
      id: approvalId, decision: 'approve',
    } });
    send({ type: 'agent.activity', commandId: 'mx-activity', actor: agent, input: {
      issueId: issue.id, kind: 'thought', bodyMd: 'Matrix thought',
    } });
    send({ type: 'agent.plan', commandId: 'mx-plan', actor: agent, input: {
      issueId: issue.id, steps: ['First', 'Second'], replace: true,
    } });
    send({ type: 'memory.propose', commandId: 'mx-memory', actor: agent, input: {
      key: 'Matrix policy', valueMd: 'Remember this', sourceRef: 'PUR-1',
    } });
    send({ type: 'guidance.save', commandId: 'mx-guidance', actor: local, input: { bodyMd: 'Matrix guidance' } });
    const rules = [{ key: 'matrix', kind: 'triage_reminder', intervalMs: 3_600_000 }] as RecipeSaveInput['rules'];
    const recipe = a.saveRecipe({ name: 'Matrix recipe', rules }, local.id);
    send({ type: 'recipe.activate', commandId: 'mx-recipe-activate', actor: local, input: { id: recipe.id } });

    const ops = a.pendingOps();
    expect(new Set(ops.map((op) => op.entity_type))).toEqual(new Set(remoteEntityTypes));
    const b = workspace();
    // Paired replicas share one workspace identity; align the fresh test replica
    // with the source so workspace-scoped inserts satisfy their FKs.
    const aMeta = a.getMeta()!;
    const bMeta = b.getMeta()!;
    const raw = new DatabaseSync(b.file);
    raw.exec('PRAGMA foreign_keys = OFF');
    raw.prepare('UPDATE workspaces SET id = ? WHERE id = ?').run(aMeta.id, bMeta.id);
    raw.prepare('UPDATE teams SET workspace_id = ? WHERE workspace_id = ?').run(aMeta.id, bMeta.id);
    raw.prepare('UPDATE states SET team_id = ? WHERE team_id = ?').run(aMeta.team.id, bMeta.team.id);
    raw.prepare('UPDATE workspace_members SET workspace_id = ? WHERE workspace_id = ?').run(aMeta.id, bMeta.id);
    raw.prepare('UPDATE devices SET workspace_id = ? WHERE workspace_id = ?').run(aMeta.id, bMeta.id);
    raw.close();
    ops.forEach((op, index) => {
      expect(b.applyRemoteOp({ ...op, hub_seq: index + 1 })).toEqual({ applied: true, conflict: false });
    });

    const rows: Record<string, boolean> = {
      issue: b.listIssues().length > 0,
      decision: b.listDecisions().length > 0,
      whiteboard: b.listBoards().length > 0,
      document: b.listDocs().length > 0,
      poll: b.listPolls().length > 0,
      poll_vote: b.listVotes().length > 0,
      review: b.listReviews().length > 0,
      meeting: b.listMeetings().length > 0,
      approval: b.listApprovalHistory().length > 0,
      comment: b.getComments(issue.id).length > 0,
      claim: b.listClaims().length > 0,
      handoff: b.getHandoff(issue.id) !== null,
      frame_comment: b.listFrameComments(boardId).length > 0,
      cycle: b.listCycles().length > 0,
      digest: b.listDigests().length > 0,
      agent_activity: b.listAgentActivities(issue.id).length > 0,
      agent_plan: b.getPlan(issue.id, agent.id).length > 0,
      agent_memory: b.listMemories().length > 0,
      guidance_doc: b.getGuidance() !== null,
      loop_recipe: b.listRecipes().length > 0,
    };
    for (const [type, present] of Object.entries(rows)) expect(present, `${type} row`).toBe(true);
  });

  it('logs an unknown entity type without writing a row and still dedupes it', () => {
    const db = workspace();
    const op = {
      op_id: 'unknown-entity-type', hlc: serializeHlc(nowHlc('hub')),
      entity_type: 'not_a_table', entity_id: 'x', kind: 'unknown',
      payload_json: JSON.stringify({ id: 'x', title: 'Should not be written' }),
      schema_ver: 1, hub_seq: 1,
    };
    expect(db.applyRemoteOp(op)).toEqual({ applied: true, conflict: false });
    expect(db.listIssues()).toHaveLength(0);
    expect(db.applyRemoteOp(op)).toEqual({ applied: false, conflict: false });
  });
});

describe('internal command adapter map (D-002)', () => {
  const commandTypes = [
    'issue.create', 'issue.update', 'decision.log', 'board.save', 'doc.create',
    'comment.add', 'issue.triage', 'issue.claim', 'issue.heartbeat', 'issue.release',
    'issue.handoff', 'comment.frame', 'approval.decide', 'approval.revert',
    'cycle.create', 'cycle.update', 'digest.create', 'digest.resolve', 'poll.create',
    'poll.vote', 'review.request', 'review.decide', 'meeting.create', 'meeting.note',
    'agent.activity', 'agent.activity.resolve', 'agent.plan', 'memory.propose', 'memory.decide', 'guidance.save',
    'recipe.save', 'recipe.activate',
  ] as const satisfies readonly Command['type'][];

  it('keeps one internal applier per command type', () => {
    const db = workspace();
    const appliers = (db as unknown as { commandAppliers?: Record<string, unknown> }).commandAppliers;
    expect(appliers).toBeDefined();
    expect(Object.keys(appliers!).sort()).toEqual([...commandTypes].sort());
    for (const type of commandTypes) expect(typeof appliers![type]).toBe('function');
  });

  it('dispatches every command type with an outbox op and a queryable row', () => {
    const db = workspace();
    const local = { type: 'user' as const, id: 'local' };
    const agent = { type: 'agent' as const, id: 'codex', sessionId: 'matrix-d002' };
    let opsSeen = db.pendingOps().length;

    function send(command: Command, queryable: () => boolean): void {
      const result = db.dispatch(command);
      expect(result.ok, `${command.type} dispatch`).toBe(true);
      const freshOps = db.pendingOps().slice(opsSeen);
      expect(freshOps.some((op) => op.kind === command.type), `${command.type} outbox op`).toBe(true);
      expect(queryable(), `${command.type} row`).toBe(true);
      opsSeen = db.pendingOps().length;
    }
    function idOf(result: ReturnType<PurlinDb['dispatch']>): string {
      if (!result.ok || !result.value || typeof result.value !== 'object' || !('id' in result.value)) {
        throw new Error('setup dispatch failed');
      }
      return String(result.value.id);
    }

    send({ type: 'issue.create', commandId: 'd2-issue', actor: local, input: { title: 'Matrix issue' } },
      () => db.listIssues().some((issue) => issue.title === 'Matrix issue'));
    const issueId = db.listIssues()[0]!.id;

    // Setup for commands that mutate an existing row; kept outside the matrix.
    const triageSetup = db.dispatch({ type: 'issue.create', commandId: 'd2-triage-setup', actor: local,
      input: { title: 'Triage me', triage: true } });
    const triageId = idOf(triageSetup);
    const approvalId = db.createApproval(issueId, agent.id, { title: 'Approved title' });
    opsSeen = db.pendingOps().length;

    send({ type: 'issue.update', commandId: 'd2-update', actor: local,
      input: { id: issueId, title: 'Matrix issue updated', expectedVersion: 1 } },
      () => db.listIssues().some((issue) => issue.id === issueId && issue.title === 'Matrix issue updated'));
    send({ type: 'decision.log', commandId: 'd2-decision', actor: local,
      input: { title: 'Matrix decision', contextMd: 'Context', decisionMd: 'Decision', alternatives: [] } },
      () => db.listDecisions().length === 1);
    send({ type: 'board.save', commandId: 'd2-board', actor: local,
      input: { id: 'board-d002', title: 'Matrix board', sceneJson: '[]' } },
      () => db.listBoards().some((board) => board.id === 'board-d002'));
    send({ type: 'doc.create', commandId: 'd2-doc', actor: local, input: { title: 'Matrix doc' } },
      () => db.listDocs().length === 1);
    send({ type: 'comment.add', commandId: 'd2-comment', actor: local,
      input: { issueId, body: 'Matrix comment' } },
      () => db.getComments(issueId).length === 1);
    send({ type: 'issue.triage', commandId: 'd2-triage', actor: local,
      input: { id: triageId, action: 'accept' } },
      () => db.listIssues().some((issue) => issue.id === triageId && issue.triage === false));
    send({ type: 'issue.claim', commandId: 'd2-claim', actor: agent,
      input: { issueId, agentId: agent.id, sessionId: agent.sessionId } },
      () => db.listClaims().some((claim) => claim.issueId === issueId));
    send({ type: 'issue.heartbeat', commandId: 'd2-heartbeat', actor: agent,
      input: { issueId, agentId: agent.id, sessionId: agent.sessionId } },
      () => db.listPresence().some((presence) => presence.agentId === agent.id && presence.lastMessage === 'heartbeat'));
    send({ type: 'issue.release', commandId: 'd2-release', actor: agent,
      input: { issueId, agentId: agent.id, sessionId: agent.sessionId } },
      () => !db.listClaims().some((claim) => claim.issueId === issueId));
    send({ type: 'issue.handoff', commandId: 'd2-handoff', actor: agent,
      input: { issueId, tried: 'A', failed: 'B', next: 'C', openQuestions: 'D' } },
      () => db.getHandoff(issueId) !== null);
    send({ type: 'comment.frame', commandId: 'd2-frame', actor: local,
      input: { boardId: 'board-d002', frameId: 'frame-1', body: 'Matrix frame comment' } },
      () => db.listFrameComments('board-d002').length === 1);
    send({ type: 'approval.decide', commandId: 'd2-approve', actor: local,
      input: { id: approvalId, decision: 'approve' } },
      () => db.listApprovalHistory().some((entry) => entry.id === approvalId && entry.status === 'approved'));
    send({ type: 'approval.revert', commandId: 'd2-revert', actor: local, input: { id: approvalId } },
      () => db.listApprovalHistory().some((entry) => entry.id === approvalId && entry.revertedAt !== null));
    send({ type: 'cycle.create', commandId: 'd2-cycle', actor: local,
      input: { name: 'Matrix cycle', startsAt: 1000, endsAt: 2000 } },
      () => db.listCycles().length === 1);
    send({ type: 'cycle.update', commandId: 'd2-cycle-update', actor: local,
      input: { id: db.listCycles()[0]!.id, status: 'active' } },
      () => db.listCycles().some((cycle) => cycle.status === 'active'));
    send({ type: 'digest.create', commandId: 'd2-digest', actor: local,
      input: { kind: 'cycle_digest', scheduleKey: 'd002', windowStart: 1000, windowEnd: 2000, bodyMd: 'Matrix digest' } },
      () => db.listDigests().length === 1);
    send({ type: 'digest.resolve', commandId: 'd2-digest-resolve', actor: local,
      input: { id: db.listDigests()[0]!.id, status: 'accepted' } },
      () => db.listDigests().some((digest) => digest.status === 'accepted'));
    send({ type: 'poll.create', commandId: 'd2-poll', actor: local,
      input: { title: 'Matrix poll', options: ['A', 'B'] } },
      () => db.listPolls().length === 1);
    send({ type: 'poll.vote', commandId: 'd2-vote', actor: local,
      input: { pollId: db.listPolls()[0]!.id, optionIndex: 1 } },
      () => db.listVotes().length === 1);
    send({ type: 'review.request', commandId: 'd2-review', actor: local,
      input: { issueId, reviewerId: 'ada' } },
      () => db.listReviews().length === 1);
    send({ type: 'review.decide', commandId: 'd2-review-decide', actor: local,
      input: { id: db.listReviews()[0]!.id, decision: 'approve' } },
      () => db.listReviews().some((review) => review.status === 'approved'));
    send({ type: 'meeting.create', commandId: 'd2-meeting', actor: local,
      input: { title: 'Matrix meeting', startsAt: 1000, endsAt: 2000 } },
      () => db.listMeetings().length === 1);
    send({ type: 'meeting.note', commandId: 'd2-meeting-note', actor: local,
      input: { id: db.listMeetings()[0]!.id, notes: 'Agreed' } },
      () => db.listMeetings().some((meeting) => meeting.notes === 'Agreed'));
    send({ type: 'agent.activity', commandId: 'd2-activity', actor: agent,
      input: { issueId, kind: 'thought', bodyMd: 'Matrix thought' } },
      () => db.listAgentActivities(issueId).length === 1);
    send({ type: 'agent.activity', commandId: 'd2-elicitation', actor: agent,
      input: { issueId, kind: 'elicitation', bodyMd: 'Matrix question' } },
      () => db.listPendingElicitations().length === 1);
    send({ type: 'agent.activity.resolve', commandId: 'd2-activity-resolve', actor: local,
      input: { id: db.listPendingElicitations()[0]!.id, response: 'Matrix answer' } },
      () => db.listPendingElicitations().length === 0);
    send({ type: 'agent.plan', commandId: 'd2-plan', actor: agent,
      input: { issueId, steps: ['First', 'Second'], replace: true } },
      () => db.getPlan(issueId, agent.id).length === 2);
    send({ type: 'memory.propose', commandId: 'd2-memory', actor: agent,
      input: { key: 'Matrix policy', valueMd: 'Remember this', sourceRef: 'PUR-1' } },
      () => db.listMemories().length === 1);
    send({ type: 'memory.decide', commandId: 'd2-memory-decide', actor: local,
      input: { id: db.listMemories()[0]!.id, decision: 'accept' } },
      () => db.listMemories().some((memory) => memory.status === 'active'));
    send({ type: 'guidance.save', commandId: 'd2-guidance', actor: local, input: { bodyMd: 'Matrix guidance' } },
      () => db.getGuidance() !== null);
    send({ type: 'recipe.save', commandId: 'd2-recipe', actor: local,
      input: { name: 'Matrix recipe', rules: [{ key: 'matrix', kind: 'triage_reminder', intervalMs: 3_600_000 }] } },
      () => db.listRecipes().length === 1);
    send({ type: 'recipe.activate', commandId: 'd2-recipe-activate', actor: local,
      input: { id: db.listRecipes()[0]!.id } },
      () => db.listRecipes().some((recipe) => recipe.status === 'active'));
  });
});

describe('team trust: workspace-scoped membership and attribution', () => {
  function addMember(db: PurlinDb, userId: string, workspaceId: string): void {
    const raw = new DatabaseSync(db.file);
    try {
      const now = Date.now();
      raw.prepare('INSERT OR IGNORE INTO workspaces(id,name,slug,created_at) VALUES (?,?,?,?)')
        .run(workspaceId, workspaceId, workspaceId, now);
      raw.prepare('INSERT OR IGNORE INTO users(id,display_name,is_local,created_at) VALUES (?,?,0,?)')
        .run(userId, userId, now);
      raw.prepare('INSERT INTO workspace_members(workspace_id,user_id,role,joined_at) VALUES (?,?,\'member\',?)')
        .run(workspaceId, userId, now);
    } finally {
      raw.close();
    }
  }

  it('lists only members of the requested workspace and keeps the Member shape', () => {
    const db = workspace();
    const current = db.getMeta()!.id;
    addMember(db, 'ada', current);
    addMember(db, 'outsider', 'ws-other');

    expect(db.listMembers()).toEqual([
      { id: 'local', displayName: 'You', email: null, role: 'owner', isLocal: true },
      { id: 'ada', displayName: 'ada', email: null, role: 'member', isLocal: false },
    ]);
    expect(db.listMembers(current)).toEqual(db.listMembers());
    expect(db.listMembers('ws-other')).toEqual([
      { id: 'outsider', displayName: 'outsider', email: null, role: 'member', isLocal: false },
    ]);
    expect(db.listMembers('missing')).toEqual([]);
  });

  it('preserves a named teammate id and never attributes to another workspace member', () => {
    const db = workspace();
    const meta = db.getMeta()!;
    addMember(db, 'ada', meta.id);
    addMember(db, 'outsider', 'ws-other');

    const created = db.dispatch({
      type: 'issue.create', commandId: 'trust-1', actor: { type: 'user', id: 'ada' },
      input: { title: 'From Ada' },
    });
    expect(created.ok).toBe(true);
    expect(db.listIssues().find((issue) => issue.title === 'From Ada')?.creatorId).toBe('ada');

    const remote = (entityId: string, creatorId: string) => db.applyRemoteOp({
      op_id: `trust-${creatorId}`, hlc: serializeHlc(nowHlc('hub')),
      entity_type: 'issue', entity_id: entityId, kind: 'issue.create',
      payload_json: JSON.stringify({
        title: `From ${creatorId}`, creatorId, identifier: `PUR-${entityId}`,
        number: 90, workspaceId: meta.id, teamId: meta.team.id,
      }),
      schema_ver: 1, hub_seq: 1,
    });

    expect(remote('trust-remote-ada', 'ada').applied).toBe(true);
    expect(db.listIssues().find((issue) => issue.title === 'From ada')?.creatorId).toBe('ada');
    // 'outsider' exists as a user but belongs only to a different workspace.
    expect(remote('trust-remote-outsider', 'outsider').applied).toBe(true);
    expect(db.listIssues().find((issue) => issue.title === 'From outsider')?.creatorId).toBe('local');
    // The hub remote path still maps to the first member of this workspace.
    expect(remote('trust-remote-hub', 'hub').applied).toBe(true);
    expect(db.listIssues().find((issue) => issue.title === 'From hub')?.creatorId).toBe('local');
  });
});

describe('remote applier completeness derived from recordOp', () => {
  it('has an applier for every entity type this app can emit', () => {
    const source = fs.readFileSync(new URL('./db.ts', import.meta.url), 'utf8');
    const emitted = new Set<string>();
    for (const match of source.matchAll(/recordOp\([^,]+,\s*'([a-z_]+)'/g)) emitted.add(match[1]!);
    // Guards against a regex or source regression silently passing an empty set.
    expect(emitted.size).toBeGreaterThanOrEqual(20);

    // No documented exceptions: every emitted entity type has a domain applier,
    // otherwise a remote op would be marked applied without writing a row.
    const documentedExceptions: Record<string, string> = {};

    const db = workspace();
    const appliers = (db as unknown as { remoteAppliers?: Record<string, unknown> }).remoteAppliers!;
    expect(appliers).toBeDefined();
    const missing = [...emitted].filter((type) =>
      typeof appliers[type] !== 'function' && !(type in documentedExceptions));
    expect(missing).toEqual([]);
    for (const type of Object.keys(documentedExceptions)) {
      expect(emitted.has(type), `${type} is not emitted by recordOp`).toBe(true);
      expect(typeof appliers[type]).not.toBe('function');
    }
  });
});
