import { markAttribution, type PurlinAttribution } from './board-attribution.js';

export type StarterFrame = {
  id: string; type: 'frame'; x: number; y: number; width: number; height: number;
  name: string; children: string[]; strokeColor: string; backgroundColor: string;
  customData: { slidesOrder: number; purlinAttribution?: PurlinAttribution };
};

/**
 * Frames are authored locally by Purlin (including the "Create presentation" and
 * "New deck board" paths in Board.tsx). There is no agent-authored element path
 * yet, so this is the smallest honest place to stamp provenance into customData.
 */
export function starterSlides(count: number, originX: number): StarterFrame[] {
  const stamp = Date.now();
  const frames = Array.from({ length: Math.max(1, Math.min(count, 12)) }, (_, index) => ({
    id: `slide_frame_${stamp}_${index}`,
    type: 'frame' as const,
    x: originX + index * 720,
    y: 0,
    width: 640,
    height: 360,
    name: `Slide ${index + 1}`,
    children: [] as string[],
    strokeColor: '#6e6e77',
    backgroundColor: 'transparent',
    customData: { slidesOrder: index },
  }));
  return markAttribution(frames, { type: 'user', id: 'local' }, stamp);
}

export type BoardTool = { type: string; label: string; glyph: string };

export const BOARD_TOOLS: BoardTool[] = [
  { type: 'selection', label: 'Select', glyph: '↖' },
  { type: 'freedraw', label: 'Draw', glyph: '✎' },
  { type: 'rectangle', label: 'Rectangle', glyph: '▢' },
  { type: 'diamond', label: 'Diamond', glyph: '◇' },
  { type: 'ellipse', label: 'Ellipse', glyph: '○' },
  { type: 'arrow', label: 'Arrow', glyph: '→' },
  { type: 'line', label: 'Line', glyph: '╱' },
  { type: 'text', label: 'Text', glyph: 'T' },
  { type: 'frame', label: 'Frame (slide)', glyph: '▣' },
  { type: 'eraser', label: 'Eraser', glyph: '⌫' },
];

/** Presentation mode must never poison the editable board scene with view flags. */
export function sanitizeAppState(appState: Record<string, unknown>): Record<string, unknown> {
  return { ...appState, viewModeEnabled: false, zenModeEnabled: false };
}
