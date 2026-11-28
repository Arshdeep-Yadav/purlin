import { describe, expect, it } from 'vitest';
import { guideAction } from './guideAction.js';

const card = { source: 'a2ui-card' as const };

describe('guideAction — explicit A2UI actions only', () => {
  it('maps an explicitly confirmed vote event to a proposal descriptor', () => {
    expect(guideAction({
      name: 'vote_poll',
      context: { pollId: 'p1', optionIndex: 1, confirm: true },
    }, card)).toEqual({
      kind: 'proposal',
      tool: 'poll.vote',
      arguments: { pollId: 'p1', optionIndex: 1 },
      summary: 'Vote option 1 in poll p1',
    });
  });

  it('maps confirmed review and meeting-note events to bounded proposals', () => {
    expect(guideAction({
      name: 'decide_review',
      context: { reviewId: 'r1', decision: 'approve', confirm: true },
    }, card)).toMatchObject({ tool: 'review.decide', arguments: { id: 'r1', decision: 'approve' } });
    expect(guideAction({
      name: 'save_meeting_note',
      context: { meetingId: 'm1', notes: 'Discussed', confirm: true },
    }, card)).toMatchObject({ tool: 'meeting.note', arguments: { id: 'm1', notes: 'Discussed' } });
  });

  it('rejects every mutating event without an explicit confirm flag', () => {
    const events = [
      { name: 'vote_poll', context: { pollId: 'p1', optionIndex: 0 } },
      { name: 'decide_review', context: { reviewId: 'r1', decision: 'approve' } },
      { name: 'save_meeting_note', context: { meetingId: 'm1', notes: 'x' } },
    ];
    for (const event of events) {
      expect(guideAction(event, card)).toBeNull();
      expect(guideAction({ ...event, context: { ...event.context, confirm: false } }, card)).toBeNull();
    }
  });

  it('never turns a curated or fuzzy guide answer into a write proposal', () => {
    expect(guideAction({
      name: 'vote_poll',
      context: { pollId: 'p1', optionIndex: 0, confirm: true },
    }, { source: 'curated-answer' })).toBeNull();
    expect(guideAction({
      name: 'decide_review',
      context: { reviewId: 'r1', decision: 'approve', confirm: true },
    }, { source: 'fuzzy-match' })).toBeNull();
  });

  it('rejects ambiguous ids, indices and decisions', () => {
    expect(guideAction({ name: 'vote_poll', context: { pollId: '', optionIndex: 0, confirm: true } }, card)).toBeNull();
    expect(guideAction({ name: 'vote_poll', context: { pollId: 'p1', optionIndex: -1, confirm: true } }, card)).toBeNull();
    expect(guideAction({ name: 'vote_poll', context: { pollId: 'p1', optionIndex: 1.5, confirm: true } }, card)).toBeNull();
    expect(guideAction({ name: 'decide_review', context: { reviewId: 'r1', decision: 'maybe', confirm: true } }, card)).toBeNull();
    expect(guideAction({ name: 'save_meeting_note', context: { meetingId: '', notes: 'x', confirm: true } }, card)).toBeNull();
  });

  it('rejects ids that differ from the surface actually shown to the human', () => {
    const event = { name: 'vote_poll', context: { pollId: 'p1', optionIndex: 0, confirm: true } };
    expect(guideAction(event, { ...card, surfaced: { pollId: 'p2' } })).toBeNull();
    expect(guideAction(event, { ...card, surfaced: { pollId: 'p1' } })).not.toBeNull();
  });

  it('returns null for unknown or malformed events', () => {
    expect(guideAction({ name: 'delete_everything', context: { confirm: true } }, card)).toBeNull();
    expect(guideAction({ name: 'vote_poll' }, card)).toBeNull();
    expect(guideAction(null, card)).toBeNull();
  });
});
