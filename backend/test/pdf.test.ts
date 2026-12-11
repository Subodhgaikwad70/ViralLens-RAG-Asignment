import { describe, expect, it } from 'vitest';
import { buildAcmePdf } from '../scripts/sample-pdf';
import { chunkBlocks } from '../src/text/chunk';
import { extractPdf } from '../src/text/pdf';

describe('pdf extraction', () => {
  it('reads a pricing table and the cancellation page in order', async () => {
    const buffer = Buffer.from(await buildAcmePdf(1));
    const extracted = await extractPdf(buffer);
    const text = extracted.blocks.map((block) => block.text).join('\n');
    expect(extracted.pageCount).toBe(2);
    expect(text.indexOf('Starter')).toBeGreaterThan(-1);
    expect(text.indexOf('Starter')).toBeLessThan(text.indexOf('cancellation window'));
    const table = extracted.blocks.find((block) => block.kind === 'table');
    expect(table?.page).toBe(1);
    expect(table?.text).toContain('Team');
    expect(table?.text).toContain('$49');
    expect(table?.text).toContain('|');
    const cancellation = extracted.blocks.find((block) => block.text.includes('cancellation window is 14 days'));
    expect(cancellation?.page).toBe(2);

    const chunks = chunkBlocks(extracted.blocks);
    const tableChunk = chunks.find((chunk) => chunk.content.includes('$49'));
    expect(tableChunk?.content).toContain('| Team |');
    expect(tableChunk?.content).toContain('| Business |');
  });

  it('rejects a scanned-style pdf with no text layer', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    pdf.addPage([612, 792]);
    await expect(extractPdf(Buffer.from(await pdf.save()))).rejects.toThrow(/no text layer/i);
  });
});
