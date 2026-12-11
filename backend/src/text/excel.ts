import * as XLSX from 'xlsx';
import { ExtractError } from '../errors';
import { rowsToMarkdown } from './csv';
import type { Block } from './types';

export function blocksFromWorkbook(buffer: Buffer): Block[] {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  } catch {
    throw new ExtractError("Couldn't read this spreadsheet.");
  }

  const blocks: Block[] = [];
  workbook.SheetNames.forEach((name, index) => {
    const sheet = workbook.Sheets[name];
    if (!sheet) return;
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
      blankrows: false,
    });
    const rows = grid
      .map((row) => (Array.isArray(row) ? row : []).map((cell) => String(cell ?? '').trim()))
      .filter((row) => row.some((cell) => cell.length > 0));
    if (rows.length === 0) return;
    const page = index + 1;
    blocks.push({ page, kind: 'prose', text: `Sheet: ${name}` });
    blocks.push({ page, kind: 'table', text: rowsToMarkdown(rows) });
  });

  if (blocks.length === 0) throw new ExtractError("This spreadsheet doesn't contain any text.");
  return blocks;
}
