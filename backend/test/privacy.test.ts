import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ingestDocument } from '../src/docs/pipeline';
import { openMemoryDatabase } from '../src/db';
import { EMBEDDING_DIMS } from '../src/env';
import { recoverInterrupted } from '../src/migrate';
import { removeUpload } from '../src/paths';
import { canonicalRefusal } from '../src/rag/ground';
import { ask } from '../src/rag/answer';
import { beginReplace, beginUpload, deleteDocument, getDocument } from '../src/store/documents';

let db: PGlite;

beforeAll(async () => {
  db = await openMemoryDatabase();
});

afterAll(async () => {
  await db.close();
});

function vector(hot: number): number[] {
  return Array.from({ length: EMBEDDING_DIMS }, (_, index) => (index === hot ? 1 : 0));
}

function literal(values: number[]): string {
  return `[${values.join(',')}]`;
}

async function createUser(email: string): Promise<string> {
  const id = randomUUID();
  await db.query(`INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'x')`, [id, email]);
  return id;
}

async function insertChunk(input: {
  userId: string;
  documentId?: string;
  filename: string;
  content: string;
  embedding: number[];
  version: number;
  currentVersion: number;
  status?: string;
}): Promise<string> {
  const documentId = input.documentId ?? randomUUID();
  if (!input.documentId) {
    await db.query(
      `INSERT INTO documents (id, user_id, filename, mime_type, status, current_version, byte_size, summary)
       VALUES ($1, $2, $3, 'text/plain', $4, $5, 12, 'A private summary.')`,
      [documentId, input.userId, input.filename, input.status ?? 'ready', input.currentVersion],
    );
  }
  const versionId = randomUUID();
  await db.query(
    `INSERT INTO document_versions (id, document_id, user_id, version, storage_path, byte_size)
     VALUES ($1, $2, $3, $4, $5, 12)`,
    [versionId, documentId, input.userId, input.version, `files/${input.userId}/${versionId}`],
  );
  await db.query(
    `INSERT INTO chunks (
       document_id, version_id, user_id, version, filename, content, page_start, page_end, chunk_index, embedding
     ) VALUES ($1, $2, $3, $4, $5, $6, 1, 1, 0, $7::vector)`,
    [documentId, versionId, input.userId, input.version, input.filename, input.content, literal(input.embedding)],
  );
  return documentId;
}

