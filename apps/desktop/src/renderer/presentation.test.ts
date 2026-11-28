import { describe, expect, it } from 'vitest';
import {
  animationSteps, pptxSlides, revealedElements, type AnimatedElement,
} from './presentation.js';

function element(id: string, step?: number): AnimatedElement {
  return {
    id, frameId: 'f1',
    customData: step === undefined ? undefined : { presentationAnimation: { type: 'fade', step, withPrevious: false } },
  };
}

describe('presentation step animations', () => {
  it('collects ordered steps for a frame and ignores other frames', () => {
    const elements = [
      element('a', 2), element('b', 1),
      { id: 'c', frameId: 'f2', customData: { presentationAnimation: { step: 1 } } },
      element('plain'),
    ];
    expect(animationSteps(elements, 'f1')).toEqual([1, 2]);
  });

  it('hides future animated elements but keeps unanimated ones visible', () => {
    const elements = [element('plain'), element('a', 1), element('b', 2)];
    expect(revealedElements(elements, 'f1', 0).map((item) => item.id)).toEqual(['plain']);
    expect(revealedElements(elements, 'f1', 2).map((item) => item.id)).toEqual(['plain', 'a', 'b']);
  });
});

describe('pptx slide mapping', () => {
  it('maps frame images and generated text slides to one PPTX slide shape', () => {
    const slides = pptxSlides({
      title: 'Deck',
      slides: [
        { title: 'Intro', bullets: [], note: '', dataUrl: 'data:image/png;base64,AAA' },
        { title: 'Plan', bullets: ['One plan', 'Two steps'] },
      ],
    });
    expect(slides).toHaveLength(2);
    expect(slides[0]!.dataUrl).toContain('base64');
    expect(slides[1]!.bullets).toEqual(['One plan', 'Two steps']);
  });
});
