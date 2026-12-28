import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import net from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tsImport } from 'tsx/esm/api';

const __dirname = dirname(fileURLToPath(import.meta.url));
const functionsRequire = createRequire(resolve(__dirname, '../functions/package.json'));

const adminApp = functionsRequire('firebase-admin/app');
const adminAuthModule = functionsRequire('firebase-admin/auth');
const adminFirestoreModule = functionsRequire('firebase-admin/firestore');

const { formatLocalIsoDate } = await tsImport(
  '../shared/flight-info.schema.ts',
  import.meta.url
);
const { buildDemoGuestTrips } = await tsImport('../shared/demo-guests.ts', import.meta.url);
const { buildSeedTrips } = await tsImport('../shared/trip-fixtures.ts', import.meta.url);

const PROJECT_ID = 'demo-flight-info';
const EMULATOR_HOST = '127.0.0.1';
const AUTH_PORT = 9099;
const FIRESTORE_PORT = 8080;
const STAFF_RESORT = 'Villa Del Palmar Cabo';

process.env.FIREBASE_AUTH_EMULATOR_HOST = `${EMULATOR_HOST}:${AUTH_PORT}`;
process.env.FIRESTORE_EMULATOR_HOST = `${EMULATOR_HOST}:${FIRESTORE_PORT}`;
process.env.GCLOUD_PROJECT = PROJECT_ID;

export const SEEDED_TRAVELER_UID = 'demo-traveler-uid';
export const SEEDED_NO_TRIPS_UID = 'demo-notrips-uid';
export const SEEDED_REVIEWER_UID = 'demo-reviewer-uid';
export const SEEDED_STAFF_UID = 'demo-resort-uid';

