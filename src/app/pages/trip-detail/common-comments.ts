export const COMMON_COMMENTS: readonly string[] = [
  'Child car seat needed',
  'Traveling with a stroller',
  'Wheelchair assistance needed',
  'Extra or oversized luggage',
];

/** Adds the phrase as a sentence at the end, or takes it out if it is already there. */
export function toggleComment(comments: string, phrase: string): string {
  const start = comments.indexOf(phrase);
  if (start !== -1) {
    const before = comments.slice(0, start).trimEnd();
    const after = comments
      .slice(start + phrase.length)
      .replace(/^\./, '')
      .trimStart();
    return before && after ? `${before} ${after}` : before + after;
  }

  const existing = comments.trimEnd();
  if (!existing) {
    return `${phrase}.`;
  }
  return `${existing}${/[.!?]$/.test(existing) ? '' : '.'} ${phrase}.`;
}
