import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { ExtractError, HttpError } from '../errors';
import { relativeVersionPath, removeUpload, writeUpload } from '../paths';
import { getDocument } from '../store/documents';
import { scrubDocumentAnswers } from '../store/messages';
import { chunkBlocks } from '../text/chunk';
import { extractDocument, type FileKind } from '../text/extract';

const CHUNK_LIMIT = 800;

function publicIngestMessage(error: unknown): string {
  if (error instanceof ExtractError || error instanceof HttpError) return error.message;
  const status =
    typeof error === 'object' && error && 'status' in error ? Number((error as { status: number }).status) : 0;
  if (status === 401) return 'The OpenAI API key was rejected. Check the server .env and upload again.';
  return "Folio couldn't finish indexing this file. Nothing from this upload was added to search.";
}

async function failIngest(
  db: PGlite,
  input: { userId: string; documentId: string; version: number; previousVersion: number; message: string },
): Promise<void> {
  await db.query(`DELETE FROM chunks WHERE document_id = $1 AND user_id = $2 AND version = $3`, [
    input.documentId,
    input.userId,
    input.version,
  ]);
  await db.query(`DELETE FROM document_versions WHERE document_id = $1 AND user_id = $2 AND version = $3`, [
    input.documentId,
    input.userId,
    input.version,
  ]);
  if (input.previousVersion > 0) {
    await db.query(
      `UPDATE documents
       SET status = 'ready', error = $3, updated_at = now()
       WHERE id = $1 AND user_id = $2`,
      [input.documentId, input.userId, input.message],
    );
    return;
  }
  await db.query(
    `UPDATE documents SET status = 'failed', error = $3, updated_at = now() WHERE id = $1 AND user_id = $2`,
    [input.documentId, input.userId, input.message],
  );
}

export async function ingestDocument(args: {
  db: PGlite;
  userId: string;
  documentId: string;
  buffer: Buffer;
  filename: string;
  kind: FileKind;
  mimeType: string;
  embed: (texts: string[]) => Promise<number[][]>;
  summarize: (filename: string, text: string) => Promise<string | null>;
}): Promise<void> {
  const existing = await getDocument(args.db, args.userId, args.documentId);
  if (!existing) return;
  const previousVersion = existing.currentVersion;
  const version = previousVersion + 1;
  const versionId = randomUUID();
  const relativePath = relativeVersionPath(args.userId, versionId);

  try {
    await writeUpload(relativePath, args.buffer);
    const extracted = await extractDocument(args.buffer, args.kind);
    const chunks = chunkBlocks(extracted.blocks);
    if (chunks.length === 0) throw new ExtractError("This file doesn't contain any text.");
    if (chunks.length > CHUNK_LIMIT) {
      throw new ExtractError('This document is too long to index in one pass. Split it into smaller files.');
    }
    const vectors = await args.embed(chunks.map((chunk) => `File: ${args.filename}\n\n${chunk.content}`));
    if (vectors.length !== chunks.length) throw new Error('Embedding count did not match the chunks.');

    let summary: string | null = null;
    try {
      const text = extracted.blocks.map((block) => block.text).join('\n\n');
      summary = await args.summarize(args.filename, text);
    } catch (error) {
      console.error(`Summary failed for ${args.documentId}: ${error instanceof Error ? error.name : 'error'}`);
    }

    const stillThere = await getDocument(args.db, args.userId, args.documentId);
    if (!stillThere) {
      await removeUpload(relativePath);
      return;
    }

    const retiredPaths = await args.db.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO document_versions (id, document_id, user_id, version, storage_path, byte_size)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [versionId, args.documentId, args.userId, version, relativePath, args.buffer.length],
      );
      for (let index = 0; index < chunks.length; index += 1) {
        const chunk = chunks[index];
        await tx.query(
          `INSERT INTO chunks (
             document_id, version_id, user_id, version, filename, content, page_start, page_end, chunk_index, embedding
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::vector)`,
          [
            args.documentId,
            versionId,
            args.userId,
            version,
            args.filename,
            chunk.content,
            chunk.pageStart,
            chunk.pageEnd,
            chunk.index,
            `[${vectors[index].join(',')}]`,
          ],
        );
      }
      await tx.query(
        `UPDATE documents
         SET status = 'ready',
             error = NULL,
             summary = $3,
             page_count = $4,
             current_version = $5,
             byte_size = $6,
             filename = $7,
             mime_type = $8,
             updated_at = now()
         WHERE id = $1 AND user_id = $2`,
        [
          args.documentId,
          args.userId,
          summary,
          extracted.pageCount,
          version,
          args.buffer.length,
          args.filename,
          args.mimeType,
        ],
      );
      const retired = await tx.query<{ storage_path: string }>(
        `SELECT storage_path FROM document_versions
         WHERE document_id = $1 AND user_id = $2 AND version < $3`,
        [args.documentId, args.userId, version],
      );
      if (version > 1) {
        await scrubDocumentAnswers(tx, args.userId, args.documentId, 'replaced');
        await tx.query(`DELETE FROM chunks WHERE document_id = $1 AND user_id = $2 AND version < $3`, [
          args.documentId,
          args.userId,
          version,
        ]);
        await tx.query(
          `DELETE FROM document_versions WHERE document_id = $1 AND user_id = $2 AND version < $3`,
          [args.documentId, args.userId, version],
        );
      }
      return retired.rows.map((row) => row.storage_path);
    });

    for (const retired of retiredPaths) {
      if (retired !== relativePath) await removeUpload(retired).catch(() => undefined);
    }
  } catch (error) {
    console.error(`Ingest failed for ${args.documentId}: ${error instanceof Error ? error.name : 'error'}`);
    await removeUpload(relativePath).catch(() => undefined);
    await failIngest(args.db, {
      userId: args.userId,
      documentId: args.documentId,
      version,
      previousVersion,
      message: publicIngestMessage(error),
    }).catch((failError) => {
      console.error(`Could not record ingest failure: ${failError instanceof Error ? failError.name : 'error'}`);
    });
  }
}
