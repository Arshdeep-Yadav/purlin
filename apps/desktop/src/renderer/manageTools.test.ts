import { describe, expect, it } from 'vitest';
import { assertBounds, MANAGE_TOOLS, planLocalAction, planToolAction, requiresSecondConfirm, TRUST_TIERS } from './manageTools.js';
import type { Issue } from '@purlin/core';
import type { Member } from '../shared.js';

const issues = [{ id: 'i1', identifier: 'PUR-1', title: 'Test', stateId: 's1' }] as Issue[];
const members = [{ id: 'ada', displayName: 'Ada', email: 'ada@example.com', role: 'member', isLocal: true }] as Member[];

describe('LLM tool planning', () => {
  it('exposes a bounded catalog of app operations', () => {
    expect(MANAGE_TOOLS.length).toBe(19);
    expect(MANAGE_TOOLS.map((tool) => tool.name)).toContain('meeting.create');
    expect(MANAGE_TOOLS.map((tool) => tool.name)).toContain('poll.vote');
    expect(MANAGE_TOOLS.map((tool) => tool.name)).toContain('handoff.write');
    expect(MANAGE_TOOLS.map((tool) => tool.name)).toContain('sync.now');
  });

  it('maps a valid tool call to a real command', () => {
    const planned = planToolAction('issue.create', { title: 'From LLM', priority: 2 }, issues, members);
    expect(planned?.command?.type).toBe('issue.create');
    expect(planned?.summary).toContain('From LLM');
  });

  it('resolves identifiers and validates arguments', () => {
    const valid = planToolAction('comment.add', { issueId: 'PUR-1', body: 'Evidence' }, issues, members);
    expect(valid?.command).toMatchObject({ type: 'comment.add', input: { issueId: 'i1', body: 'Evidence' } });
    expect(planToolAction('comment.add', { issueId: 'PUR-99', body: 'x' }, issues, members)).toBeNull();
    expect(planToolAction('poll.vote', { pollId: 'p1', optionIndex: -1 }, issues, members)).toBeNull();
    expect(planToolAction('meeting.create', { title: 'Bad', startsAt: 2, endsAt: 1 }, issues, members)).toBeNull();
  });

  it('never invents tools or unauthorized members', () => {
    expect(planToolAction('delete_everything', {}, issues, members)).toBeNull();
    expect(planToolAction('review.request', { issueId: 'PUR-1', reviewerId: 'nobody' }, issues, members)).toBeNull();
    expect(planToolAction('navigate', { view: 'settings' }, issues, members)?.view).toBe('settings');
  });
});

describe('extended tool coverage', () => {
  it('plans handoff, claim, approval, relation and profile operations', () => {
    expect(planToolAction('handoff.write', { issueId: 'PUR-1', tried: 'A' }, issues, members)?.command?.type).toBe('issue.handoff');
    expect(planToolAction('issue.claim', { issueId: 'PUR-1', agentId: 'codex', sessionId: 's1' }, issues, members)?.command?.type).toBe('issue.claim');
    // A human decides approvals in the queue, never through the LLM tool catalog.
    expect(planToolAction('approval.decide', { id: 'a1', decision: 'reject' }, issues, members)).toBeNull();
    expect(planToolAction('relation.link', { sourceId: 'PUR-1', targetId: 'PUR-1', type: 'blocks' }, issues, members)).toBeNull();
    expect(planToolAction('profile.update', { role: 'Reviewer', providerId: 'bogus' }, issues, members)?.profilePatch).toEqual({ role: 'Reviewer' });
    expect(planToolAction('sync.now', {}, issues, members)?.sync).toBe(true);
    expect(planToolAction('workspace.lock', {}, issues, members)?.lock).toBe(true);
  });
});

describe('offline manage fallback', () => {
  it('maps common intents without an LLM', () => {
    expect(planLocalAction('open timeline', issues, members)?.view).toBe('timeline');
    expect(planLocalAction('create an issue called Reconcile invoices', issues, members)?.command).toMatchObject({ type: 'issue.create' });
    expect(planLocalAction('schedule a meeting called Sprint review', issues, members)?.command).toMatchObject({ type: 'meeting.create' });
    expect(planLocalAction('sync now', issues, members)?.sync).toBe(true);
    expect(planLocalAction('lock workspace', issues, members)?.lock).toBe(true);
    expect(planLocalAction('buy a rocket', issues, members)).toBeNull();
  });
});

describe('trust tiers and argument bounds', () => {
  it('allows only read-only tools at tier 1', () => {
    expect(TRUST_TIERS[1]).toEqual(['navigate']);
    expect(TRUST_TIERS[2]).toHaveLength(19);
    expect(TRUST_TIERS[2]).not.toContain('approval.decide');
    expect(assertBounds({ view: 'issues' }, 'navigate', 1)).toBe(true);
    expect(assertBounds({}, 'sync.now', 1)).toBe(false);
    expect(assertBounds({ title: 'x' }, 'issue.create', 1)).toBe(false);
    expect(planToolAction('sync.now', {}, issues, members, 1)).toBeNull();
    expect(planToolAction('approval.decide', { id: 'a1', decision: 'approve' }, issues, members, 1)).toBeNull();
  });

  it('marks high-impact tools for a second named confirm', () => {
    expect(requiresSecondConfirm('sync.now')).toBe(true);
    expect(requiresSecondConfirm('workspace.lock')).toBe(true);
    expect(requiresSecondConfirm('issue.claim')).toBe(true);
    expect(requiresSecondConfirm('review.decide')).toBe(true);
    expect(requiresSecondConfirm('issue.create')).toBe(false);
    expect(requiresSecondConfirm('navigate')).toBe(false);
  });

  it('bounds oversized text at tier 2 using the reducer limits', () => {
    expect(assertBounds({ title: 'x'.repeat(500) }, 'issue.create', 2)).toBe(true);
    expect(assertBounds({ title: 'x'.repeat(501) }, 'issue.create', 2)).toBe(false);
    expect(assertBounds({ body: 'x'.repeat(4000) }, 'comment.add', 2)).toBe(true);
    expect(assertBounds({ body: 'x'.repeat(4001) }, 'comment.add', 2)).toBe(false);
    expect(assertBounds({ notes: 'x'.repeat(8001) }, 'meeting.note', 2)).toBe(false);
    expect(planToolAction('issue.create', { title: 'x'.repeat(501) }, issues, members, 2)).toBeNull();
  });

  it('bounds arrays and numeric fields', () => {
    expect(assertBounds({ title: 'poll', options: Array(8).fill('x') }, 'poll.create', 2)).toBe(true);
    expect(assertBounds({ title: 'poll', options: Array(9).fill('x') }, 'poll.create', 2)).toBe(false);
    expect(assertBounds({ pollId: 'p1', optionIndex: -1 }, 'poll.vote', 2)).toBe(false);
    expect(assertBounds({ priority: 9 }, 'issue.create', 2)).toBe(false);
    expect(assertBounds({ estimate: 1001 }, 'issue.update', 2)).toBe(false);
  });

  it('keeps the whitelist and default-null-on-unknown behaviour', () => {
    expect(MANAGE_TOOLS).toHaveLength(19);
    expect(planToolAction('delete_everything', {}, issues, members, 2)).toBeNull();
    expect(assertBounds({}, 'delete_everything', 2)).toBe(false);
  });
});
