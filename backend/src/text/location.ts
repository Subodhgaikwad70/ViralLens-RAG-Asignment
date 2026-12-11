export function locationLabel(mimeType: string, pageStart: number, pageEnd: number): string {
  const pdf = mimeType === 'application/pdf';
  if (pageStart <= 0) return 'summary';
  if (pageStart === pageEnd) return pdf ? `p. ${pageStart}` : `section ${pageStart}`;
  return pdf ? `pp. ${pageStart}–${pageEnd}` : `sections ${pageStart}–${pageEnd}`;
}

export function excerptOf(content: string): string {
  const trimmed = content.trim();
  if (trimmed.length <= 2500) return trimmed;
  return `${trimmed.slice(0, 2500)}…`;
}
