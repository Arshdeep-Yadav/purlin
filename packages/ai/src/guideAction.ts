/**
 * Pure seam between an A2UI card event and an actionable proposal.
 *
 * A card click never writes. It must carry an explicit `confirm` flag and the
 * host must attest that the ids came from the surface actually shown to the
 * human. Curated and fuzzy guide answers cannot set `source: 'a2ui-card'`,
 * so they can never produce a write proposal here.
 */

interface GuideActionEvent {
  name: string;
  context?: Record<string, unknown> | null;
}

interface GuideActionContext {
  source: 'a2ui-card' | 'curated-answer' | 'fuzzy-match' | (string & {});
  surfaced?: { pollId?: string; reviewId?: string; meetingId?: string };
}

export interface GuideActionProposal {
  kind: 'proposal';
  tool: 'poll.vote' | 'review.decide' | 'meeting.note';
  arguments: Record<string, unknown>;
  summary: string;
}

const str = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value : null;
const index = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;

export function guideAction(
  event: GuideActionEvent | null | undefined,
  ctx: GuideActionContext,
): GuideActionProposal | null {
  if (ctx?.source !== 'a2ui-card') return null;
  if (!event || typeof event.name !== 'string') return null;
  const context = event.context;
  if (!context || typeof context !== 'object' || context.confirm !== true) return null;

  switch (event.name) {
    case 'vote_poll': {
      const pollId = str(context.pollId);
      const optionIndex = index(context.optionIndex);
      if (!pollId || optionIndex === null) return null;
      if (ctx.surfaced?.pollId && ctx.surfaced.pollId !== pollId) return null;
      return {
        kind: 'proposal', tool: 'poll.vote',
        arguments: { pollId, optionIndex },
        summary: `Vote option ${optionIndex} in poll ${pollId}`,
      };
    }
    case 'decide_review': {
      const reviewId = str(context.reviewId);
      const decision = context.decision === 'approve' ? 'approve' : context.decision === 'changes' ? 'changes' : null;
      if (!reviewId || !decision) return null;
      if (ctx.surfaced?.reviewId && ctx.surfaced.reviewId !== reviewId) return null;
      return {
        kind: 'proposal', tool: 'review.decide',
        arguments: { id: reviewId, decision },
        summary: `${decision} review ${reviewId}`,
      };
    }
    case 'save_meeting_note': {
      const meetingId = str(context.meetingId);
      if (!meetingId || typeof context.notes !== 'string') return null;
      if (ctx.surfaced?.meetingId && ctx.surfaced.meetingId !== meetingId) return null;
      return {
        kind: 'proposal', tool: 'meeting.note',
        arguments: { id: meetingId, notes: context.notes },
        summary: `Save notes on meeting ${meetingId}`,
      };
    }
    default:
      return null;
  }
}
