import { createHash } from 'node:crypto';

/** The document ID for a person in `reviewerClaims` and `resortStaff`, so no email is stored. */
export function hashEmail(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase(), 'utf8').digest('hex');
}
