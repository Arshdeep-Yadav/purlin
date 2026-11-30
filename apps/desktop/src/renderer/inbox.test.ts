import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Claim, Digest, Review } from '@purlin/core';
import type { Approval, Conflict, Presence } from '../shared';
import { buildInbox, inboxTargetSelector, STALE_CLAIM_MS, type InboxItem } from './inbox';

const now = 1_800_000_000_000;

const approval = (id: string): Approval => ({
  id, issueId: `issue-${id}`, actorId: 'codex', patchJson: '{"title":"x"}', createdAt: now,
});
const conflict = (id: string): Conflict => ({
  id, entityType: 'issue', entityId: `issue-${id}`, field: 'title',
  localValue: 'a', remoteValue: 'b', createdAt: now,
});
const agent = (agentId: string, state: Presence['state'], stale = false): Presence => ({
  agentId, name: agentId, state, issueId: `issue-${agentId}`, lastMessage: 'working',
  updatedAt: now, stale, icon: 'fi-e',
});
const claim = (issueId: string, agentId: string, heartbeatAt: number): Claim => ({
  issueId, agentId, sessionId: 's1', claimedAt: heartbeatAt, heartbeatAt,
});
const review = (id: string, status: Review['status']): Review => ({
  id, issueId: `issue-${id}`, requestedBy: 'ada', reviewerId: 'you', status,
  note: 'Please check', createdAt: now, updatedAt: now,
});
const digest = (id: string, status: Digest['status'] = 'pending'): Digest => ({
  id, workspaceId: 'ws', kind: 'cycle_digest', scheduleKey: 'cycle-digest',
  windowStart: now - 1000, windowEnd: now, bodyMd: '# cycle_digest\n\n- 2 completed issues',
  proposalJson: '[]', status, createdAt: now, resolvedAt: null,
});

describe('actionable inbox', () => {
  it('ranks human gates and stalls above conflicts and stale claims', () => {
    const items = buildInbox({
      approvals: [approval('a1')],
      conflicts: [conflict('c1')],
      presence: [agent('codex', 'blocked')],
      claims: [claim('issue-old', 'claude', now - STALE_CLAIM_MS - 1)],
      reviews: [review('r1', 'requested')],
      now,
    });
    expect(items.map((item) => item.kind)).toEqual([
      'approval', 'blocked_agent', 'review', 'conflict', 'stalled_claim',
    ]);
    expect(items[0]).toMatchObject({ id: 'approval:a1', view: 'queue', issueId: 'issue-a1' });
    expect(items[2]).toMatchObject({ issueId: 'issue-r1', view: 'issues' });
  });

  it('excludes routine activity, healthy agents, fresh claims and closed reviews', () => {
    const items = buildInbox({
      approvals: [],
      conflicts: [],
      presence: [agent('a', 'working'), agent('b', 'idle'), agent('c', 'done'), agent('d', 'blocked', true)],
      claims: [claim('issue-fresh', 'codex', now - STALE_CLAIM_MS)],
      reviews: [review('r1', 'approved'), review('r2', 'changes')],
      now,
    });
    expect(items).toEqual([]);
  });

  it('is deterministic regardless of input order', () => {
    const base = {
      approvals: [approval('a2'), approval('a1')],
      conflicts: [conflict('c2'), conflict('c1')],
      presence: [agent('z', 'blocked'), agent('y', 'blocked')],
      claims: [],
      reviews: [],
      now,
    };
    const forward = buildInbox(base).map((item) => item.id);
    const reversed = buildInbox({
      ...base,
      approvals: [...base.approvals].reverse(),
      conflicts: [...base.conflicts].reverse(),
      presence: [...base.presence].reverse(),
    }).map((item) => item.id);
    expect(forward).toEqual(reversed);
    expect(new Set(forward).size).toBe(forward.length);
  });

  it('surfaces only pending digests between reviews and conflicts', () => {
    const items = buildInbox({
      approvals: [],
      conflicts: [conflict('c1')],
      presence: [],
      claims: [],
      reviews: [review('r1', 'requested')],
      digests: [digest('d1'), digest('d2', 'accepted')],
      now,
    });
    expect(items.map((item) => item.kind)).toEqual(['review', 'digest', 'conflict']);
    expect(items[1]).toMatchObject({ id: 'digest:d1', view: 'queue', issueId: null });
    expect(items[1]!.urgency).toBeGreaterThan(items[0]!.urgency);
    expect(items[1]!.urgency).toBeLessThan(items[2]!.urgency);
  });
});

