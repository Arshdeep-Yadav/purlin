import { describe, expect, it } from 'vitest';
import type { Meeting, Poll, Review } from '@purlin/core';
import { deleteSurfaceMessages, meetingMessages, pollMessages, reviewMessages } from './a2ui.js';
import { guideAction } from '../../../../packages/ai/src/guideAction.js';
import fs from 'node:fs';
import path from 'node:path';

const assistant = fs.readFileSync(path.join(import.meta.dirname, 'AssistantView.tsx'), 'utf8');

const poll: Poll = { id: 'p1', issueId: null, title: 'Pick a path', options: ['A', 'B'], createdBy: 'local', createdAt: 1 };
const review: Review = {
  id: 'r1', issueId: 'i1', requestedBy: 'local', reviewerId: 'ada', status: 'requested',
  note: 'Check this', createdAt: 1, updatedAt: 1,
};
const meeting: Meeting = {
  id: 'm1', title: 'Standup', startsAt: 1000, endsAt: 2000, issueId: null, notes: '', createdBy: 'local', createdAt: 1,
};

type WireMessage = { updateComponents?: { components: Array<{ action?: { event?: { name?: string; context?: Record<string, unknown> } } }> } };

function eventContext(messages: unknown, eventName: string): Record<string, unknown> | null {
  for (const message of messages as WireMessage[]) {
    for (const item of message.updateComponents?.components ?? []) {
      const event = item.action?.event;
      if (event?.name === eventName) return event.context ?? null;
    }
  }
  return null;
}

describe('high-impact proposal confirm', () => {
  it('arms a second named confirm before applying', () => {
    expect(assistant).toContain('requiresSecondConfirm(');
    expect(assistant).toContain('Confirm ${tool}');
    expect(assistant).toContain('This changes shared state. Approve twice to apply.');
  });
});

describe('A2UI card actions are proposal-only', () => {
  it('gives every mutating card button an explicit confirm flag', () => {
    expect(eventContext(pollMessages('s1', poll), 'vote_poll')?.confirm).toBe(true);
    expect(eventContext(reviewMessages('s2', review, 'PUR-1'), 'decide_review')?.confirm).toBe(true);
    expect(eventContext(meetingMessages('s3', meeting), 'save_meeting_note')?.confirm).toBe(true);
  });

  it('turns a confirmed card event into a proposal, never a direct write', () => {
    const context = eventContext(pollMessages('s1', poll), 'vote_poll')!;
    const proposal = guideAction(
      { name: 'vote_poll', context: { ...context, pollId: poll.id, optionIndex: 0 } },
      { source: 'a2ui-card', surfaced: { pollId: poll.id } },
    );
    expect(proposal).toMatchObject({ kind: 'proposal', tool: 'poll.vote', arguments: { pollId: 'p1', optionIndex: 0 } });
    expect(guideAction({ name: 'vote_poll', context }, { source: 'curated-answer' })).toBeNull();
  });

  it('can delete only the surfaces that were rendered', () => {
    expect(deleteSurfaceMessages(['s1', 's2'])).toEqual([
      { version: '1.0', deleteSurface: { surfaceId: 's1' } },
      { version: '1.0', deleteSurface: { surfaceId: 's2' } },
    ]);
  });
});
