import { describe, expect, it } from 'vitest';
import { clearChatState, nextMessageId } from './assistantState.js';

const message = (id: number) => ({ id, role: 'user' as const, text: 'hi' });

describe('chat id allocation after reload', () => {
  it('starts at 1 for an empty chat', () => {
    expect(nextMessageId([])).toBe(1);
  });

  it('derives the next id from restored messages instead of restarting at 1', () => {
    expect(nextMessageId([message(1), message(4), message(9)])).toBe(10);
  });

  it('ignores duplicate and non-positive ids', () => {
    expect(nextMessageId([message(0), message(3), message(3), message(-2)])).toBe(4);
  });
});

describe('clear chat', () => {
  it('removes messages and every live A2UI surface', () => {
    expect(clearChatState([message(1), message(2)], ['guide_1', 'guide_2'])).toEqual({ messages: [], surfaces: [] });
  });

  it('does not mutate the inputs it is given', () => {
    const messages = [message(1)];
    const surfaces = ['guide_1'];
    clearChatState(messages, surfaces);
    expect(messages).toEqual([message(1)]);
    expect(surfaces).toEqual(['guide_1']);
  });
});
