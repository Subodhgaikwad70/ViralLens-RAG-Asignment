import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import { requireUser } from '../auth';
import { getDb } from '../db';
import { ingestDocument } from '../docs/pipeline';
import { HttpError } from '../errors';
import { isUuid, routeId } from '../ids';
import { removeUpload } from '../paths';
import { enqueue } from '../queue';
import { rateLimit } from '../rate-limit';
import { embedTexts, summarizeDocument } from '../rag/openai';
import { beginReplace, beginUpload, deleteDocument, getDocument, listDocuments } from '../store/documents';
import { kindFromFilename, mimeForKind } from '../text/extract';
import { wrap } from './wrap';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
});

function cleanFilename(name: string): string {
  const base = name.replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = path.basename(base).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 180);
  if (!cleaned || cleaned === '.' || cleaned === '..') throw new HttpError(400, 'That file needs a name.');
  return cleaned;
}

export const documentRouter = Router();
documentRouter.use(requireUser);

documentRouter.get(
  '/',
  wrap(async (req, res) => {
    const documents = await listDocuments(getDb(), req.userId as string);
    res.json({ documents });
  }),
);

documentRouter.get(
  '/:id',
  wrap(async (req, res) => {
    const documentId = routeId(req.params.id);
    if (!isUuid(documentId)) throw new HttpError(400, 'That document id is not valid.');
    const document = await getDocument(getDb(), req.userId as string, documentId);
    if (!document) throw new HttpError(404, "That document doesn't exist.");
    res.json({ document });
  }),
);

documentRouter.post(
  '/',
  upload.single('file'),
  wrap(async (req, res) => {
    const userId = req.userId as string;
    if (!rateLimit(`upload:${userId}`, 15, 10 * 60 * 1000)) {
      throw new HttpError(429, 'Too many uploads. Wait a few minutes and try again.');
    }
    if (!req.file) throw new HttpError(400, 'Choose a file to upload.');
    const filename = cleanFilename(req.file.originalname || 'document');
    const kind = kindFromFilename(filename);
    if (!kind) throw new HttpError(400, 'Upload a PDF, Word (.docx), Markdown, text, or CSV file.');
    const mimeType = mimeForKind(kind);
    const replaceId =
      typeof req.body?.replaceDocumentId === 'string' && req.body.replaceDocumentId
        ? req.body.replaceDocumentId
        : null;
    if (replaceId && !isUuid(replaceId)) throw new HttpError(400, 'That document id is not valid.');

    const db = getDb();
    const document = replaceId
      ? await beginReplace(db, userId, replaceId)
      : await beginUpload(db, userId, filename, mimeType);
    const buffer = Buffer.from(req.file.buffer);
    enqueue(() =>
      ingestDocument({
        db: getDb(),
        userId,
        documentId: document.id,
        buffer,
        filename,
        kind,
        mimeType,
        embed: embedTexts,
        summarize: summarizeDocument,
      }),
    );
    res.status(202).json({ document });
  }),
);

documentRouter.delete(
  '/:id',
  wrap(async (req, res) => {
    const documentId = routeId(req.params.id);
    if (!isUuid(documentId)) throw new HttpError(400, 'That document id is not valid.');
    const paths = await deleteDocument(getDb(), req.userId as string, documentId);
    for (const relativePath of paths) {
      await removeUpload(relativePath).catch(() => undefined);
    }
    res.json({ ok: true });
  }),
);
