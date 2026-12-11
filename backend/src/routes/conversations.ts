import { Router } from 'express';
import { requireUser } from '../auth';
import { getDb } from '../db';
import { HttpError } from '../errors';
import { isUuid, readDocumentIds, routeId } from '../ids';
import { rateLimit } from '../rate-limit';
import { ask } from '../rag/answer';
import { completeAnswer, embedQuery } from '../rag/openai';
import { assertDocumentsOwned } from '../store/documents';
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  listMessages,
  updateConversationDocuments,
} from '../store/messages';
import { wrap } from './wrap';

export const conversationRouter = Router();
conversationRouter.use(requireUser);

conversationRouter.get(
  '/',
  wrap(async (req, res) => {
    const conversations = await listConversations(getDb(), req.userId as string);
    res.json({ conversations });
  }),
);

conversationRouter.post(
  '/',
  wrap(async (req, res) => {
    const userId = req.userId as string;
    const documentIds = readDocumentIds(req.body?.documentIds);
    await assertDocumentsOwned(getDb(), userId, documentIds);
    const conversation = await createConversation(getDb(), userId, documentIds);
    res.status(201).json({ conversation });
  }),
);

conversationRouter.get(
  '/:id',
  wrap(async (req, res) => {
    const conversationId = routeId(req.params.id);
    if (!isUuid(conversationId)) throw new HttpError(400, 'That chat id is not valid.');
    const userId = req.userId as string;
    const conversation = await getConversation(getDb(), userId, conversationId);
    if (!conversation) throw new HttpError(404, "That chat doesn't exist.");
    const messages = await listMessages(getDb(), userId, conversation.id);
    res.json({ conversation, messages });
  }),
);

conversationRouter.patch(
  '/:id',
  wrap(async (req, res) => {
    const conversationId = routeId(req.params.id);
    if (!isUuid(conversationId)) throw new HttpError(400, 'That chat id is not valid.');
    const userId = req.userId as string;
    const documentIds = readDocumentIds(req.body?.documentIds);
    await assertDocumentsOwned(getDb(), userId, documentIds);
    const conversation = await updateConversationDocuments(getDb(), userId, conversationId, documentIds);
    if (!conversation) throw new HttpError(404, "That chat doesn't exist.");
    res.json({ conversation });
  }),
);

conversationRouter.delete(
  '/:id',
  wrap(async (req, res) => {
    const conversationId = routeId(req.params.id);
    if (!isUuid(conversationId)) throw new HttpError(400, 'That chat id is not valid.');
    const deleted = await deleteConversation(getDb(), req.userId as string, conversationId);
    if (!deleted) throw new HttpError(404, "That chat doesn't exist.");
    res.json({ ok: true });
  }),
);

conversationRouter.post(
  '/:id/messages',
  wrap(async (req, res) => {
    const conversationId = routeId(req.params.id);
    if (!isUuid(conversationId)) throw new HttpError(400, 'That chat id is not valid.');
    const userId = req.userId as string;
    if (!rateLimit(`chat:${userId}`, 30, 60 * 1000)) {
      throw new HttpError(429, 'Too many questions. Wait a minute and try again.');
    }
    const question = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (question.length < 2 || question.length > 2000) {
      throw new HttpError(400, 'Ask a question between 2 and 2000 characters.');
    }
    const exchange = await ask({
      db: getDb(),
      userId,
      conversationId,
      question,
      embedQuery,
      complete: completeAnswer,
    });
    res.json(exchange);
  }),
);
