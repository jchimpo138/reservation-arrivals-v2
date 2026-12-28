import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Finds the Firebase project to act on: an explicit id, then `GCLOUD_PROJECT` (which the Firebase
 * CLI sets for predeploy hooks), then the default project in `.firebaserc`.
 */
export function resolveProjectId(rootDir, explicitId) {
  const requested = explicitId?.trim() || process.env.GCLOUD_PROJECT?.trim();
  if (requested) {
    return requested;
  }
  const rcPath = resolve(rootDir, '.firebaserc');
  const defaultId = existsSync(rcPath)
    ? JSON.parse(readFileSync(rcPath, 'utf8')).projects?.default
    : undefined;
  if (!defaultId) {
    throw new Error('No Firebase project selected. Pass --project <project-id>.');
  }
  return defaultId;
}
