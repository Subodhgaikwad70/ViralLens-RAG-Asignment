import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export async function buildAcmePdf(version: 1 | 2): Promise<Uint8Array> {
  const days = version === 1 ? 14 : 7;
  const teamPrice = version === 1 ? '$49' : '$59';
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const draw = (
    page: ReturnType<PDFDocument['addPage']>,
    text: string,
    x: number,
    y: number,
    options?: { size?: number; bold?: boolean },
  ) => {
    page.drawText(text, {
      x,
      y,
      size: options?.size ?? 12,
      font: options?.bold ? bold : font,
      color: rgb(0.1, 0.1, 0.08),
    });
  };

  const page1 = pdf.addPage([612, 792]);
  draw(page1, 'Acme Hosting Order Form', 72, 740, { size: 20, bold: true });
  draw(page1, 'This order form covers the hosted workspace plans sold by Acme.', 72, 708);
  const rows = [
    ['Plan', 'Monthly price', 'Seats'],
    ['Starter', '$12', '3'],
    ['Team', teamPrice, '20'],
    ['Business', '$120', '100'],
  ];
  rows.forEach((row, rowIndex) => {
    row.forEach((cell, column) => {
      draw(page1, cell, 72 + column * 160, 650 - rowIndex * 28, { bold: rowIndex === 0 });
    });
  });

  const page2 = pdf.addPage([612, 792]);
  draw(page2, 'Cancellation and export', 72, 740, { size: 16, bold: true });
  draw(page2, `The cancellation window is ${days} days from the invoice date.`, 72, 700);
  draw(page2, 'After the cancellation window, monthly fees are non-refundable.', 72, 672);
  draw(page2, 'Acme keeps a data export available for 30 days after cancellation.', 72, 644);
  draw(page2, 'The workspace is deleted on day 31.', 72, 616);
  return pdf.save();
}
