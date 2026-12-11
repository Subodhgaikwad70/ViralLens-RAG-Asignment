export type EvidenceDecision = 'refuse' | 'partial' | 'high';

const SIMILARITY_FLOOR = 0.32;
const SIMILARITY_WITH_KEYWORDS = 0.22;
const KEYWORD_FLOOR = 0.02;
const HIGH_SIMILARITY = 0.45;
const HIGH_KEYWORD = 0.08;

export function judgeEvidence(input: {
  hitCount: number;
  bestSimilarity: number;
  bestFts: number;
}): EvidenceDecision {
  if (input.hitCount === 0) return 'refuse';
  const semantic = input.bestSimilarity >= SIMILARITY_FLOOR;
  const lexicalAgrees = input.bestFts >= KEYWORD_FLOOR && input.bestSimilarity >= SIMILARITY_WITH_KEYWORDS;
  if (!semantic && !lexicalAgrees) return 'refuse';
  if (input.bestSimilarity >= HIGH_SIMILARITY || input.bestFts >= HIGH_KEYWORD) return 'high';
  return 'partial';
}
