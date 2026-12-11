import { describe, expect, it } from 'vitest';
import { chunkBlocks, splitMarkdownTable } from '../src/text/chunk';
import { csvToMarkdown, parseCsv } from '../src/text/csv';
import { blocksFromMarkdown } from '../src/text/markdown';

describe('chunking', () => {
  it('keeps a table together and does not slice it across chunks', () => {
    const table = ['| Plan | Price |', '| --- | --- |', '| Team | $49 |', '| Business | $120 |'].join('\n');
    const chunks = chunkBlocks([
      { page: 1, kind: 'prose', text: 'Intro paragraph about the order form.' },
      { page: 1, kind: 'table', text: table },
      { page: 2, kind: 'prose', text: 'The cancellation window is 14 days.' },
    ]);
    const tableChunk = chunks.find((chunk) => chunk.content.includes('| Team | $49 |'));
    expect(tableChunk?.content).toContain('| Business | $120 |');
    expect(tableChunk?.content).toContain('| Plan | Price |');
    expect(tableChunk?.pageStart).toBe(1);
    expect(chunks.some((chunk) => chunk.pageEnd === 2 && chunk.content.includes('14 days'))).toBe(true);
  });

  it('splits long prose and overlaps the next chunk', () => {
    const paragraph = `${'Alpha clause covers the refund. '.repeat(120)}Omega clause ends the policy.`;
    const chunks = chunkBlocks([{ page: 3, kind: 'prose', text: paragraph }]);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].content.startsWith('Alpha clause')).toBe(true);
    expect(chunks[0].pageStart).toBe(3);
    expect(chunks.at(-1)?.content).toContain('Omega clause ends the policy.');
    const overlap = chunks[0].content.slice(-40).trim();
    expect(chunks[1].content.includes(overlap)).toBe(true);
  });

  it('repeats the header when a large table is split by rows', () => {
    const lines = ['| Item | Note |', '| --- | --- |', ...Array.from({ length: 40 }, (_, i) => `| Row ${i} | ${'x'.repeat(80)} |`)];
    const parts = splitMarkdownTable(lines.join('\n'), 500);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.startsWith('| Item | Note |')).toBe(true);
      expect(part).toContain('| --- | --- |');
    }
  });
});

describe('csv and markdown', () => {
  it('keeps commas that sit inside quotes', () => {
    const rows = parseCsv('Plan,Price,Notes\nTeam,"$49, plus tax",20\n');
    expect(rows[1]).toEqual(['Team', '$49, plus tax', '20']);
    expect(csvToMarkdown('Plan,Price\nTeam,"$49, plus tax"\n')).toContain('$49, plus tax');
  });

  it('pulls markdown tables out of a heading section', () => {
    const blocks = blocksFromMarkdown('# Policy\n\nSee the table.\n\n| Plan | Price |\n| --- | --- |\n| Team | $49 |\n\n## Export\n\nExports last 30 days.');
    expect(blocks.some((block) => block.kind === 'table' && block.text.includes('Team'))).toBe(true);
    expect(blocks.find((block) => block.text.includes('30 days'))?.page).toBe(2);
  });
});
