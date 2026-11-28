import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Meeting, Poll, Review } from '@purlin/core';
import { CATALOG_ID, createGuideProcessor, meetingMessages, pollMessages, reviewMessages } from './a2ui.js';

const poll: Poll = { id: 'p1', issueId: null, title: 'Pick a path', options: ['A', 'B'], createdBy: 'local', createdAt: 1 };
const review: Review = {
  id: 'r1', issueId: 'i1', requestedBy: 'local', reviewerId: 'ada', status: 'requested',
  note: 'Check this', createdAt: 1, updatedAt: 1,
};
const meeting: Meeting = {
  id: 'm1', title: 'Standup', startsAt: 1000, endsAt: 2000, issueId: null, notes: '', createdBy: 'local', createdAt: 1,
};

describe('curated A2UI surfaces', () => {
  it('builds v1.0 protocol messages with a real catalog id', () => {
    for (const messages of [pollMessages('s1', poll), reviewMessages('s2', review, 'PUR-1'), meetingMessages('s3', meeting)]) {
      const text = JSON.stringify(messages);
      expect(text).toContain('"version":"1.0"');
      expect(text).toContain('createSurface');
      expect(text).toContain('updateComponents');
      expect(text).toContain('updateDataModel');
      expect(text).toContain(CATALOG_ID);
      expect(text).toContain('"id":"root"');
    }
  });

  it('creates surfaces in the official message processor', () => {
    const processor = createGuideProcessor(() => undefined);
    processor.processMessages(pollMessages('poll_surface', poll));
    expect([...processor.model.surfacesMap.keys()]).toContain('poll_surface');
    const text = JSON.stringify(pollMessages('poll_surface', poll));
    expect(text).toContain('ChoicePicker');
    expect(text).toContain('vote_poll');
  });
});

describe('clearChat invalidates in-flight A2UI surfaces', () => {
  const assistant = fs.readFileSync(path.join(import.meta.dirname, 'AssistantView.tsx'), 'utf8');

  it('guards showSurfaces with a generation counter that clearChat increments', () => {
    expect(assistant).toContain('generationRef');
    expect(assistant).toMatch(/const generation = generationRef\.current;/);
    expect(assistant).toMatch(/if \(generation !== generationRef\.current\) return;/);
    expect(assistant).toMatch(/clearChat[\s\S]{0,260}generationRef\.current \+= 1/);
  });

  it('does not accept a card click unless the surface id is still attested', () => {
    expect(assistant).toMatch(/surfacedRef\.current\.get\(action\.surfaceId\)/);
    expect(assistant).toMatch(/if \(!surfaced\) return;/);
  });
});