function probePort(host, port, timeoutMs = 1500) {
  return new Promise((resolveProbe) => {
    const socket = new net.Socket();
    let settled = false;

    const finish = (ok) => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolveProbe(ok);
      }
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

async function waitForPort(label, host, port, maxWaitMs = 60_000) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    if (await probePort(host, port)) {
      return;
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for ${label} at ${host}:${port} after ${maxWaitMs}ms.`);
}

function sha256Hex(value) {
  return createHash('sha256').update(value.trim().toLowerCase(), 'utf8').digest('hex');
}

async function main() {
  console.log(
    `Waiting for Auth (${EMULATOR_HOST}:${AUTH_PORT}) & Firestore (${EMULATOR_HOST}:${FIRESTORE_PORT}) emulators...`
  );
  await Promise.all([
    waitForPort('Auth Emulator', EMULATOR_HOST, AUTH_PORT),
    waitForPort('Firestore Emulator', EMULATOR_HOST, FIRESTORE_PORT),
  ]);

  if (adminApp.getApps().length === 0) {
    adminApp.initializeApp({ projectId: PROJECT_ID });
  }

  const auth = adminAuthModule.getAuth();
  const db = adminFirestoreModule.getFirestore();

  const importResult = await auth.importUsers([
    {
      uid: SEEDED_TRAVELER_UID,
      email: 'traveler@example.com',
      emailVerified: true,
      displayName: 'Demo Traveler (6 Trips)',
      providerData: [
        {
          uid: 'google-demo-traveler',
          email: 'traveler@example.com',
          displayName: 'Demo Traveler (6 Trips)',
          providerId: 'google.com',
        },
      ],
    },
    {
      uid: SEEDED_NO_TRIPS_UID,
      email: 'notrips@example.com',
      emailVerified: true,
      displayName: 'Demo Guest (0 Trips)',
      providerData: [
        {
          uid: 'google-demo-notrips',
          email: 'notrips@example.com',
          displayName: 'Demo Guest (0 Trips)',
          providerId: 'google.com',
        },
      ],
    },
    {
      uid: SEEDED_REVIEWER_UID,
      email: 'reviewer@example.com',
      emailVerified: true,
      displayName: 'Demo Reviewer (First-Login Claim)',
      providerData: [
        {
          uid: 'google-demo-reviewer',
          email: 'reviewer@example.com',
          displayName: 'Demo Reviewer (First-Login Claim)',
          providerId: 'google.com',
        },
      ],
    },
    {
      uid: SEEDED_STAFF_UID,
      email: 'resort@example.com',
      emailVerified: true,
      displayName: 'Demo Resort Staff',
      providerData: [
        {
          uid: 'google-demo-resort',
          email: 'resort@example.com',
          displayName: 'Demo Resort Staff',
          providerId: 'google.com',
        },
      ],
    },
  ]);

  if (importResult.errors.length > 0) {
    throw new Error(
      `Auth Emulator importUsers reported ${importResult.errors.length} error(s): ${JSON.stringify(
        importResult.errors
      )}`
    );
  }

  const now = new Date();
  const localToday = formatLocalIsoDate(now);
  const nowIso = now.toISOString();
  const trips = buildSeedTrips(localToday, nowIso);

  const batch = db.batch();

  // 1. traveler@example.com -> reviewer with 6 relative-dated international trips already in place
  const travelerRef = db.collection('users').doc(SEEDED_TRAVELER_UID);
  batch.set(travelerRef, { seededAt: adminFirestoreModule.FieldValue.serverTimestamp() });
  for (const trip of trips) {
    batch.set(travelerRef.collection('trips').doc(trip.legID), trip);
  }
  batch.set(db.collection('reviewerClaims').doc(sha256Hex('traveler@example.com')), {
    claimedUid: SEEDED_TRAVELER_UID,
    claimedAt: adminFirestoreModule.FieldValue.serverTimestamp(),
    guestNumber: 0,
    seededAt: adminFirestoreModule.FieldValue.serverTimestamp(),
  });

  // 2. notrips@example.com -> parent user doc + 0 trips (exercises /no-trips gate)
  const noTripsRef = db.collection('users').doc(SEEDED_NO_TRIPS_UID);
  batch.set(noTripsRef, { seededAt: adminFirestoreModule.FieldValue.serverTimestamp() });

  // 3. reviewer@example.com -> unclaimed SHA-256 reviewerClaims record (exercises JIT ensureReviewerTrips)
  const reviewerClaimRef = db
    .collection('reviewerClaims')
    .doc(sha256Hex('reviewer@example.com'));
  batch.set(reviewerClaimRef, {
    claimedUid: null,
    claimedAt: null,
    guestNumber: 1,
    seededAt: adminFirestoreModule.FieldValue.serverTimestamp(),
  });

  // 4. resort@example.com -> staff access to one resort
  batch.set(db.collection('resortStaff').doc(sha256Hex('resort@example.com')), {
    resortName: STAFF_RESORT,
    seededAt: adminFirestoreModule.FieldValue.serverTimestamp(),
  });

  // 5. Other guests' bookings at every resort
  buildDemoGuestTrips(localToday, nowIso).forEach((trip, index) => {
    const guestRef = db.collection('users').doc(`demo-guest-${index + 1}`);
    batch.set(guestRef, { seededAt: adminFirestoreModule.FieldValue.serverTimestamp() });
    batch.set(guestRef.collection('trips').doc(trip.legID), trip);
  });

  await batch.commit();

  console.log(
    [
      'Emulator seed complete:',
      `  - traveler@example.com (${trips.length} trips checking in 7 to 77 days after ${localToday}, Cancun already confirmed)`,
      '  - notrips@example.com  (0 trips -> /no-trips gate)',
      '  - reviewer@example.com (SHA-256 reviewerClaims entry -> first-sign-in JIT provisioning)',
      `  - resort@example.com   (staff of ${STAFF_RESORT} -> its arrivals page)`,
    ].join('\n')
  );

  for (const app of adminApp.getApps()) {
    await adminApp.deleteApp(app);
  }
}

await main();
