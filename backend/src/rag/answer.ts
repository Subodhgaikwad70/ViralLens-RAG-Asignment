import type { PGlite } from '@electric-sql/pglite';
import { HttpError } from '../errors';
import { excerptOf, locationLabel } from '../text/location';
import { listDocuments } from '../store/documents';
import { earlierQuestions, getConversation, saveExchange, chatTitle } from '../store/messages';
import type { Citation, MessageRecord } from '../types';
import { canonicalRefusal, groundAnswer } from './ground';
import { formatLibrary, isLibraryOverviewQuestion } from './library';
import { buildAnswerUser, ANSWER_SYSTEM } from './prompt';
import { retrieve, type Hit } from './retrieve';

const NEAREST_FLOOR = 0.22;

function citationsFromHits(hits: Hit[], indexes: number[] | null): Citation[] {
  const chosen = indexes
    ? indexes.map((index) => ({ hit: hits[index - 1], index })).filter((item) => item.hit)
    : hits.map((hit, offset) => ({ hit, index: offset + 1 }));
  return chosen.map(({ hit, index }) => ({
    index,
    chunkId: hit.id,
    documentId: hit.documentId,
    filename: hit.filename,
    mimeType: hit.mimeType,
    pageStart: hit.pageStart,
    pageEnd: hit.pageEnd,
    excerpt: excerptOf(hit.content),
    used: indexes !== null,
    location: locationLabel(hit.mimeType, hit.pageStart, hit.pageEnd),
  }));
}

function nearestUnused(hits: Hit[]): Citation[] {
  return citationsFromHits(
    [...hits].sort((a, b) => b.similarity - a.similarity).filter((hit) => hit.similarity >= NEAREST_FLOOR).slice(0, 2),
    null,
  ).map((citation, index) => ({ ...citation, index: index + 1, used: false }));
}

export async function ask(options: {
  db: PGlite;
  userId: string;
  conversationId: string;
  question: string;
  embedQuery: (text: string) => Promise<number[]>;
  complete: (system: string, user: string) => Promise<string>;
}): Promise<{ userMessage: MessageRecord; assistantMessage: MessageRecord }> {
  const conversation = await getConversation(options.db, options.userId, options.conversationId);
  if (!conversation) throw new HttpError(404, "That chat doesn't exist.");

  const documents = (await listDocuments(options.db, options.userId)).filter((doc) => doc.status === 'ready');
  const scoped =
    conversation.documentIds.length === 0
      ? documents
      : documents.filter((doc) => conversation.documentIds.includes(doc.id));
  const title = chatTitle(options.question);

  if (isLibraryOverviewQuestion(options.question)) {
    const answer = formatLibrary(scoped);
    return saveExchange(options.db, {
      userId: options.userId,
      conversationId: options.conversationId,
      question: options.question,
      answer,
      refused: false,
      confidence: 'high',
      title,
      citations: scoped.map((doc, index) => ({
        index: index + 1,
        chunkId: doc.id,
        documentId: doc.id,
        filename: doc.filename,
        mimeType: doc.mimeType,
        pageStart: 0,
        pageEnd: 0,
        excerpt: excerptOf(doc.summary || doc.filename),
        used: true,
        location: 'summary',
      })),
    });
  }

  const history = await earlierQuestions(options.db, options.userId, options.conversationId);
  const retrievalText = history.length > 0 ? `${history[history.length - 1]}\n${options.question}` : options.question;
  const embedding = await options.embedQuery(retrievalText);
  const found = await retrieve(options.db, {
    userId: options.userId,
    question: options.question,
    embedding,
    documentIds: conversation.documentIds.length > 0 ? conversation.documentIds : null,
  });

  if (found.decision === 'refuse') {
    return saveExchange(options.db, {
      userId: options.userId,
      conversationId: options.conversationId,
      question: options.question,
      answer: canonicalRefusal(),
      refused: true,
      confidence: 'none',
      title,
      citations: nearestUnused(found.hits),
    });
  }

  let modelText = '';
  try {
    modelText = await options.complete(
      ANSWER_SYSTEM,
      buildAnswerUser({
        filenames: scoped.map((doc) => doc.filename),
        passages: found.hits.map((hit) => ({
          filename: hit.filename,
          location: locationLabel(hit.mimeType, hit.pageStart, hit.pageEnd),
          content: hit.content,
        })),
        earlierQuestions: history,
        question: options.question,
      }),
    );
  } catch (error) {
    if (error instanceof HttpError) throw error;
    console.error(`Answer failed: ${error instanceof Error ? error.name : 'error'}`);
    throw new HttpError(502, 'The model request failed. Your question was not saved. Try again.');
  }

  const grounded = groundAnswer(modelText, found.hits.length);
  if (grounded.refused) {
    return saveExchange(options.db, {
      userId: options.userId,
      conversationId: options.conversationId,
      question: options.question,
      answer: grounded.content,
      refused: true,
      confidence: 'none',
      title,
      citations: nearestUnused(found.hits),
    });
  }

  return saveExchange(options.db, {
    userId: options.userId,
    conversationId: options.conversationId,
    question: options.question,
    answer: grounded.content,
    refused: false,
    confidence: found.decision === 'high' ? 'high' : 'partial',
    title,
    citations: citationsFromHits(found.hits, grounded.indexes),
  });
}
