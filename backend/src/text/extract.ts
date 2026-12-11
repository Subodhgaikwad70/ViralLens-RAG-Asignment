import mammoth from 'mammoth';
import { ExtractError } from '../errors';
import { csvToMarkdown } from './csv';
import { blocksFromHtml } from './html';
import { blocksFromMarkdown, blocksFromPlain } from './markdown';
import { extractPdf } from './pdf';
import type { ExtractedDocument } from './types';

export type FileKind = 'pdf' | 'docx' | 'txt' | 'md' | 'csv';

const MIME: Record<FileKind, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
};

export function kindFromFilename(filename: string): FileKind | null {
  const extension = filename.split('.').pop()?.toLowerCase();
  if (extension === 'pdf' || extension === 'docx' || extension === 'txt' || extension === 'md' || extension === 'csv') {
    return extension;
  }
  return null;
}

export function mimeForKind(kind: FileKind): string {
  return MIME[kind];
}

function decodeText(buffer: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new ExtractError("This text file isn't valid UTF-8.");
  }
}

export async function extractDocument(buffer: Buffer, kind: FileKind): Promise<ExtractedDocument> {
  if (buffer.length === 0) throw new ExtractError('That file is empty.');
  if (kind === 'pdf') return extractPdf(buffer);
  if (kind === 'docx') {
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw new ExtractError("This Word file doesn't look valid. Upload a .docx file.");
    }
    let html = '';
    try {
      const result = await mammoth.convertToHtml({ buffer });
      html = result.value;
    } catch {
      throw new ExtractError("Couldn't read this Word document.");
    }
    const blocks = blocksFromHtml(html);
    if (blocks.length === 0) throw new ExtractError("This file doesn't contain any text.");
    return { blocks, pageCount: Math.max(...blocks.map((block) => block.page)) };
  }
  if (kind === 'csv') {
    const blocks = [{ page: 1, kind: 'table' as const, text: csvToMarkdown(decodeText(buffer)) }];
    return { blocks, pageCount: 1 };
  }
  const blocks = kind === 'md' ? blocksFromMarkdown(decodeText(buffer)) : blocksFromPlain(decodeText(buffer));
  if (blocks.length === 0) throw new ExtractError("This file doesn't contain any text.");
  return { blocks, pageCount: Math.max(...blocks.map((block) => block.page)) };
}
