import { PDFDocument } from 'pdf-lib';

export async function assemblePdf(slides: Array<{ title: string; dataUrl: string }>): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (const slide of slides) {
    const base64 = slide.dataUrl.split(',')[1] ?? '';
    const png = await pdf.embedPng(Buffer.from(base64, 'base64'));
    const page = pdf.addPage([png.width, png.height]);
    page.drawImage(png, { x: 0, y: 0, width: png.width, height: png.height });
  }
  return pdf.save();
}
