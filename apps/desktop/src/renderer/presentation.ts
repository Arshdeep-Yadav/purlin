export type AnimationMeta = {
  type?: 'fade' | 'fly';
  from?: 'left' | 'right' | 'top' | 'bottom';
  duration?: number;
  withPrevious?: boolean;
  frameId?: string;
  step?: number;
};

export type AnimatedElement = {
  id: string;
  frameId?: string | null;
  customData?: { presentationAnimation?: AnimationMeta; [key: string]: unknown };
};

export type PptxSlide = { title: string; bullets: string[]; dataUrl?: string; note?: string };

/** Steps are 1-based; elements without animation metadata stay visible from step 0. */
export function animationSteps(elements: AnimatedElement[], frameId: string): number[] {
  const steps = new Set<number>();
  for (const element of elements) {
    if (element.frameId !== frameId) continue;
    const step = element.customData?.presentationAnimation?.step;
    if (typeof step === 'number' && Number.isInteger(step) && step > 0) steps.add(step);
  }
  return [...steps].sort((a, b) => a - b);
}

export function revealedElements(elements: AnimatedElement[], frameId: string, step: number): AnimatedElement[] {
  return elements.filter((element) => {
    if (element.frameId !== frameId) return false;
    const animated = element.customData?.presentationAnimation?.step;
    return animated === undefined || animated <= step;
  });
}

export function pptxSlides(deck: { title: string; slides: PptxSlide[] }): PptxSlide[] {
  return deck.slides.map((slide) => ({
    title: slide.title,
    bullets: slide.bullets ?? [],
    ...(slide.dataUrl ? { dataUrl: slide.dataUrl } : {}),
    ...(slide.note ? { note: slide.note } : {}),
  }));
}
