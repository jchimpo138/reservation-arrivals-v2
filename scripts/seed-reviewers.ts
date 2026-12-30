/**
 * Authorizes reviewers by writing only the SHA-256 hash of each email to `reviewerClaims`.
 * Their trips are created by `ensureReviewerTrips` when they first sign in, and they can open every
 * resort's arrivals page. Safe to run again: for reviewers who have already signed in, it rolls their
 * trip dates forward.
 *
 * An entry such as { "email": "...", "resort": "Villa Del Palmar Cabo" } is a resort's staff member
 * instead: they can see that resort's arrivals only. A `null` resort takes their access away.
 *
 * Also adds made-up guests to every resort, dated from today each time this runs.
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
import { buildDemoGuestTrips, DEMO_GUEST_TRIP_PATHS } from '../shared/demo-guests';
import { RESORTS } from '../shared/resorts';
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

interface StaffEntry {
  readonly email: string;
  readonly resort: string | null;
}

function loadAccessList(
  path: string,
  allowExampleDomains: boolean,
  resorts: ReadonlySet<string>,
): { reviewers: string[]; staff: StaffEntry[] } {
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

  const reviewers = new Set<string>();
  const staff: StaffEntry[] = [];
  list.forEach((entry: unknown, index) => {
    const staffEntry =
      typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>) : null;
    const rawEmail = staffEntry ? staffEntry['email'] : entry;
    // Must match the normalization in functions/src/emailHash.ts
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(`Entry ${index + 1} in ${path} is not an email address.`);
    }
    if (!allowExampleDomains && /@example\.(com|org|net)$/.test(email)) {
      throw new Error(`Entry ${index + 1} in ${path} is still an example address.`);
    }
    if (!staffEntry) {
      reviewers.add(email);
      return;
    }
    const resort = staffEntry['resort'];
    if (resort !== null && !(typeof resort === 'string' && resorts.has(resort))) {
      throw new Error(
        `Entry ${index + 1} in ${path} needs a "resort": ${[...resorts].join(', ')}, or null.`,
      );
    }
    staff.push({ email, resort: resort as string | null });
  });
  return { reviewers: [...reviewers], staff };
}

function hashEmail(normalizedEmail: string): string {
  return createHash('sha256').update(normalizedEmail, 'utf8').digest('hex');
}

function hasSubmissionInFlight(trip: InternationalTripDoc): boolean {
  return (
    trip.submissionStatus === 'pending' &&
    trip.pendingStartedAt !== null &&
    Date.now() - Date.parse(trip.pendingStartedAt) < PENDING_LOCK_STALE_MS
  );
}

/** Reviewers keep the number they have, so running this again never renames their bookings. */
async function assignGuestNumbers(
  db: import('firebase-admin/firestore').Firestore,
  emails: readonly string[],
): Promise<number[]> {
  const claims = await db.collection('reviewerClaims').get();
  const numbers = new Map(claims.docs.map((doc) => [doc.id, doc.data()['guestNumber'] as number]));
  const taken = new Set(numbers.values());
  let next = 1;
  return emails.map((email) => {
    const current = numbers.get(hashEmail(email));
    if (current !== undefined) {
      return current;
    }
    while (taken.has(next)) {
      next += 1;
    }
    taken.add(next);
    return next;
  });
}

/** Returns what was done, or `null` if the reviewer is submitting flight details right now. */
async function seedReviewer(
  db: import('firebase-admin/firestore').Firestore,
  email: string,
  guestNumber: number,
  now: Date,
  reset: boolean,
): Promise<string | null> {
  const claimRef = db.collection('reviewerClaims').doc(hashEmail(email));
  const freshTrips = buildSeedTrips(formatLocalIsoDate(now), now.getTime(), guestNumber);

  // In a transaction so a reviewer signing in at the same moment cannot lose their claim.
  return db.runTransaction(async (tx) => {
    const claimedUid: string | null = (await tx.get(claimRef)).data()?.['claimedUid'] ?? null;
    if (claimedUid === null) {
      // The site only asks for the six trips while someone has none, and a visitor has their own
      const visitors = db.collection('users').where('emailHash', '==', claimRef.id).limit(1);
      const [visitor] = (await tx.get(visitors)).docs;
      if (visitor) {
        const seededAt = adminFirestore.FieldValue.serverTimestamp();
        tx.set(claimRef, { claimedUid: visitor.id, claimedAt: seededAt, guestNumber, seededAt });
        for (const trip of freshTrips) {
          tx.set(visitor.ref.collection('trips').doc(trip.legID), trip);
        }
        return 'had tried the site as a visitor, trips added';
      }
      tx.set(claimRef, {
        claimedUid: null,
        claimedAt: null,
        guestNumber,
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

async function seedDemoGuests(
  db: import('firebase-admin/firestore').Firestore,
  now: Date,
): Promise<number> {
  const seededAt = adminFirestore.FieldValue.serverTimestamp();
  const trips = buildDemoGuestTrips(now);
  const batch = db.batch();
  trips.forEach((trip, index) => {
    const tripRef = db.doc(DEMO_GUEST_TRIP_PATHS[index]);
    batch.set(tripRef.parent.parent!, { seededAt });
    batch.set(tripRef, trip);
  });
  await batch.commit();
  return trips.length;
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

  const now = new Date();
  const { reviewers, staff } = loadAccessList(
    resolve(rootDir, values.file ?? DEFAULT_LIST),
    Boolean(emulatorHost),
    new Set(RESORTS.map(({ name }) => name)),
  );

  console.log(
    `Seeding ${reviewers.length} reviewer(s) and ${staff.length} resort staff in ${projectId}` +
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
    const guestNumbers = await assignGuestNumbers(db, reviewers);
    for (const [index, email] of reviewers.entries()) {
      const label = `Reviewer ${index + 1}`;
      try {
        const result = await seedReviewer(db, email, guestNumbers[index], now, values.reset);
        if (result === null) {
          process.exitCode = 1;
        }
        console.log(
          `  ${label}: ${result ?? 'SKIPPED, submitting flight details now. Run this again in a minute.'}`,
        );
      } catch (error: unknown) {
        throw new Error(`${label}: ${(error as Error).message}`, { cause: error });
      }
    }
    for (const [index, { email, resort }] of staff.entries()) {
      const staffRef = db.collection('resortStaff').doc(hashEmail(email));
      await (resort === null
        ? staffRef.delete()
        : staffRef.set({
            resortName: resort,
            seededAt: adminFirestore.FieldValue.serverTimestamp(),
          }));
      console.log(
        `  Staff ${index + 1}: ${resort ? `can see arrivals at ${resort}` : 'access removed'}`,
      );
    }
    const count = await seedDemoGuests(db, now);
    console.log(`  Demo guests: ${count} bookings at ${RESORTS.length} resorts, dated from today`);
  } finally {
    await adminApp.deleteApp(app);
  }
}

main().catch((error: unknown) => {
  console.error(`[seed-reviewers] ${(error as Error).message}`);
  process.exit(1);
});
