export const COMMON_COMMENTS: readonly string[] = [
  'Child car seat',
  'Traveling with a stroller',
  'Wheelchair assistance needed',
  'Extra or oversized luggage',
];

/**
 * Where the phrase is a sentence of its own, or -1. It isn't in "Child car seat needed", which the
 * guest wrote, so taking the phrase out would leave a stray "needed".
 */
function findComment(comments: string, phrase: string): number {
  let start = comments.indexOf(phrase);
  while (start !== -1) {
    const before = comments.slice(0, start);
    const after = comments.slice(start + phrase.length);
    if (/(^|[.!?\n])\s*$/.test(before) && /^\s*($|[.!?\n])/.test(after)) {
      return start;
    }
    start = comments.indexOf(phrase, start + 1);
  }
  return -1;
}

export function hasComment(comments: string, phrase: string): boolean {
  return findComment(comments, phrase) !== -1;
}

/** Adds the phrase as a sentence at the end, or takes it out if it is already there. */
export function toggleComment(comments: string, phrase: string): string {
  const start = findComment(comments, phrase);
  if (start !== -1) {
    const before = comments.slice(0, start).trimEnd();
    const after = comments
      .slice(start + phrase.length)
      .replace(/^\s*[.!?]+/, '')
      .trimStart();
    return before && after ? `${before} ${after}` : before + after;
  }

  const existing = comments.trimEnd();
  if (!existing) {
    return `${phrase}.`;
  }
  return `${existing}${/[.!?]$/.test(existing) ? '' : '.'} ${phrase}.`;
}
