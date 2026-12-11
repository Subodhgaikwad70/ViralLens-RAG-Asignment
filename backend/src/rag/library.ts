const OVERVIEW = [
  /^what (documents|files) do i have\??$/i,
  /^what have i uploaded\??$/i,
  /^list( all)?( of)? my (documents|files)\??$/i,
  /^what('s| is) in my (library|documents|files)\??$/i,
  /^what documents are in my library\??$/i,
];

export function isLibraryOverviewQuestion(question: string): boolean {
  const text = question.trim().replace(/\s+/g, ' ');
  return OVERVIEW.some((pattern) => pattern.test(text));
}

export function formatLibrary(
  docs: { filename: string; currentVersion: number; summary: string | null }[],
): string {
  if (docs.length === 0) {
    return "You don't have any documents in this search yet. Upload one, and Folio will read it before answering.";
  }
  const lines = docs.map((doc) => {
    const summary = doc.summary?.trim() || 'No summary was produced for this file.';
    return `• ${doc.filename} (version ${doc.currentVersion}): ${summary}`;
  });
  return `You have ${docs.length} document${docs.length === 1 ? '' : 's'} in this search.\n\n${lines.join('\n\n')}`;
}
