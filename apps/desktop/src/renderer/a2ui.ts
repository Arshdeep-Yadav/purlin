import type { ReactCatalogComponent } from '@a2ui/react';
import { MessageProcessor, type ActionListener } from '@a2ui/web_core';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';
import type { Meeting, Poll, Review } from '@purlin/core';

export const CATALOG_ID = basicCatalog.id;
type Messages = Parameters<MessageProcessor['processMessages']>[0];

export function createGuideProcessor(onAction: ActionListener): MessageProcessor<ReactCatalogComponent> {
  return new MessageProcessor<ReactCatalogComponent>([basicCatalog as never], onAction);
}

function surface(surfaceId: string, components: Record<string, unknown>[], dataModel: Record<string, unknown>): Messages {
  return [{
    version: '1.0',
    createSurface: { surfaceId, catalogId: CATALOG_ID },
  }, {
    version: '1.0',
    updateComponents: { surfaceId, components: [
      { id: 'root', component: 'Column', children: ['title', 'body', ...components.map((item) => String(item.id))] },
      { id: 'title', component: 'Text', text: { '@path': '/title' } },
      { id: 'body', component: 'Text', text: { '@path': '/body' } },
      ...components,
    ] },
  }, {
    version: '1.0',
    updateDataModel: { surfaceId, path: '/', value: dataModel },
  }] as Messages;
}

export function pollMessages(surfaceId: string, poll: Poll): Messages {
  return surface(surfaceId, [
    { id: 'choice', component: 'ChoicePicker', variant: 'mutuallyExclusive', options: poll.options.map((option, index) => ({ label: option, value: String(index) })), value: { '@path': '/selection' } },
    { id: 'vote_label', component: 'Text', text: 'Cast vote' },
    { id: 'vote', component: 'Button', child: 'vote_label', variant: 'primary', action: { event: { name: 'vote_poll', context: { pollId: { '@path': '/pollId' }, optionIndex: { '@path': '/selection' }, confirm: true } } } },
  ], {
    title: 'Open poll',
    body: poll.title,
    pollId: poll.id,
    selection: '',
  });
}

export function reviewMessages(surfaceId: string, review: Review, issueLabel: string): Messages {
  return surface(surfaceId, [
    { id: 'approve_label', component: 'Text', text: 'Approve' },
    { id: 'approve', component: 'Button', child: 'approve_label', variant: 'primary', action: { event: { name: 'decide_review', context: { reviewId: { '@path': '/reviewId' }, decision: 'approve', confirm: true } } } },
    { id: 'changes_label', component: 'Text', text: 'Request changes' },
    { id: 'changes', component: 'Button', child: 'changes_label', action: { event: { name: 'decide_review', context: { reviewId: { '@path': '/reviewId' }, decision: 'changes', confirm: true } } } },
  ], {
    title: 'Review requested',
    body: `${issueLabel} · ${review.note || `${review.requestedBy} asked for a review`}`,
    reviewId: review.id,
  });
}

export function meetingMessages(surfaceId: string, meeting: Meeting): Messages {
  return surface(surfaceId, [
    { id: 'notes', component: 'TextField', label: 'Meeting notes', value: { '@path': '/notes' } },
    { id: 'save_label', component: 'Text', text: 'Save notes' },
    { id: 'save', component: 'Button', child: 'save_label', variant: 'primary', action: { event: { name: 'save_meeting_note', context: { meetingId: { '@path': '/meetingId' }, notes: { '@path': '/notes' }, confirm: true } } } },
  ], {
    title: meeting.title,
    body: new Date(meeting.startsAt).toLocaleString(),
    meetingId: meeting.id,
    notes: meeting.notes,
  });
}

/** Delete only the named surfaces (used by Clear chat). */
export function deleteSurfaceMessages(surfaceIds: string[]): Messages {
  return surfaceIds.map((surfaceId) => ({ version: '1.0', deleteSurface: { surfaceId } })) as Messages;
}
