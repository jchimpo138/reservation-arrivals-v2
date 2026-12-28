/**
 * Authorizes reviewers by writing only the SHA-256 hash of each email to `reviewerClaims`.
 * Their trips are created by `ensureReviewerTrips` when they first sign in. Safe to run again:
 * for reviewers who have already signed in, it rolls their trip dates forward.
 *
 *   npm run seed:prod -- --project <project-id>
 *   npm run seed:prod -- --project <project-id> --reset   Discard claimed reviewers' submissions
 *   npm run seed:prod -- --project <project-id> --file <path>
 *
 * Never creates Auth users (that would conflict with Google sign-in) and never prints emails.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  formatLocalIsoDate,
  PENDING_LOCK_STALE_MS,
  type InternationalTripDoc,
} from '../shared/flight-info.schema';
import { buildSeedTrips, buildTripDateRefresh } from '../shared/trip-fixtures';
import { resolveProjectId } from './resolve-project-id.mjs';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_LIST = 'scripts/seed-reviewers.local.json';

// firebase-admin is installed only in functions/node_modules
const functionsRequire = createRequire(resolve(rootDir, 'functions/package.json'));
const adminApp = functionsRequire('firebase-admin/app') as typeof import('firebase-admin/app');
const adminFirestore = functionsRequire(
  'firebase-admin/firestore',
) as typeof import('firebase-admin/firestore');

function loadReviewerEmails(path: string, allowExampleDomains: boolean): string[] {
  if (!existsSync(path)) {
    throw new Error(
      `${path} does not exist. Copy scripts/seed-reviewers.example.json to ${DEFAULT_LIST} and ` +
        'list the reviewers’ Google account emails.',
    );
  }

  let list: unknown;
  try {
    list = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    // The parser's own message can quote the file, which would print an email.
    throw new Error(`${path} is not valid JSON.`);
  }
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error(`${path} must be a non-empty JSON array of email addresses.`);
  }

  const emails = list.map((entry, index) => {
    // Must match the normalization in functions/src/ensureReviewerTrips.ts
    const email = typeof entry === 'string' ? entry.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(`Entry ${index + 1} in ${path} is not an email address.`);
    }
    if (!allowExampleDomains && /@example\.(com|org|net)$/.test(email)) {
      throw new Error(`Entry ${index + 1} in ${path} is still an example address.`);
    }
    return email;
  });
  return [...new Set(emails)];
}

function hasSubmissionInFlight(trip: InternationalTripDoc): boolean {
  return (
    trip.submissionStatus === 'pending' &&
    trip.pendingStartedAt !== null &&
    Date.now() - Date.parse(trip.pendingStartedAt) < PENDING_LOCK_STALE_MS
  );
}

/** Returns what was done, or `null` if the reviewer is submitting flight details right now. */
async function seedReviewer(
  db: import('firebase-admin/firestore').Firestore,
  email: string,
  freshTrips: readonly InternationalTripDoc[],
  reset: boolean,
): Promise<string | null> {
  const emailHash = createHash('sha256').update(email, 'utf8').digest('hex');
  const claimRef = db.collection('reviewerClaims').doc(emailHash);

  // In a transaction so a reviewer signing in at the same moment cannot lose their claim.
  return db.runTransaction(async (tx) => {
    const claimedUid: string | null = (await tx.get(claimRef)).data()?.['claimedUid'] ?? null;
    if (claimedUid === null) {
      tx.set(claimRef, {
        claimedUid: null,
        claimedAt: null,
        seededAt: adminFirestore.FieldValue.serverTimestamp(),
      });
      return 'authorized, trips will be created at first sign-in';
    }

    const tripsRef = db.collection('users').doc(claimedUid).collection('trips');
    if (reset) {
      for (const trip of freshTrips) {
        tx.set(tripsRef.doc(trip.legID), trip);
      }
      return 'already signed in, trips reset';
    }

    const snaps = await tx.getAll(...freshTrips.map((trip) => tripsRef.doc(trip.legID)));
    const trips = snaps.map((snap) => snap.data() as InternationalTripDoc | undefined);
    // Return rather than throw: the SDK does not wait for a rollback, so exiting after an error
    // here would leave the reviewer's trips locked until the server times the transaction out.
    if (trips.some((trip) => trip && hasSubmissionInFlight(trip))) {
      return null;
    }

    let refreshed = 0;
    trips.forEach((trip, index) => {
      const refresh = trip && buildTripDateRefresh(trip, freshTrips[index].arrivalDate);
      if (refresh) {
        tx.update(snaps[index].ref, { ...refresh });
        refreshed += 1;
      }
    });
    return `already signed in, ${refreshed} trip(s) moved to new dates`;
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      project: { type: 'string' },
      file: { type: 'string' },
      reset: { type: 'boolean', default: false },
    },
  });

  const projectId = resolveProjectId(rootDir, values.project);
  const emulatorHost = process.env['FIRESTORE_EMULATOR_HOST'];
  if (!emulatorHost && projectId.startsWith('demo-')) {
    throw new Error(
      `"${projectId}" is the local emulator project. Pass --project <production-project-id>.`,
    );
  }

  const emails = loadReviewerEmails(
    resolve(rootDir, values.file ?? DEFAULT_LIST),
    Boolean(emulatorHost),
  );
  const now = new Date();
  const freshTrips = buildSeedTrips(formatLocalIsoDate(now), now.toISOString());

  console.log(
    `Seeding ${emails.length} reviewer(s) in ${projectId}` +
      `${emulatorHost ? ` (Firestore emulator at ${emulatorHost})` : ''}` +
      `${values.reset ? ', resetting trips of reviewers who have signed in' : ''}...`,
  );

  if (!emulatorHost) {
    await adminApp
      .applicationDefault()
      .getAccessToken()
      .catch(() => {
        throw new Error(
          'No valid Google credentials. Run "gcloud auth application-default login" and try again.',
        );
      });
  }

  const app = adminApp.initializeApp({ projectId });
  try {
    const db = adminFirestore.getFirestore(app);
    for (const [index, email] of emails.entries()) {
      const label = `Reviewer ${index + 1}`;
      try {
        const result = await seedReviewer(db, email, freshTrips, values.reset);
        if (result === null) {
          process.exitCode = 1;
        }
        console.log(
          `  ${label}: ${result ?? 'SKIPPED, submitting flight details now. Run this again in a minute.'}`,
        );
      } catch (error: unknown) {
        throw new Error(`${label}: ${(error as Error).message}`);
      }
    }
  } finally {
    await adminApp.deleteApp(app);
  }
}

main().catch((error: unknown) => {
  console.error(`[seed-reviewers] ${(error as Error).message}`);
  process.exit(1);
});
