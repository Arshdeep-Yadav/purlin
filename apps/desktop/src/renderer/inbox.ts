import { CLAIM_LIVE_MS, type Claim, type Digest, type Review } from '@purlin/core';
import type { Approval, Conflict, Presence } from '../shared';

export type InboxKind = 'approval' | 'blocked_agent' | 'review' | 'digest' | 'conflict' | 'stalled_claim';

export interface InboxItem {
  id: string;
  kind: InboxKind;
  urgency: number;
  title: string;
  detail: string;
  issueId: string | null;
  view: 'queue' | 'issues';
  /** Set for comment mentions, which get a plain-language title and a Reply action. */
  mention?: boolean;
}

export interface InboxInput {
  approvals: Approval[];
  conflicts: Conflict[];
  presence: Presence[];
  claims: Claim[];
  reviews: Review[];
  digests?: Digest[];
  now?: number;
}

/** A claim with no heartbeat for this long is treated as stalled work. */
export const STALE_CLAIM_MS = CLAIM_LIVE_MS;

const MENTION_PREFIX = 'Mentioned in a comment';

/**
 * Pure mapping from an inbox row to the decision-queue hook it should focus.
 * Review and stalled rows have no queue hook: they open the issue instead.
 */
export function inboxTargetSelector(item: InboxItem | null | undefined): string | null {
  if (!item || typeof item.id !== 'string') return null;
  const [kind, ...parts] = item.id.split(':');
  const id = parts.join(':');
  if (!kind || !id) return null;
  if (kind === 'approval' || kind === 'conflict' || kind === 'digest' || kind === 'blocked') return `${kind}-${id}`;
  return null;
}

const URGENCY: Record<InboxKind, number> = {
  approval: 0,
  blocked_agent: 1,
  review: 2,
  digest: 2.5,
  conflict: 3,
  stalled_claim: 4,
};

/**
 * A pure, ranked "needs a human" projection. Deliberately excludes routine
 * activity, votes, presence refreshes and informational notes — those belong
 * in the activity feed, not the inbox. No realtime engine, no chat surface.
 */
export function buildInbox(input: InboxInput): InboxItem[] {
  const now = input.now ?? Date.now();
  const items: InboxItem[] = [];

  for (const approval of input.approvals) {
    items.push({
      id: `approval:${approval.id}`, kind: 'approval', urgency: URGENCY.approval,
      title: `Approval waiting from ${approval.actorId}`, detail: approval.patchJson,
      issueId: approval.issueId, view: 'queue',
    });
  }

  for (const agent of input.presence) {
    if (agent.state !== 'blocked' || agent.stale) continue;
    items.push({
      id: `blocked:${agent.agentId}`, kind: 'blocked_agent', urgency: URGENCY.blocked_agent,
      title: `${agent.name} is blocked`, detail: agent.lastMessage,
      issueId: agent.issueId, view: 'queue',
    });
  }

  for (const review of input.reviews) {
    if (review.status !== 'requested') continue;
    const mention = review.note.startsWith(MENTION_PREFIX);
    items.push({
      id: `review:${review.id}`, kind: 'review', urgency: URGENCY.review,
      title: mention ? `${review.requestedBy} mentioned you` : `Review requested by ${review.requestedBy}`,
      detail: mention ? review.note.slice(MENTION_PREFIX.length).replace(/^:\s*/, '') : review.note,
      issueId: review.issueId, view: 'issues', mention,
    });
  }

  for (const digest of input.digests ?? []) {
    if (digest.status !== 'pending') continue;
    items.push({
      id: `digest:${digest.id}`, kind: 'digest', urgency: URGENCY.digest,
      title: `Proposed ${digest.kind.replace(/_/g, ' ')}`,
      detail: digest.bodyMd.split('\n').filter(Boolean).slice(1).join(' · '),
      issueId: null, view: 'queue',
    });
  }

  for (const conflict of input.conflicts) {
    const conflictId = String(conflict.id);
    items.push({
      id: `conflict:${conflictId}`, kind: 'conflict', urgency: URGENCY.conflict,
      title: `${conflict.entityType} diverged`, detail: `${conflict.field} · ${conflict.device ?? 'hub'}`,
      issueId: conflict.entityType === 'issue' ? conflict.entityId : null, view: 'queue',
    });
  }

  for (const claim of input.claims) {
    if (now - claim.heartbeatAt <= STALE_CLAIM_MS) continue;
    items.push({
      id: `stalled:${claim.issueId}:${claim.agentId}`, kind: 'stalled_claim', urgency: URGENCY.stalled_claim,
      title: `${claim.agentId} stopped responding`, detail: `No heartbeat on ${claim.issueId} for ${Math.round((now - claim.heartbeatAt) / 1000)}s`,
      issueId: claim.issueId, view: 'queue',
    });
  }

  return items.sort((a, b) => a.urgency - b.urgency || a.id.localeCompare(b.id));
}
