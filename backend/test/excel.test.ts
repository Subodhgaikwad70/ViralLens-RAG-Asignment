import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { extractDocument, kindFromFilename } from '../src/text/extract';

function workbookBuffer(): Buffer {
  const plans = XLSX.utils.aoa_to_sheet([
    ['Plan', 'Monthly price'],
    ['Team', '$49'],
  ]);
  const notes = XLSX.utils.aoa_to_sheet([['Note'], ['The cancellation window is 14 days.']]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, plans, 'Plans');
  XLSX.utils.book_append_sheet(book, notes, 'Terms');
  return Buffer.from(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
}

describe('excel', () => {
  it('recognizes spreadsheet extensions', () => {
    expect(kindFromFilename('budget.xlsx')).toBe('xlsx');
    expect(kindFromFilename('budget.xlsm')).toBe('xlsx');
    expect(kindFromFilename('legacy.xls')).toBe('xls');
  });

  it('reads each worksheet as a table and keeps the sheet name', async () => {
    const extracted = await extractDocument(workbookBuffer(), 'xlsx');
    const text = extracted.blocks.map((block) => block.text).join('\n');
    expect(text).toContain('Sheet: Plans');
    expect(text).toContain('| Team | $49 |');
    expect(text).toContain('Sheet: Terms');
    expect(text).toContain('14 days');
    expect(extracted.blocks.find((block) => block.text.includes('Team'))?.page).toBe(1);
    expect(extracted.blocks.find((block) => block.text.includes('14 days'))?.page).toBe(2);
    expect(extracted.pageCount).toBe(2);
  });
});