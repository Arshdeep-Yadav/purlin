import { describe, expect, it } from 'vitest';
import { clearDraft } from './draft.js';

describe('draft preservation', () => {
  it('keeps the draft when persistence fails', () => {
    expect(clearDraft(false, '', 'unfinished title')).toBe('unfinished title');
  });

  it('clears the draft only after persistence succeeds', () => {
    expect(clearDraft(true, '', 'saved title')).toBe('');
  });

  it('works for structured drafts too', () => {
    const draft = { title: 'child', parentId: 'p1' };
    expect(clearDraft(false, null, draft)).toEqual(draft);
    expect(clearDraft(true, null, draft)).toBeNull();
  });
});
