import { describe, expect, it } from 'vitest';
import { findGuideAnswer, GUIDE, GUIDE_SUGGESTIONS, guideExcerpt } from './guide.js';

describe('offline guide', () => {
  it('matches shipped features by intent, not by exact wording', () => {
    expect(findGuideAnswer('how do I move cards to another column?')?.id).toBe('kanban');
    expect(findGuideAnswer('plan dates on a roadmap')?.id).toBe('timeline');
    expect(findGuideAnswer('agent stuck, need help')?.id).toBe('agent-status');
    expect(findGuideAnswer('how do agents claim work?')?.id).toBe('agents-claim');
    expect(findGuideAnswer('create a poll to choose an option')?.id).toBe('polls');
    expect(findGuideAnswer('request a review and approve changes')?.id).toBe('reviews');
    expect(findGuideAnswer('schedule a meeting with notes')?.id).toBe('meetings');
  });

  it('falls back instead of inventing an answer', () => {
    expect(findGuideAnswer('xyzzy plugh')).toBeNull();
    expect(findGuideAnswer('')).toBeNull();
    expect(GUIDE_SUGGESTIONS).toHaveLength(4);
  });

  it('exposes only curated, grounded text with actionable steps', () => {
    for (const entry of GUIDE) {
      expect(entry.answer.length).toBeGreaterThan(20);
      expect(entry.steps.length).toBeGreaterThan(0);
      if (entry.view) expect(GUIDE_SUGGESTIONS.length).toBeGreaterThan(0);
    }
    const excerpt = guideExcerpt(GUIDE[0]!);
    expect(excerpt).toContain(GUIDE[0]!.title);
    expect(excerpt).toContain('1. ');
  });
});