async function createChat(userId: string): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO conversations (id, user_id, title, document_ids) VALUES ($1, $2, 'New chat', '[]'::jsonb)`,
    [id, userId],
  );
  return id;
}

describe('retrieval privacy', () => {
  it('does not retrieve another user, even when their chunk is an equal match', async () => {
    const userA = await createUser('a@example.com');
    const userB = await createUser('b@example.com');
    await insertChunk({
      userId: userA,
      filename: 'a.txt',
      content: 'The cancellation window is fourteen days.',
      embedding: vector(0),
      version: 1,
      currentVersion: 1,
    });
    await insertChunk({
      userId: userB,
      filename: 'b.txt',
      content: 'USER_B_SECRET_CLAUSE allows unlimited access.',
      embedding: vector(0),
      version: 1,
      currentVersion: 1,
    });
    const conversationId = await createChat(userA);
    let prompt = '';
    const result = await ask({
      db,
      userId: userA,
      conversationId,
      question: 'How long is the cancellation window?',
      embedQuery: async () => vector(0),
      complete: async (_system, user) => {
        prompt = user;
        return 'The cancellation window is fourteen days. [1]';
      },
    });
    expect(prompt).toContain('fourteen days');
    expect(prompt).not.toContain('USER_B_SECRET_CLAUSE');
    expect(result.assistantMessage.content).toContain('fourteen days');
    expect(result.assistantMessage.content).not.toContain('USER_B_SECRET_CLAUSE');
    expect(result.assistantMessage.citations[0]?.filename).toBe('a.txt');
    expect(result.assistantMessage.citations[0]?.used).toBe(true);
  });

  it('does not keep an uncited model answer', async () => {
    const userId = await createUser('uncited@example.com');
    await insertChunk({
      userId,
      filename: 'policy.txt',
      content: 'Exports stay available for thirty days.',
      embedding: vector(1),
      version: 1,
      currentVersion: 1,
    });
    const conversationId = await createChat(userId);
    let called = false;
    const result = await ask({
      db,
      userId,
      conversationId,
      question: 'How long are exports kept?',
      embedQuery: async () => vector(1),
      complete: async () => {
        called = true;
        return 'Exports last ninety days and include a free pony.';
      },
    });
    expect(called).toBe(true);
    expect(result.assistantMessage.refused).toBe(true);
    expect(result.assistantMessage.content).toBe(canonicalRefusal());
    expect(result.assistantMessage.content).not.toContain('pony');
    expect(JSON.stringify(result.assistantMessage.citations)).not.toContain('pony');
  });

  it('answers from the current version and not the replaced one', async () => {
    const userId = await createUser('versions@example.com');
    const documentId = await insertChunk({
      userId,
      filename: 'order.txt',
      content: 'OLD_VERSION_SECRET says the window is fourteen days.',
      embedding: vector(2),
      version: 1,
      currentVersion: 2,
    });
    await insertChunk({
      userId,
      documentId,
      filename: 'order.txt',
      content: 'NEW_VERSION_TEXT says the window is seven days.',
      embedding: vector(2),
      version: 2,
      currentVersion: 2,
    });
    const conversationId = await createChat(userId);
    let prompt = '';
    const result = await ask({
      db,
      userId,
      conversationId,
      question: 'What does the current order say about the window?',
      embedQuery: async () => vector(2),
      complete: async (_system, user) => {
        prompt = user;
        return 'The window is seven days. [1]';
      },
    });
    expect(prompt).toContain('NEW_VERSION_TEXT');
    expect(prompt).not.toContain('OLD_VERSION_SECRET');
    expect(result.assistantMessage.content).not.toContain('OLD_VERSION_SECRET');
  });

  it('deletes answers that were drawn from a deleted document', async () => {
    const userId = await createUser('delete@example.com');
    const documentId = await insertChunk({
      userId,
      filename: 'secret.txt',
      content: 'The internal code is PURPLE-19.',
      embedding: vector(3),
      version: 1,
      currentVersion: 1,
    });
    const conversationId = await createChat(userId);
    const messageId = randomUUID();
    await db.query(
      `INSERT INTO messages (id, conversation_id, user_id, role, content, refused, confidence, citations)
       VALUES ($1, $2, $3, 'assistant', $4, false, 'high', $5::jsonb)`,
      [
        messageId,
        conversationId,
        userId,
        'The internal code is PURPLE-19.',
        JSON.stringify([
          {
            index: 1,
            chunkId: randomUUID(),
            documentId,
            filename: 'secret.txt',
            mimeType: 'text/plain',
            pageStart: 1,
            pageEnd: 1,
            excerpt: 'The internal code is PURPLE-19.',
            used: true,
            location: 'section 1',
          },
        ]),
      ],
    );
    await deleteDocument(db, userId, documentId);
    const messages = await db.query<{ content: string; citations: unknown }>(
      `SELECT content, citations FROM messages WHERE id = $1`,
      [messageId],
    );
    const chunks = await db.query(`SELECT id FROM chunks WHERE document_id = $1`, [documentId]);
    const docs = await db.query(`SELECT id FROM documents WHERE id = $1`, [documentId]);
    expect(messages.rows[0]?.content).toContain('source document was deleted');
    expect(JSON.stringify(messages.rows[0]?.citations)).not.toContain('PURPLE-19');
    expect(messages.rows[0]?.content).not.toContain('PURPLE-19');
    expect(chunks.rows).toHaveLength(0);
    expect(docs.rows).toHaveLength(0);
  });

  it('indexes a file, then drops the old version on replace', async () => {
    const userId = await createUser('ingest@example.com');
    const created = await beginUpload(db, userId, 'policy.txt', 'text/plain');
    const embed = async (texts: string[]) => texts.map(() => vector(6));
    await ingestDocument({
      db,
      userId,
      documentId: created.id,
      buffer: Buffer.from('OLD_PIPELINE_TEXT says the notice period is 14 days.'),
      filename: 'policy.txt',
      kind: 'txt',
      mimeType: 'text/plain',
      embed,
      summarize: async () => 'A policy about the notice period.',
    });
    const ready = await getDocument(db, userId, created.id);
    expect(ready?.status).toBe('ready');
    expect(ready?.currentVersion).toBe(1);
    expect(ready?.summary).toContain('notice period');
    expect(ready?.chunkCount).toBeGreaterThan(0);

    const conversationId = await createChat(userId);
    const messageId = randomUUID();
    await db.query(
      `INSERT INTO messages (id, conversation_id, user_id, role, content, citations)
       VALUES ($1, $2, $3, 'assistant', 'The notice period is 14 days.', $4::jsonb)`,
      [
        messageId,
        conversationId,
        userId,
        JSON.stringify([{ documentId: created.id, excerpt: 'OLD_PIPELINE_TEXT says the notice period is 14 days.' }]),
      ],
    );

    await beginReplace(db, userId, created.id);
    await ingestDocument({
      db,
      userId,
      documentId: created.id,
      buffer: Buffer.from('NEW_PIPELINE_TEXT says the notice period is 7 days.'),
      filename: 'policy-v2.txt',
      kind: 'txt',
      mimeType: 'text/plain',
      embed,
      summarize: async () => 'A revised policy. The notice period changed.',
    });
    const chunks = await db.query<{ content: string }>(`SELECT content FROM chunks WHERE document_id = $1`, [created.id]);
    const message = await db.query<{ content: string }>(`SELECT content FROM messages WHERE id = $1`, [messageId]);
    const replaced = await getDocument(db, userId, created.id);
    expect(replaced?.currentVersion).toBe(2);
    expect(replaced?.filename).toBe('policy-v2.txt');
    expect(chunks.rows.map((row) => row.content).join('\n')).toContain('NEW_PIPELINE_TEXT');
    expect(chunks.rows.map((row) => row.content).join('\n')).not.toContain('OLD_PIPELINE_TEXT');
    expect(message.rows[0]?.content).toContain('newer version replaced');
    expect(message.rows[0]?.content).not.toContain('OLD_PIPELINE_TEXT');

    const paths = await deleteDocument(db, userId, created.id);
    for (const relativePath of paths) await removeUpload(relativePath);
  });

  it('drops an interrupted replacement and keeps the committed version', async () => {
    const userId = await createUser('recover@example.com');
    const documentId = await insertChunk({
      userId,
      filename: 'handbook.txt',
      content: 'Committed clause stays.',
      embedding: vector(4),
      version: 1,
      currentVersion: 1,
      status: 'processing',
    });
    await insertChunk({
      userId,
      documentId,
      filename: 'handbook.txt',
      content: 'INTERRUPTED_PARTIAL_TEXT',
      embedding: vector(4),
      version: 2,
      currentVersion: 1,
    });
    await db.query(`UPDATE documents SET status = 'processing' WHERE id = $1`, [documentId]);
    await recoverInterrupted(db);
    const chunks = await db.query<{ content: string }>(`SELECT content FROM chunks WHERE document_id = $1`, [
      documentId,
    ]);
    const doc = await db.query<{ status: string; current_version: number }>(
      `SELECT status, current_version FROM documents WHERE id = $1`,
      [documentId],
    );
    expect(chunks.rows.map((row) => row.content)).toEqual(['Committed clause stays.']);
    expect(doc.rows[0]?.status).toBe('ready');
    expect(doc.rows[0]?.current_version).toBe(1);
  });
});
