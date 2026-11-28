import { describe, expect, it } from 'vitest';
import { framesOf, type SimpleElement } from './Board.js';

const frame = (id: string, order?: number, note?: string): SimpleElement => ({
  id, type: 'frame', name: id,
  customData: order === undefined && note === undefined ? undefined : { slidesOrder: order, presenterNotes: note },
});

describe('Excalidraw-style frame slides', () => {
  it('orders frames by slidesOrder, then scene order', () => {
    const frames = framesOf([
      frame('a'), frame('b', 2), frame('c', 0), frame('d', 1),
    ]);
    expect(frames.map((item) => item.id)).toEqual(['c', 'd', 'b', 'a']);
  });

  it('reads presenter notes stored in frame customData', () => {
    const frames = framesOf([frame('intro', 0, 'Open with the problem')]);
    expect(frames[0]!.customData?.presenterNotes).toBe('Open with the problem');
  });
});
