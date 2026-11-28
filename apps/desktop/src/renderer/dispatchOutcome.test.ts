import { describe, expect, it } from 'vitest';
import { failedDispatch } from './dispatchOutcome.js';

describe('rejected write outcome', () => {
  it('restores the pre-dispatch state and reports the error message', () => {
    const before = { title: 'Original', stateId: 'todo' };
    const outcome = failedDispatch(before, new Error('dispatch refused'));
    expect(outcome.state).toBe(before);
    expect(outcome.message).toBe('dispatch refused');
    expect(outcome.state.title).toBe('Original');
  });

  it('stringifies non-Error rejections without mutating state', () => {
    const before = { title: 'Original' };
    expect(failedDispatch(before, 'offline').message).toBe('offline');
    expect(before.title).toBe('Original');
  });
});
