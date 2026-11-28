import { describe, expect, it } from 'vitest';
import { attributionSummary, readAttribution } from './board-attribution.js';
import { BOARD_TOOLS, sanitizeAppState, starterSlides } from './board-tools.js';
import { STARTER_DIAGRAM_SOURCE, readDiagramSource, setDiagramSource } from './diagram-source.js';

describe('whiteboard toolbox', () => {
  it('exposes the tools needed for drawing and framing slides', () => {
    const types = BOARD_TOOLS.map((tool) => tool.type);
    expect(types).toContain('selection');
    expect(types).toContain('freedraw');
    expect(types).toContain('text');
    expect(types).toContain('frame');
    expect(types).toContain('eraser');
  });

  it('creates ordered starter frames for an Excalidraw presentation', () => {
    const frames = starterSlides(3, 0);
    expect(frames).toHaveLength(3);
    expect(frames.map((frame) => frame.customData?.slidesOrder)).toEqual([0, 1, 2]);
    expect(frames[1]!.x).toBeGreaterThan(frames[0]!.x);
    expect(frames.every((frame) => frame.type === 'frame')).toBe(true);
  });

  it('never persists presentation view flags into the board scene', () => {
    const clean = sanitizeAppState({ theme: 'dark', viewModeEnabled: true, zenModeEnabled: true });
    expect(clean).toEqual({ theme: 'dark', viewModeEnabled: false, zenModeEnabled: false });
  });

  it('stamps created starter frames with local-user attribution', () => {
    const frames = starterSlides(2, 0);
    expect(frames.map((frame) => readAttribution(frame))).toEqual([
      { actorType: 'user', actorId: 'local', createdAt: expect.any(Number) },
      { actorType: 'user', actorId: 'local', createdAt: expect.any(Number) },
    ]);
    expect(frames.every((frame) => frame.customData.slidesOrder !== undefined)).toBe(true);
    expect(attributionSummary(frames)).toEqual(['local · user · 2 elements']);
  });

  it('carries a diagram source alongside attribution on a starter frame', () => {
    const frames = starterSlides(2, 0);
    const before = JSON.parse(JSON.stringify(frames));

    const next = setDiagramSource(frames, frames[0]!.id, STARTER_DIAGRAM_SOURCE, 500);

    expect(next).not.toBe(frames);
    expect(frames).toEqual(before);
    expect(readAttribution(next[0]!)).toEqual(readAttribution(frames[0]!));
    expect(next[0]!.customData.slidesOrder).toBe(0);
    expect(readDiagramSource(next[0]!)).toEqual({ source: STARTER_DIAGRAM_SOURCE, updatedAt: 500 });
    expect(readDiagramSource(next[1]!)).toBeNull();
  });
});
