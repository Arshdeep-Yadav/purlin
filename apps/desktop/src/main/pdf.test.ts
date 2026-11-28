import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { assemblePdf } from './pdf.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('deck PDF export', () => {
  it('embeds one page per frame', async () => {
    const bytes = await assemblePdf([
      { title: 'Intro', dataUrl: PNG },
      { title: 'Plan', dataUrl: PNG },
    ]);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
  });
});
