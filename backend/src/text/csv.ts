import { ExtractError } from '../errors';

export function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (char === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.length > 0));
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

export function rowsToMarkdown(rows: string[][]): string {
  const filled = rows.filter((row) => row.some((cell) => cell.trim().length > 0));
  if (filled.length === 0) throw new ExtractError("This file doesn't contain any text.");
  const width = Math.max(...filled.map((row) => row.length));
  const normalized = filled.map((row) =>
    [...row, ...Array.from({ length: width - row.length }, () => '')].map(escapeCell),
  );
  const [header, ...body] = normalized;
  if (!header) throw new ExtractError("This file doesn't contain any text.");
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`),
  ];
  return lines.join('\n');
}

export function csvToMarkdown(input: string): string {
  return rowsToMarkdown(parseCsv(input));
}
