import type { Block } from './types';

function pushProse(blocks: Block[], page: number, lines: string[]): void {
  const text = lines.join('\n').trim();
  if (text) blocks.push({ page, kind: 'prose', text });
  lines.length = 0;
}

export function blocksFromMarkdown(raw: string): Block[] {
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!text) return [];
  const sections = text.split(/^(?=#{1,3} )/m);
  const blocks: Block[] = [];
  sections.forEach((section, sectionIndex) => {
    const page = sectionIndex + 1;
    const prose: string[] = [];
    const table: string[] = [];
    const flushTable = () => {
      if (table.length === 0) return;
      blocks.push({ page, kind: 'table', text: table.join('\n') });
      table.length = 0;
    };
    for (const line of section.split('\n')) {
      if (line.trim().startsWith('|')) {
        pushProse(blocks, page, prose);
        table.push(line.trim());
      } else {
        flushTable();
        prose.push(line);
      }
    }
    flushTable();
    pushProse(blocks, page, prose);
  });
  return blocks;
}

export function blocksFromPlain(raw: string): Block[] {
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!text) return [];
  const paragraphs = text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  const blocks: Block[] = [];
  let page = 1;
  let size = 0;
  for (const paragraph of paragraphs) {
    if (size > 2800 && blocks.length > 0) {
      page += 1;
      size = 0;
    }
    blocks.push({ page, kind: 'prose', text: paragraph });
    size += paragraph.length;
  }
  return blocks;
}