describe('inbox open target', () => {
  const item = (id: string, kind: InboxItem['kind'], issueId: string | null = null): InboxItem => ({
    id, kind, urgency: 0, title: 'x', detail: 'y', issueId, view: kind === 'review' ? 'issues' : 'queue',
  });

  it('maps gate rows to their stable queue hooks', () => {
    expect(inboxTargetSelector(item('approval:a1', 'approval'))).toBe('approval-a1');
    expect(inboxTargetSelector(item('conflict:c1', 'conflict'))).toBe('conflict-c1');
    expect(inboxTargetSelector(item('digest:d1', 'digest'))).toBe('digest-d1');
    expect(inboxTargetSelector(item('blocked:codex', 'blocked_agent'))).toBe('blocked-codex');
  });

  it('leaves review and stalled rows to the issue detail, and rejects malformed ids', () => {
    expect(inboxTargetSelector(item('review:r1', 'review', 'issue-r1'))).toBe(null);
    expect(inboxTargetSelector(item('stalled:i1:claude', 'stalled_claim', 'i1'))).toBe(null);
    expect(inboxTargetSelector(item('', 'approval'))).toBe(null);
    expect(inboxTargetSelector(null as unknown as InboxItem)).toBe(null);
  });
});

describe('mention review copy', () => {
  it('renders mentions as "X mentioned you" instead of review jargon', () => {
    const items = buildInbox({
      approvals: [], conflicts: [], presence: [], claims: [],
      reviews: [{ ...review('r1', 'requested'), note: 'Mentioned in a comment: @Ada please check' }],
      now,
    });
    expect(items[0]).toMatchObject({
      kind: 'review', title: 'ada mentioned you', detail: '@Ada please check', mention: true,
    });
  });

  it('keeps ordinary review requests unchanged', () => {
    const items = buildInbox({
      approvals: [], conflicts: [], presence: [], claims: [], reviews: [review('r1', 'requested')], now,
    });
    expect(items[0]).toMatchObject({
      title: 'Review requested by ada', detail: 'Please check', issueId: 'issue-r1',
    });
    expect(items[0]!.mention).toBe(false);
  });
});

describe('inbox and capture wiring', () => {
  it('focuses the mapped queue row and opens review issues from one handler', () => {
    const app = fs.readFileSync(path.resolve(import.meta.dirname, 'App.tsx'), 'utf8');
    expect(app).toContain('inboxTargetSelector(item)');
    expect(app).toContain('document.querySelector');
    expect(app).toContain('scrollIntoView');
    expect(app).toContain('.focus()');
    expect(app).toContain('>Reply</button>');
    expect(app).toMatch(/item\.mention === true[\s\S]{0,200}>Reply<\/button>/);
  });

  it('confirms a captured issue after run succeeds without changing failure notifications', () => {
    const app = fs.readFileSync(path.resolve(import.meta.dirname, 'App.tsx'), 'utf8');
    const capture = app.slice(app.indexOf('const createIssue'), app.indexOf('if (new URLSearchParams'));
    expect(capture).toContain('.then((created) => {');
    expect(capture).toContain('if (!created) {');
    expect(capture).toContain('clearDraft(created,');
    expect(capture).toContain('Issue ${issue.identifier} created');
    expect(capture).toContain('notify(');
  });
});

describe('decision queue digest wiring', () => {
  it('fetches digests and exposes human-only approve/dismiss actions', () => {
    const source = fs.readFileSync(path.resolve(import.meta.dirname, 'App.tsx'), 'utf8');
    expect(source).toContain('window.purlin.digests?.()');
    expect(source).toContain('data-purlin-id={`digest-approve-${digest.id}`}');
    expect(source).toContain("window.purlin.digestResolve(digest.id, 'accepted')");
    expect(source).toContain("window.purlin.digestResolve(digest.id, 'dismissed')");
    expect(source).not.toContain("digestResolve(digest.id, 'expired')");
  });
});
