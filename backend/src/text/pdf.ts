import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { ExtractError } from '../errors';
import type { Block } from './types';

type TextItem = {
  str: string;
  transform: number[];
  width: number;
};

type PdfPage = {
  getTextContent: () => Promise<{ items: unknown[] }>;
  getViewport: (options: { scale: number }) => { width: number };
};

type PdfDocument = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPage>;
  destroy: () => Promise<void> | void;
};

type PdfModule = {
  getDocument: (src: {
    data: Uint8Array;
    useSystemFonts: boolean;
    isEvalSupported: boolean;
    disableFontFace: boolean;
  }) => { promise: Promise<PdfDocument> };
  GlobalWorkerOptions: { workerSrc: string };
};

const MAX_PAGES = 200;
const LINE_Y = 4;
const CELL_GAP = 16;

let loader: Promise<PdfModule> | null = null;

async function loadPdfjs(): Promise<PdfModule> {
  if (!loader) {
    loader = import('pdfjs-dist/legacy/build/pdf.mjs').then((mod) => {
      const pdfjs = mod as unknown as PdfModule;
      const require = createRequire(import.meta.url);
      const workerPath = require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href;
      return pdfjs;
    });
  }
  return loader;
}

type Item = { text: string; x: number; y: number; end: number };
type Line = { y: number; cells: string[] };

function linesFromItems(items: Item[]): Line[] {
  const sorted = [...items].filter((item) => item.text.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: Item[][] = [];
  for (const item of sorted) {
    const group = groups.find((candidate) => Math.abs(candidate[0].y - item.y) <= LINE_Y);
    if (group) group.push(item);
    else groups.push([item]);
  }
  return groups.map((group) => {
    const ordered = [...group].sort((a, b) => a.x - b.x);
    const cells: { text: string; end: number }[] = [];
    for (const item of ordered) {
      const previous = cells[cells.length - 1];
      if (previous && item.x - previous.end < CELL_GAP) {
        previous.text += `${item.x - previous.end > 1.5 ? ' ' : ''}${item.text}`;
        previous.end = Math.max(previous.end, item.end);
      } else {
        cells.push({ text: item.text, end: item.end });
      }
    }
    return {
      y: ordered[0]?.y ?? 0,
      cells: cells.map((cell) => cell.text.replace(/\s+/g, ' ').trim()).filter(Boolean),
    };
  });
}

function markdownTable(lines: Line[]): string {
  const width = Math.max(...lines.map((line) => line.cells.length));
  const rows = lines.map((line) => [
    ...line.cells,
    ...Array.from({ length: width - line.cells.length }, () => ''),
  ].map((cell) => cell.replace(/\|/g, '\\|')));
  const [header, ...body] = rows;
  if (!header) return '';
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

function blocksFromLines(lines: Line[], page: number): Block[] {
  const blocks: Block[] = [];
  let index = 0;
  while (index < lines.length) {
    const tabular =
      lines[index].cells.length >= 2 &&
      index + 1 < lines.length &&
      lines[index + 1].cells.length === lines[index].cells.length &&
      lines[index].y - lines[index + 1].y < 48;
    if (tabular) {
      let end = index + 1;
      while (
        end + 1 < lines.length &&
        lines[end + 1].cells.length === lines[index].cells.length &&
        lines[end].y - lines[end + 1].y < 48
      ) {
        end += 1;
      }
      const table = markdownTable(lines.slice(index, end + 1));
      if (table) blocks.push({ page, kind: 'table', text: table });
      index = end + 1;
      continue;
    }
    const prose = [lines[index].cells.join(' ')];
    let y = lines[index].y;
    index += 1;
    while (index < lines.length && y - lines[index].y <= 20 && lines[index].cells.length < 2) {
      prose.push(lines[index].cells.join(' '));
      y = lines[index].y;
      index += 1;
    }
    const text = prose.join(' ').replace(/\s+/g, ' ').trim();
    if (text) blocks.push({ page, kind: 'prose', text });
  }
  return blocks;
}

export async function extractPdf(buffer: Buffer): Promise<{ blocks: Block[]; pageCount: number }> {
  if (!buffer.subarray(0, 5).toString('latin1').startsWith('%PDF')) {
    throw new ExtractError("This PDF doesn't look valid.");
  }
  const pdfjs = await loadPdfjs();
  const document = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true,
  }).promise;

  try {
    if (document.numPages > MAX_PAGES) {
      throw new ExtractError('Folio reads PDFs up to 200 pages. Split this file and upload the parts.');
    }
    const blocks: Block[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const items: Item[] = [];
      for (const raw of content.items) {
        if (!raw || typeof raw !== 'object' || !('str' in raw)) continue;
        const item = raw as TextItem;
        const text = item.str.replace(/\u0000/g, '');
        if (!text.trim()) continue;
        const x = item.transform[4] ?? 0;
        const y = item.transform[5] ?? 0;
        items.push({ text, x, y, end: x + (item.width || 0) });
      }
      blocks.push(...blocksFromLines(linesFromItems(items), pageNumber));
    }
    const letters = blocks.map((block) => block.text).join('').replace(/\s/g, '');
    if (letters.length < 20) {
      throw new ExtractError("This PDF has no text layer. Scanned pages aren't supported yet.");
    }
    return { blocks, pageCount: document.numPages };
  } finally {
    await document.destroy();
  }
}
