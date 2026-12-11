import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import type { Sql } from '../db';
import { asString, iso, parseJson } from '../json';
import type { Citation, ConversationRecord, MessageRecord } from '../types';

type ConversationRow = {
  id: string;
  title: string;
  document_ids: unknown;
  created_at: unknown;
  updated_at: unknown;
};

type MessageRow = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  refused: boolean;
  confidence: MessageRecord['confidence'];
  citations: unknown;
  created_at: unknown;
};

export function removedAnswer(reason: 'deleted' | 'replaced'): string {
  if (reason === 'deleted') {
    return 'This answer was removed because its source document was deleted.';
  }
  return 'This answer was removed because a newer version replaced the document it came from. Ask again to use the current file.';
}

function mapConversation(row: ConversationRow): ConversationRecord {
  const ids = parseJson<unknown>(row.document_ids, []);
  return {
    id: asString(row.id),
    title: asString(row.title),
    documentIds: Array.isArray(ids) ? ids.map((id) => String(id)) : [],
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapMessage(row: MessageRow): MessageRecord {
  const citations = parseJson<Citation[]>(row.citations, []);
  return {
    id: asString(row.id),
    role: row.role,
    content: asString(row.content),
    refused: Boolean(row.refused),
    confidence: row.confidence ?? 'none',
    citations: Array.isArray(citations) ? citations : [],
    createdAt: iso(row.created_at),
  };
}

export async function createConversation(
  db: Sql,
  userId: string,
  documentIds: string[],
): Promise<ConversationRecord> {
  const result = await db.query<ConversationRow>(
    `INSERT INTO conversations (user_id, title, document_ids)
     VALUES ($1, 'New chat', $2::jsonb)
     RETURNING id, title, document_ids, created_at, updated_at`,
    [userId, JSON.stringify(documentIds)],
  );
  return mapConversation(result.rows[0]);
}

export async function listConversations(db: Sql, userId: string): Promise<ConversationRecord[]> {
  const result = await db.query<ConversationRow>(
    `SELECT id, title, document_ids, created_at, updated_at
     FROM conversations WHERE user_id = $1 ORDER BY updated_at DESC`,
    [userId],
  );
  return result.rows.map(mapConversation);
}

export async function getConversation(
  db: Sql,
  userId: string,
  conversationId: string,
): Promise<ConversationRecord | null> {
  const result = await db.query<ConversationRow>(
    `SELECT id, title, document_ids, created_at, updated_at
     FROM conversations WHERE id = $1 AND user_id = $2`,
    [conversationId, userId],
  );
  return result.rows[0] ? mapConversation(result.rows[0]) : null;
}

export async function updateConversationDocuments(
  db: Sql,
  userId: string,
  conversationId: string,
  documentIds: string[],
): Promise<ConversationRecord | null> {
  const result = await db.query<ConversationRow>(
    `UPDATE conversations
     SET document_ids = $3::jsonb, updated_at = now()
     WHERE id = $1 AND user_id = $2
     RETURNING id, title, document_ids, created_at, updated_at`,
    [conversationId, userId, JSON.stringify(documentIds)],
  );
  return result.rows[0] ? mapConversation(result.rows[0]) : null;
}

export async function deleteConversation(db: Sql, userId: string, conversationId: string): Promise<boolean> {
  const result = await db.query(
    `DELETE FROM conversations WHERE id = $1 AND user_id = $2 RETURNING id`,
    [conversationId, userId],
  );
  return result.rows.length > 0;
}

export async function listMessages(db: Sql, userId: string, conversationId: string): Promise<MessageRecord[]> {
  const result = await db.query<MessageRow>(
    `SELECT id, role, content, refused, confidence, citations, created_at
     FROM messages
     WHERE conversation_id = $1 AND user_id = $2
     ORDER BY created_at ASC`,
    [conversationId, userId],
  );
  return result.rows.map(mapMessage);
}

export async function earlierQuestions(db: Sql, userId: string, conversationId: string): Promise<string[]> {
  const result = await db.query<{ content: string }>(
    `SELECT content FROM messages
     WHERE conversation_id = $1 AND user_id = $2 AND role = 'user'
     ORDER BY created_at DESC
     LIMIT 4`,
    [conversationId, userId],
  );
  return result.rows.map((row) => asString(row.content)).reverse();
}

export async function saveExchange(
  db: PGlite,
  input: {
    userId: string;
    conversationId: string;
    question: string;
    answer: string;
    refused: boolean;
    confidence: MessageRecord['confidence'];
    citations: Citation[];
    title: string | null;
  },
): Promise<{ userMessage: MessageRecord; assistantMessage: MessageRecord }> {
  const userMessageId = randomUUID();
  const assistantMessageId = randomUUID();
  return db.transaction(async (tx) => {
    const userResult = await tx.query<MessageRow>(
      `INSERT INTO messages (id, conversation_id, user_id, role, content, refused, confidence, citations)
       VALUES ($1, $2, $3, 'user', $4, false, 'none', '[]'::jsonb)
       RETURNING id, role, content, refused, confidence, citations, created_at`,
      [userMessageId, input.conversationId, input.userId, input.question],
    );
    const assistantResult = await tx.query<MessageRow>(
      `INSERT INTO messages (id, conversation_id, user_id, role, content, refused, confidence, citations)
       VALUES ($1, $2, $3, 'assistant', $4, $5, $6, $7::jsonb)
       RETURNING id, role, content, refused, confidence, citations, created_at`,
      [
        assistantMessageId,
        input.conversationId,
        input.userId,
        input.answer,
        input.refused,
        input.confidence,
        JSON.stringify(input.citations),
      ],
    );
    if (input.title) {
      await tx.query(
        `UPDATE conversations SET title = $3, updated_at = now() WHERE id = $1 AND user_id = $2 AND title = 'New chat'`,
        [input.conversationId, input.userId, input.title],
      );
    } else {
      await tx.query(`UPDATE conversations SET updated_at = now() WHERE id = $1 AND user_id = $2`, [
        input.conversationId,
        input.userId,
      ]);
    }
    return {
      userMessage: mapMessage(userResult.rows[0]),
      assistantMessage: mapMessage(assistantResult.rows[0]),
    };
  });
}

export async function scrubDocumentAnswers(
  db: Sql,
  userId: string,
  documentId: string,
  reason: 'deleted' | 'replaced',
): Promise<void> {
  await db.query(
    `UPDATE messages
     SET content = $3, citations = '[]'::jsonb, refused = true, confidence = 'none'
     WHERE user_id = $1
       AND role = 'assistant'
       AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(citations) AS elem
         WHERE elem->>'documentId' = $2
       )`,
    [userId, documentId, removedAnswer(reason)],
  );
}

export async function removeDocumentFromConversations(
  db: Sql,
  userId: string,
  documentId: string,
): Promise<void> {
  const rows = await db.query<{ id: string; document_ids: unknown }>(
    `SELECT id, document_ids FROM conversations WHERE user_id = $1`,
    [userId],
  );
  for (const row of rows.rows) {
    const ids = parseJson<unknown>(row.document_ids, []);
    if (!Array.isArray(ids) || !ids.map(String).includes(documentId)) continue;
    const next = ids.map(String).filter((id) => id !== documentId);
    await db.query(`UPDATE conversations SET document_ids = $2::jsonb WHERE id = $1 AND user_id = $3`, [
      row.id,
      JSON.stringify(next),
      userId,
    ]);
  }
}

export function chatTitle(question: string): string {
  const compact = question.replace(/\s+/g, ' ').trim();
  return compact.length <= 80 ? compact : `${compact.slice(0, 77)}…`;
}
