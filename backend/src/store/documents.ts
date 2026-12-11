import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import type { Sql } from '../db';
import { HttpError } from '../errors';
import { asNullableString, asNumber, asString, iso } from '../json';
import { removeDocumentFromConversations, scrubDocumentAnswers } from './messages';
import type { DocumentRecord, DocumentStatus } from '../types';

type DocumentRow = {
  id: string;
  filename: string;
  mime_type: string;
  status: DocumentStatus;
  error: string | null;
  summary: string | null;
  page_count: number | null;
  current_version: number;
  byte_size: number | null;
  chunk_count: number | string;
  created_at: unknown;
  updated_at: unknown;
};

const SELECT_DOCUMENTS = `
SELECT
  d.id,
  d.filename,
  d.mime_type,
  d.status,
  d.error,
  d.summary,
  d.page_count,
  d.current_version,
  d.byte_size,
  d.created_at,
  d.updated_at,
  (
    SELECT count(*)::int FROM chunks c
    WHERE c.document_id = d.id AND c.user_id = d.user_id AND c.version = d.current_version
  ) AS chunk_count
FROM documents d
`;

function mapDocument(row: DocumentRow): DocumentRecord {
  return {
    id: asString(row.id),
    filename: asString(row.filename),
    mimeType: asString(row.mime_type),
    status: row.status,
    error: asNullableString(row.error),
    summary: asNullableString(row.summary),
    pageCount: row.page_count == null ? null : asNumber(row.page_count),
    currentVersion: asNumber(row.current_version),
    byteSize: row.byte_size == null ? null : asNumber(row.byte_size),
    chunkCount: asNumber(row.chunk_count),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export async function listDocuments(db: Sql, userId: string): Promise<DocumentRecord[]> {
  const result = await db.query<DocumentRow>(
    `${SELECT_DOCUMENTS} WHERE d.user_id = $1 ORDER BY d.updated_at DESC`,
    [userId],
  );
  return result.rows.map(mapDocument);
}

export async function getDocument(db: Sql, userId: string, documentId: string): Promise<DocumentRecord | null> {
  const result = await db.query<DocumentRow>(`${SELECT_DOCUMENTS} WHERE d.id = $1 AND d.user_id = $2`, [
    documentId,
    userId,
  ]);
  return result.rows[0] ? mapDocument(result.rows[0]) : null;
}

export async function countDocuments(db: Sql, userId: string): Promise<number> {
  const result = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM documents WHERE user_id = $1`,
    [userId],
  );
  return asNumber(result.rows[0]?.count);
}

export async function assertDocumentsOwned(db: Sql, userId: string, documentIds: string[]): Promise<void> {
  if (documentIds.length === 0) return;
  const params: unknown[] = [userId, ...documentIds];
  const placeholders = documentIds.map((_, index) => `$${index + 2}::uuid`).join(', ');
  const result = await db.query<{ id: string }>(
    `SELECT id FROM documents WHERE user_id = $1 AND id IN (${placeholders})`,
    params,
  );
  if (result.rows.length !== documentIds.length) {
    throw new HttpError(400, 'One of those documents is not in your library.');
  }
}

export async function beginUpload(
  db: Sql,
  userId: string,
  filename: string,
  mimeType: string,
): Promise<DocumentRecord> {
  const count = await countDocuments(db, userId);
  if (count >= 50) {
    throw new HttpError(400, 'This account can hold 50 documents. Delete one before uploading another.');
  }
  const id = randomUUID();
  await db.query(
    `INSERT INTO documents (id, user_id, filename, mime_type, status, current_version)
     VALUES ($1, $2, $3, $4, 'processing', 0)`,
    [id, userId, filename, mimeType],
  );
  const created = await getDocument(db, userId, id);
  if (!created) throw new HttpError(500, 'The document record was not created.');
  return created;
}

export async function beginReplace(db: Sql, userId: string, documentId: string): Promise<DocumentRecord> {
  const existing = await getDocument(db, userId, documentId);
  if (!existing) throw new HttpError(404, "That document doesn't exist.");
  if (existing.status === 'processing') {
    throw new HttpError(409, 'Wait until the current upload finishes before replacing it.');
  }
  await db.query(
    `UPDATE documents SET status = 'processing', error = NULL, updated_at = now() WHERE id = $1 AND user_id = $2`,
    [documentId, userId],
  );
  const updated = await getDocument(db, userId, documentId);
  if (!updated) throw new HttpError(404, "That document doesn't exist.");
  return updated;
}

export async function deleteDocument(db: PGlite, userId: string, documentId: string): Promise<string[]> {
  return db.transaction(async (tx) => {
    const existing = await getDocument(tx, userId, documentId);
    if (!existing) throw new HttpError(404, "That document doesn't exist.");
    const versions = await tx.query<{ storage_path: string }>(
      `SELECT storage_path FROM document_versions WHERE document_id = $1 AND user_id = $2`,
      [documentId, userId],
    );
    await scrubDocumentAnswers(tx, userId, documentId, 'deleted');
    await removeDocumentFromConversations(tx, userId, documentId);
    await tx.query(`DELETE FROM documents WHERE id = $1 AND user_id = $2`, [documentId, userId]);
    return versions.rows.map((row) => asString(row.storage_path));
  });
}

export async function listVersionPaths(db: Sql): Promise<string[]> {
  const result = await db.query<{ storage_path: string }>(`SELECT storage_path FROM document_versions`);
  return result.rows.map((row) => asString(row.storage_path));
}
