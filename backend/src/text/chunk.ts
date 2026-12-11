import type { Block, ChunkDraft } from './types';

const TARGET = 1800;
const OVERLAP = 280;
const TABLE_MAX = 5000;

export function splitMarkdownTable(table: string, maxChars = TABLE_MAX): string[] {
  const lines = table.split('\n').filter((line) => line.trim().length > 0);
  if (lines.length < 2 || table.length <= maxChars) return [table.trim()];
  const header = lines.slice(0, 2);
  const headerText = header.join('\n');
  const parts: string[] = [];
  let body: string[] = [];
  let size = headerText.length;
  for (const line of lines.slice(2)) {
    if (body.length > 0 && size + line.length + 1 > maxChars) {
      parts.push([...header, ...body].join('\n'));
      body = [];
      size = headerText.length;
    }
    body.push(line);
    size += line.length + 1;
  }
  if (body.length > 0) parts.push([...header, ...body].join('\n'));
  return parts.length > 0 ? parts : [table.trim()];
}

function splitLongProse(text: string, page: number): Block[] {
  const clean = text.trim();
  if (clean.length <= TARGET) return [{ page, kind: 'prose', text: clean }];
  const blocks: Block[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + TARGET);
    if (end < clean.length) {
      const sentence = clean.lastIndexOf('. ', end);
      if (sentence > start + 400) end = sentence + 1;
    }
    const slice = clean.slice(start, end).trim();
    if (slice) blocks.push({ page, kind: 'prose', text: slice });
    if (end >= clean.length) break;
    const next = end - OVERLAP;
    start = next > start ? next : end;
  }
  return blocks;
}

function packProse(blocks: Block[]): ChunkDraft[] {
  const out: ChunkDraft[] = [];
  let parts: Block[] = [];
  let size = 0;

  const flush = (keepOverlap: boolean) => {
    if (parts.length === 0) return;
    const content = parts
      .map((part) => part.text.trim())
      .filter(Boolean)
      .join('\n\n')
      .trim();
    if (content) {
      out.push({
        index: out.length,
        content,
        pageStart: parts[0].page,
        pageEnd: parts[parts.length - 1].page,
      });
    }
    if (!keepOverlap || !content) {
      parts = [];
      size = 0;
      return;
    }
    const tail = content.slice(-OVERLAP).trim();
    const page = parts[parts.length - 1].page;
    parts = tail ? [{ page, kind: 'prose', text: tail }] : [];
    size = tail.length;
  };

  for (const block of blocks) {
    for (const piece of splitLongProse(block.text, block.page)) {
      if (size > 0 && size + piece.text.length > TARGET) flush(true);
      parts.push(piece);
      size += piece.text.length;
    }
  }
  flush(false);
  return out;
}

export function chunkBlocks(blocks: Block[]): ChunkDraft[] {
  const chunks: ChunkDraft[] = [];
  let prose: Block[] = [];

  const flushProse = () => {
    if (prose.length === 0) return;
    chunks.push(...packProse(prose));
    prose = [];
  };

  for (const block of blocks) {
    if (!block.text.trim()) continue;
    if (block.kind === 'table') {
      flushProse();
      for (const part of splitMarkdownTable(block.text)) {
        chunks.push({
          index: chunks.length,
          content: part,
          pageStart: block.page,
          pageEnd: block.page,
        });
      }
      continue;
    }
    prose.push(block);
  }
  flushProse();
  return chunks.map((chunk, index) => ({ ...chunk, index }));
}
