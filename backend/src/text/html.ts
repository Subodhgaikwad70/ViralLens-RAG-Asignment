import { parse, type HTMLElement, type Node as HtmlNode } from 'node-html-parser';
import type { Block } from './types';

function isElement(node: HtmlNode): node is HTMLElement {
  return node.nodeType === 1;
}

function tableToMarkdown(table: HTMLElement): string {
  const rows = table.querySelectorAll('tr').map((row) =>
    row
      .querySelectorAll('th, td')
      .map((cell) => cell.text.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')),
  );
  const filled = rows.filter((row) => row.some((cell) => cell.length > 0));
  if (filled.length === 0) return '';
  const width = Math.max(...filled.map((row) => row.length));
  const normalized = filled.map((row) => [...row, ...Array.from({ length: width - row.length }, () => '')]);
  const [header, ...body] = normalized;
  if (!header) return '';
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

export function blocksFromHtml(html: string): Block[] {
  const root = parse(html);
  const blocks: Block[] = [];
  const section = { page: 1 };

  const visit = (node: HtmlNode) => {
    if (!isElement(node)) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      section.page += 1;
      const text = node.text.replace(/\s+/g, ' ').trim();
      if (text) blocks.push({ page: section.page, kind: 'prose', text });
      return;
    }
    if (tag === 'p') {
      const text = node.text.replace(/\s+/g, ' ').trim();
      if (text) blocks.push({ page: section.page, kind: 'prose', text });
      return;
    }
    if (tag === 'li') return;
    if (tag === 'ul' || tag === 'ol') {
      const items = node
        .querySelectorAll('li')
        .map((item) => `- ${item.text.replace(/\s+/g, ' ').trim()}`)
        .filter((item) => item !== '-');
      if (items.length > 0) blocks.push({ page: section.page, kind: 'prose', text: items.join('\n') });
      return;
    }
    if (tag === 'table') {
      const text = tableToMarkdown(node);
      if (text) blocks.push({ page: section.page, kind: 'table', text });
      return;
    }
    for (const child of node.childNodes) visit(child);
  };

  visit(root);
  return blocks;
}
