import { judgeEvidence, type EvidenceDecision } from './evidence';
import type { Sql } from '../db';
import { asNumber, asString } from '../json';

export const VECTOR_SQL = `
SELECT
  c.id,
  c.document_id,
  c.content,
  c.page_start,
  c.page_end,
  d.filename,
  d.mime_type,
  1 - (c.embedding <=> $2::vector) AS similarity
FROM chunks c
JOIN documents d ON d.id = c.document_id AND d.user_id = c.user_id
WHERE c.user_id = $1::uuid
  AND d.status = 'ready'
  AND d.current_version > 0
  AND c.version = d.current_version
`;

export const FTS_SQL = `
SELECT
  c.id,
  c.document_id,
  c.content,
  c.page_start,
  c.page_end,
  d.filename,
  d.mime_type,
  ts_rank_cd(c.tsv, plainto_tsquery('english', $2)) AS fts_score
FROM chunks c
JOIN documents d ON d.id = c.document_id AND d.user_id = c.user_id
WHERE c.user_id = $1::uuid
  AND d.status = 'ready'
  AND d.current_version > 0
  AND c.version = d.current_version
  AND c.tsv @@ plainto_tsquery('english', $2)
`;

export type Hit = {
  id: string;
  documentId: string;
  content: string;
  pageStart: number;
  pageEnd: number;
  filename: string;
  mimeType: string;
  similarity: number;
  ftsScore: number;
  score: number;
};

export type Retrieval = {
  hits: Hit[];
  bestSimilarity: number;
  bestFts: number;
  decision: EvidenceDecision;
};

type Row = {
  id: string;
  document_id: string;
  content: string;
  page_start: number;
  page_end: number;
  filename: string;
  mime_type: string;
  similarity?: number | string;
  fts_score?: number | string;
};

function scopeClause(documentIds: string[] | null, params: unknown[]): string {
  if (!documentIds || documentIds.length === 0) return '';
  const placeholders = documentIds.map((id) => {
    params.push(id);
    return `$${params.length}::uuid`;
  });
  return ` AND c.document_id IN (${placeholders.join(', ')})`;
}

function mapRow(row: Row, similarity: number, ftsScore: number): Hit {
  return {
    id: asString(row.id),
    documentId: asString(row.document_id),
    content: asString(row.content),
    pageStart: asNumber(row.page_start),
    pageEnd: asNumber(row.page_end),
    filename: asString(row.filename),
    mimeType: asString(row.mime_type),
    similarity,
    ftsScore,
    score: 0,
  };
}

export async function retrieve(
  db: Sql,
  input: { userId: string; question: string; embedding: number[]; documentIds: string[] | null },
): Promise<Retrieval> {
  if (!input.userId) throw new Error('userId is required for retrieval');
  const vector = `[${input.embedding.join(',')}]`;
  const vectorParams: unknown[] = [input.userId, vector];
  const ftsParams: unknown[] = [input.userId, input.question];
  const vectorScope = scopeClause(input.documentIds, vectorParams);
  const ftsScope = scopeClause(input.documentIds, ftsParams);

  const vectorResult = await db.query<Row>(
    `${VECTOR_SQL}${vectorScope} ORDER BY c.embedding <=> $2::vector LIMIT 20`,
    vectorParams,
  );

  let ftsRows: Row[] = [];
  try {
    const ftsResult = await db.query<Row>(
      `${FTS_SQL}${ftsScope} ORDER BY fts_score DESC LIMIT 20`,
      ftsParams,
    );
    ftsRows = ftsResult.rows;
  } catch {
    ftsRows = [];
  }

  const byId = new Map<string, Hit>();
  const rrf = 60;
  vectorResult.rows.forEach((row, index) => {
    const hit = mapRow(row, asNumber(row.similarity), 0);
    hit.score = 1 / (rrf + index + 1);
    byId.set(hit.id, hit);
  });
  ftsRows.forEach((row, index) => {
    const existing = byId.get(asString(row.id));
    const lexical = 1 / (rrf + index + 1);
    if (existing) {
      existing.ftsScore = asNumber(row.fts_score);
      existing.score += lexical;
    } else {
      const hit = mapRow(row, 0, asNumber(row.fts_score));
      hit.score = lexical;
      byId.set(hit.id, hit);
    }
  });

  const hits = [...byId.values()].sort((a, b) => b.score - a.score).slice(0, 6);
  const bestSimilarity = vectorResult.rows.reduce((best, row) => Math.max(best, asNumber(row.similarity)), 0);
  const bestFts = ftsRows.reduce((best, row) => Math.max(best, asNumber(row.fts_score)), 0);
  return {
    hits,
    bestSimilarity,
    bestFts,
    decision: judgeEvidence({ hitCount: hits.length, bestSimilarity, bestFts }),
  };
}
