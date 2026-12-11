const REFUSAL = "I can't find this in your documents.";

export function canonicalRefusal(): string {
  return REFUSAL;
}

function normalizeApostrophes(text: string): string {
  return text.replace(/[\u2018\u2019\u2032]/g, "'");
}

export function isRefusal(text: string): boolean {
  return /i can(?:not|'t) find this in your documents/i.test(normalizeApostrophes(text));
}

export function normalizeCitationMarkers(text: string, passageCount: number): string {
  return text.replace(/\((\d+)\)/g, (full, raw: string) => {
    const index = Number(raw);
    return index >= 1 && index <= passageCount ? `[${index}]` : full;
  });
}

export function citationIndexes(text: string, passageCount: number): number[] {
  const found = new Set<number>();
  for (const match of text.matchAll(/\[(\d+)\]/g)) {
    const index = Number(match[1]);
    if (index >= 1 && index <= passageCount) found.add(index);
  }
  return [...found];
}

export function stripInvalidMarkers(text: string, passageCount: number): string {
  return text
    .replace(/\[(\d+)\]/g, (full, raw: string) => {
      const index = Number(raw);
      return index >= 1 && index <= passageCount ? full : '';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function groundAnswer(
  raw: string,
  passageCount: number,
): { content: string; refused: boolean; indexes: number[] } {
  const normalized = normalizeCitationMarkers(raw.trim(), passageCount);
  if (isRefusal(normalized) || passageCount === 0) {
    return { content: REFUSAL, refused: true, indexes: [] };
  }
  const indexes = citationIndexes(normalized, passageCount);
  if (indexes.length === 0) {
    return { content: REFUSAL, refused: true, indexes: [] };
  }
  return {
    content: stripInvalidMarkers(normalized, passageCount),
    refused: false,
    indexes,
  };
}
