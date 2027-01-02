import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  confirmPasswordReset,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  type Auth,
} from 'firebase/auth';
import {
  collection,
  collectionGroup,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  setDoc,
  terminate,
  where,
  type Firestore,
} from 'firebase/firestore';
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
  type Functions,
} from 'firebase/functions';

import {
  ACTIVITY_DAYS,
  addDaysToIsoDate,
  diffIsoDateDays,
  formatIsoDateInTimeZone,
  formatUtcIsoDate,
  getUtcMinus12hToday,
  MAX_SENDS_PER_HOUR,
  type CancelMagicLinksRequest,
  type CancelMagicLinksResponse,
  type CreateMagicLinkRequest,
  type CreateMagicLinkResponse,
  type EnsureReviewerTripsRequest,
  type EnsureReviewerTripsResponse,
  type FlightInfoPayload,
  type GetActivityResponse,
  type GetReservationsRequest,
  type GetReservationsResponse,
  type GetResortArrivalsRequest,
  type GetResortsResponse,
  type InternationalTripDoc,
  type RedeemMagicLinkRequest,
  type RedeemMagicLinkResponse,
  type ResortArrivals,
  type SetAccountDisabledRequest,
  type SetAccountDisabledResponse,
  type SetPickupDeclinedRequest,
  type SetPickupDeclinedResponse,
  type SubmitFlightInfoRequest,
  type SubmitFlightInfoResponse,
} from '../shared/flight-info.schema';
import { NO_FILTERS, type ReservationFilters } from '../shared/admin-filters';
import { moveDemoGuests } from '../functions/src/refreshDemoGuests';
import { buildDemoGuestTrips, DEMO_GUEST_TRIP_PATHS } from '../shared/demo-guests';
import { RESORTS } from '../shared/resorts';
import { buildSeedTrips } from '../shared/trip-fixtures';

const __dirname = dirname(fileURLToPath(import.meta.url));
const functionsRequire = createRequire(resolve(__dirname, '../functions/package.json'));

// Load firebase-admin from functions/node_modules so root package.json stays lean
const adminApp = functionsRequire('firebase-admin/app') as typeof import('firebase-admin/app');
const adminAuthModule = functionsRequire(
  'firebase-admin/auth',
) as typeof import('firebase-admin/auth');
const adminFirestoreModule = functionsRequire(
  'firebase-admin/firestore',
) as typeof import('firebase-admin/firestore');

const FLIGHT_CONFIRMATION_NUMBER = /^FLT-[A-Z2-9]{4}-[A-Z2-9]{4}$/;
const PROJECT_ID = 'demo-flight-info';
process.env['FIREBASE_AUTH_EMULATOR_HOST'] = '127.0.0.1:9099';
process.env['FIRESTORE_EMULATOR_HOST'] = '127.0.0.1:8080';
process.env['GCLOUD_PROJECT'] = PROJECT_ID;

interface TestClient {
  readonly app: FirebaseApp;
  readonly auth: Auth;
  readonly db: Firestore;
  readonly functions: Functions;
}

const activeClients: TestClient[] = [];

function createTestClient(name: string): TestClient {
  const app = initializeApp(
    {
      projectId: PROJECT_ID,
      apiKey: 'demo-emulator-api-key',
      appId: '1:000000000000:web:integrationtest',
    },
    name,
  );
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });

  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);

  const functions = getFunctions(app, 'us-central1');
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);

  const client: TestClient = { app, auth, db, functions };
  activeClients.push(client);
  return client;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Signs in the way the "Sign in with Google" button does, creating the account if needed. */
async function signInWithGoogle(client: TestClient, email: string, name?: string): Promise<string> {
  const idToken = JSON.stringify({
    sub: `google-${sha256Hex(email)}`,
    email,
    email_verified: true,
    name,
  });
  const credential = GoogleAuthProvider.credential(idToken);
  return (await signInWithCredential(client.auth, credential)).user.uid;
}

/** Whether the signed-in account has that trip. Fails if it may not know. */
async function readTrip({ auth, db }: TestClient, legID: string): Promise<boolean> {
  return (await getDoc(doc(db, 'users', auth.currentUser!.uid, 'trips', legID))).exists();
}

/** The names of the resorts that the signed-in account may open. */
async function getResortNames(client: TestClient): Promise<string[]> {
  const callable = httpsCallable<void, GetResortsResponse>(client.functions, 'getResorts');
  return (await callable()).data.resorts.map(({ name }) => name);
}

/** Refuses everything that isn't a guest's own trips: resorts, reservations and magic links. */
async function expectGuestOnly(client: TestClient, ownLegID: string): Promise<void> {
  const callable = httpsCallable<void, GetResortsResponse>(client.functions, 'getResorts');
  assert.deepEqual((await callable()).data, { role: 'guest', resorts: [] });
  await expectPermissionDenied(() => getReservations(client));
  await expectPermissionDenied(() => getActivity(client));
  for (const resortId of [undefined, ...RESORTS.map(({ id }) => id)]) {
    await expectPermissionDenied(() => getResortArrivals(client, resortId));
  }
  const demoGuestLegIDs = DEMO_GUEST_TRIP_PATHS.map((path) => path.split('/').at(-1)!);
  for (const legID of [ownLegID, demoGuestLegIDs[0]]) {
    await expectPermissionDenied(() => createMagicLink(client, legID));
    await expectPermissionDenied(() => cancelMagicLinks(client, legID));
    await expectPermissionDenied(() => setAccountDisabled(client, legID, true));
  }
}

async function getResortArrivals(client: TestClient, resortId?: string): Promise<ResortArrivals> {
  const callable = httpsCallable<GetResortArrivalsRequest, ResortArrivals>(
    client.functions,
    'getResortArrivals',
  );
  return (await callable({ resortId })).data;
}

async function createMagicLink(client: TestClient, legID: string): Promise<string> {
  const callable = httpsCallable<CreateMagicLinkRequest, CreateMagicLinkResponse>(
    client.functions,
    'createMagicLink',
  );
  return (await callable({ legID })).data.code;
}

/** Returns how many there were. */
async function cancelMagicLinks(client: TestClient, legID: string): Promise<number> {
  const callable = httpsCallable<CancelMagicLinksRequest, CancelMagicLinksResponse>(
    client.functions,
    'cancelMagicLinks',
  );
  return (await callable({ legID })).data.cancelled;
}

/** Returns the legs of every trip of that account. */
async function setAccountDisabled(
  client: TestClient,
  legID: string,
  disabled: boolean,
): Promise<string[]> {
  const callable = httpsCallable<SetAccountDisabledRequest, SetAccountDisabledResponse>(
    client.functions,
    'setAccountDisabled',
  );
  return (await callable({ legID, disabled })).data.legIDs;
}

async function ensureTrips(client: TestClient, clientLocalDate?: string): Promise<boolean> {
  const callable = httpsCallable<EnsureReviewerTripsRequest, EnsureReviewerTripsResponse>(
    client.functions,
    'ensureReviewerTrips',
  );
  return (await callable({ clientLocalDate })).data.provisioned;
}

async function getReservationsPage(
  client: TestClient,
  request: GetReservationsRequest = {},
): Promise<GetReservationsResponse> {
  const callable = httpsCallable<GetReservationsRequest, GetReservationsResponse>(
    client.functions,
    'getReservations',
  );
  return (await callable(request)).data;
}

/** Every page of the list. */
async function getReservations(
  client: TestClient,
  filters?: ReservationFilters,
): Promise<Pick<GetReservationsResponse, 'reservations'>> {
  let page = await getReservationsPage(client, { filters });
  const { reservations } = page;
  while (page.next) {
    page = await getReservationsPage(client, { filters, after: page.next });
    reservations.push(...page.reservations);
  }
  return { reservations };
}

async function getActivity(client: TestClient): Promise<GetActivityResponse> {
  const callable = httpsCallable<void, GetActivityResponse>(client.functions, 'getActivity');
  return (await callable()).data;
}

async function expectPermissionDenied(operation: () => Promise<unknown>): Promise<void> {
  await assert.rejects(operation, (err: unknown) => {
    const code = (err as { code?: string })?.code ?? '';
    assert.match(code, /permission-denied/i);
    return true;
  });
}

describe('Firebase Emulator Integration Suite (Rules + Cloud Functions v2)', () => {
  const TRAVELER_UID = 'uid-traveler-test';
  const NO_TRIPS_UID = 'uid-notrips-test';
  const OTHER_UID = 'uid-other-test';
  const REVIEWER_UID = 'uid-reviewer-jit';
  const UNVERIFIED_REVIEWER_UID = 'uid-reviewer-unverified';
  const IMPOSTOR_UID = 'uid-reviewer-impostor';

  const REVIEWER_EMAIL = 'authorized.reviewer@example.com';
  const UNVERIFIED_EMAIL = 'unverified.reviewer@example.com';
  const ALREADY_CLAIMED_EMAIL = 'already.claimed@example.com';
  const LINK_ADMIN_EMAIL = 'link.admin@example.com';

  const todayIso = formatUtcIsoDate(new Date());

  let adminDb: import('firebase-admin/firestore').Firestore;
  let adminAuth: import('firebase-admin/auth').Auth;

  let unauthClient: TestClient;
  let travelerClient: TestClient;
  let noTripsClient: TestClient;
  let otherClient: TestClient;

  before(async () => {
    if (adminApp.getApps().length === 0) {
      adminApp.initializeApp({ projectId: PROJECT_ID });
    }
    adminDb = adminFirestoreModule.getFirestore();
    adminAuth = adminAuthModule.getAuth();

    // Seed Auth accounts in Auth Emulator
    const importResult = await adminAuth.importUsers([
      {
        uid: TRAVELER_UID,
        email: 'it-traveler@example.com',
        emailVerified: true,
        providerData: [
          {
            uid: 'google-traveler',
            email: 'it-traveler@example.com',
            providerId: 'google.com',
          },
        ],
      },
      {
        uid: NO_TRIPS_UID,
        email: 'it-notrips@example.com',
        emailVerified: true,
        providerData: [
          {
            uid: 'google-notrips',
            email: 'it-notrips@example.com',
            providerId: 'google.com',
          },
        ],
      },
      {
        uid: OTHER_UID,
        email: 'other@example.com',
        emailVerified: true,
      },
      {
        uid: REVIEWER_UID,
        email: REVIEWER_EMAIL,
        emailVerified: true,
        providerData: [
          {
            uid: 'google-reviewer',
            email: REVIEWER_EMAIL,
            providerId: 'google.com',
          },
        ],
      },
      {
        uid: UNVERIFIED_REVIEWER_UID,
        email: UNVERIFIED_EMAIL,
        emailVerified: false,
      },
      {
        uid: IMPOSTOR_UID,
        email: ALREADY_CLAIMED_EMAIL,
        emailVerified: true,
      },
    ]);
    assert.equal(importResult.errors.length, 0, 'Expected zero Auth importUsers errors');

    // Seed Firestore user + 6 trips for traveler
    const nowIso = new Date().toISOString();
    await adminDb.collection('users').doc(TRAVELER_UID).set({ seededAt: nowIso });
    for (const trip of buildSeedTrips(todayIso)) {
      await adminDb
        .collection('users')
        .doc(TRAVELER_UID)
        .collection('trips')
        .doc(trip.legID)
        .set(trip);
    }

    await adminDb.collection('users').doc(NO_TRIPS_UID).set({ seededAt: nowIso });

    // Seed server-only reviewerClaims hashes
    await adminDb.collection('reviewerClaims').doc(sha256Hex(REVIEWER_EMAIL)).set({
      claimedUid: null,
      claimedAt: null,
      guestNumber: 3,
      seededAt: adminFirestoreModule.FieldValue.serverTimestamp(),
    });

    await adminDb.collection('reviewerClaims').doc(sha256Hex(UNVERIFIED_EMAIL)).set({
      claimedUid: null,
      claimedAt: null,
      seededAt: adminFirestoreModule.FieldValue.serverTimestamp(),
    });

    await adminDb.collection('reviewerClaims').doc(sha256Hex(ALREADY_CLAIMED_EMAIL)).set({
      claimedUid: 'uid-some-earlier-reviewer',
      claimedAt: adminFirestoreModule.FieldValue.serverTimestamp(),
      seededAt: adminFirestoreModule.FieldValue.serverTimestamp(),
    });

    unauthClient = createTestClient('unauth-client');
    travelerClient = createTestClient('traveler-client');
    noTripsClient = createTestClient('notrips-client');
    otherClient = createTestClient('other-client');

    await signInWithCustomToken(
      travelerClient.auth,
      await adminAuth.createCustomToken(TRAVELER_UID),
    );
    await signInWithCustomToken(
      noTripsClient.auth,
      await adminAuth.createCustomToken(NO_TRIPS_UID),
    );
    await signInWithCustomToken(otherClient.auth, await adminAuth.createCustomToken(OTHER_UID));

    // Pre-warm two concurrent submitFlightInfo workers with overlapping Firestore reads
    // (rejected cleanly as permission-denied on nonexistent legIDs) so the ZZ409 lock test
    // measures real in-flight locking rather than Windows worker cold-spawn latency.
    const warmSubmit = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
      noTripsClient.functions,
      'submitFlightInfo',
    );
    const warmFlight: FlightInfoPayload = {
      airline: 'Delta Air Lines',
      flightNumber: 'DL100',
      arrivalDate: addDaysToIsoDate(todayIso, 7),
      arrivalTime: '12:00',
      numOfGuests: 1,
    };
    await Promise.allSettled([
      warmSubmit({ legID: 'warmup-worker-1', flightDetails: warmFlight }),
      warmSubmit({ legID: 'warmup-worker-2', flightDetails: warmFlight }),
    ]);
  });

  after(async () => {
    for (const client of activeClients) {
      await terminate(client.db);
      await deleteApp(client.app);
    }
    for (const app of adminApp.getApps()) {
      await adminApp.deleteApp(app);
    }
  });

  describe('1. firestore.rules security enforcement', () => {
    it('denies all unauthenticated reads and writes across users, trips, magicLinks, activity, and reviewerClaims', async () => {
      await expectPermissionDenied(() => getDoc(doc(unauthClient.db, 'users', TRAVELER_UID)));
      await expectPermissionDenied(() =>
        getDoc(doc(unauthClient.db, 'users', TRAVELER_UID, 'trips', '904218')),
      );
      await expectPermissionDenied(() =>
        setDoc(doc(unauthClient.db, 'users', TRAVELER_UID, 'trips', '904218'), {
          hacked: true,
        }),
      );
      await expectPermissionDenied(() =>
        getDoc(doc(unauthClient.db, 'magicLinks', 'some-token-hash')),
      );
      await expectPermissionDenied(() => getDocs(collection(unauthClient.db, 'activity')));
      await expectPermissionDenied(() =>
        getDoc(doc(unauthClient.db, 'reviewerClaims', sha256Hex(REVIEWER_EMAIL))),
      );
    });

    it('allows authenticated user to read ONLY their own user/trips (single-field departureDate query) and blocks all client writes and cross-UID reads', async () => {
      const ownUserSnap = await getDoc(doc(travelerClient.db, 'users', TRAVELER_UID));
      assert.equal(ownUserSnap.exists(), true);

      const tripsQuery = query(
        collection(travelerClient.db, 'users', TRAVELER_UID, 'trips'),
        where('departureDate', '>=', todayIso),
      );
      const tripsSnap = await getDocs(tripsQuery);
      assert.equal(tripsSnap.size, 6);

      // Client writes to own user or trip docs MUST fail
      await expectPermissionDenied(() =>
        setDoc(doc(travelerClient.db, 'users', TRAVELER_UID), { seededAt: 'tampered' }),
      );
      await expectPermissionDenied(() =>
        setDoc(
          doc(travelerClient.db, 'users', TRAVELER_UID, 'trips', '904218'),
          { arrivalConfirmed: true },
          { merge: true },
        ),
      );

      // Server-only collections MUST deny even authenticated reads/writes
      await expectPermissionDenied(() => getDoc(doc(travelerClient.db, 'magicLinks', 'any-hash')));
      await expectPermissionDenied(() =>
        setDoc(doc(travelerClient.db, 'magicLinks', 'any-hash'), { legID: '904218' }),
      );
      await expectPermissionDenied(() => getDocs(collection(travelerClient.db, 'activity')));
      await expectPermissionDenied(() =>
        setDoc(doc(travelerClient.db, 'activity', 'forged'), { type: 'flight_confirmed' }),
      );
      await expectPermissionDenied(() =>
        getDoc(doc(travelerClient.db, 'reviewerClaims', sha256Hex(REVIEWER_EMAIL))),
      );
      await expectPermissionDenied(() =>
        setDoc(doc(travelerClient.db, 'reviewerClaims', 'forged'), { claimedUid: TRAVELER_UID }),
      );

      // Cross-UID reads/writes MUST fail
      await expectPermissionDenied(() => getDoc(doc(otherClient.db, 'users', TRAVELER_UID)));
      await expectPermissionDenied(() =>
        getDoc(doc(otherClient.db, 'users', TRAVELER_UID, 'trips', '904218')),
      );
    });
  });

  describe('2. submitFlightInfo auth, validation, ownership & transactional state machine', () => {
    const validTrip1Arrival = addDaysToIsoDate(todayIso, 7);

    it('rejects unauthenticated requests with functions/unauthenticated', async () => {
      const callUnauth = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        unauthClient.functions,
        'submitFlightInfo',
      );
      await assert.rejects(
        () =>
          callUnauth({
            legID: '904218',
            flightDetails: {
              airline: 'American Airlines',
              flightNumber: 'AA100',
              arrivalDate: validTrip1Arrival,
              arrivalTime: '12:30',
              numOfGuests: 3,
            },
          }),
        (err: unknown) => {
          assert.equal((err as { code?: string }).code, 'functions/unauthenticated');
          return true;
        },
      );
    });

    it('rejects malformed legID, bad flight payload, and arrivalDate > trip.departureDate with functions/invalid-argument + fieldErrors', async () => {
      const callTraveler = httpsCallable<unknown, SubmitFlightInfoResponse>(
        travelerClient.functions,
        'submitFlightInfo',
      );

      // Malformed legID with slash + bad flight number
      await assert.rejects(
        () =>
          callTraveler({
            legID: '../904218',
            flightDetails: {
              airline: 'A',
              flightNumber: 'BA0000',
              arrivalDate: '2027-02-31',
              arrivalTime: '25:00',
              numOfGuests: '3',
            },
          }),
        (err: unknown) => {
          const fnErr = err as {
            code?: string;
            details?: { fieldErrors?: Record<string, string> };
          };
          assert.equal(fnErr.code, 'functions/invalid-argument');
          assert.equal(typeof fnErr.details?.fieldErrors?.['legID'], 'string');
          assert.equal(typeof fnErr.details?.fieldErrors?.['airline'], 'string');
          assert.equal(typeof fnErr.details?.fieldErrors?.['flightNumber'], 'string');
          assert.equal(typeof fnErr.details?.fieldErrors?.['arrivalDate'], 'string');
          assert.equal(typeof fnErr.details?.fieldErrors?.['arrivalTime'], 'string');
          assert.equal(typeof fnErr.details?.fieldErrors?.['numOfGuests'], 'string');
          return true;
        },
      );

      // arrivalDate after trip.departureDate (today + 11d) MUST return invalid-argument (not permission-denied)
      const postCheckoutDate = addDaysToIsoDate(todayIso, 15);
      await assert.rejects(
        () =>
          callTraveler({
            legID: '904218',
            flightDetails: {
              airline: 'American Airlines',
              flightNumber: 'AA100',
              arrivalDate: postCheckoutDate,
              arrivalTime: '15:00',
              numOfGuests: 3,
            },
          }),
        (err: unknown) => {
          const fnErr = err as {
            code?: string;
            details?: { fieldErrors?: Record<string, string> };
          };
          assert.equal(fnErr.code, 'functions/invalid-argument');
          assert.match(fnErr.details?.fieldErrors?.['arrivalDate'] ?? '', /check-out date/);
          return true;
        },
      );

      // More guests than the room sleeps (Trip 1: "Sleeps (4)") is refused before the trip is locked
      await assert.rejects(
        () =>
          callTraveler({
            legID: '904218',
            flightDetails: {
              airline: 'American Airlines',
              flightNumber: 'AA100',
              arrivalDate: addDaysToIsoDate(todayIso, 7),
              arrivalTime: '15:00',
              numOfGuests: 5,
            },
          }),
        (err: unknown) => {
          const fnErr = err as {
            code?: string;
            details?: { fieldErrors?: Record<string, string> };
          };
          assert.equal(fnErr.code, 'functions/invalid-argument');
          assert.deepEqual(fnErr.details?.fieldErrors, {
            numOfGuests: 'Your room sleeps up to 4 guests.',
          });
          return true;
        },
      );
      const untouched = await adminDb.doc(`users/${TRAVELER_UID}/trips/904218`).get();
      assert.equal(untouched.data()?.['submissionStatus'], 'not_submitted');
      assert.equal(untouched.data()?.['lastAttemptedFlightDetails'], null);
    });

    it('rejects 0-trip user and expired trips with functions/permission-denied', async () => {
      const callNoTrips = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        noTripsClient.functions,
        'submitFlightInfo',
      );

      await assert.rejects(
        () =>
          callNoTrips({
            legID: '904218',
            flightDetails: {
              airline: 'American Airlines',
              flightNumber: 'AA100',
              arrivalDate: validTrip1Arrival,
              arrivalTime: '12:00',
              numOfGuests: 2,
            },
          }),
        (err: unknown) => {
          assert.equal((err as { code?: string }).code, 'functions/permission-denied');
          return true;
        },
      );

      // Expired trip (departureDate < today) under traveler
      const expiredLegId = 'expired_leg_1';
      await adminDb
        .collection('users')
        .doc(TRAVELER_UID)
        .collection('trips')
        .doc(expiredLegId)
        .set({
          ...buildSeedTrips(todayIso)[0],
          legID: expiredLegId,
          arrivalDate: addDaysToIsoDate(todayIso, -10),
          departureDate: addDaysToIsoDate(todayIso, -5),
        });

      const callTraveler = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        travelerClient.functions,
        'submitFlightInfo',
      );
      await assert.rejects(
        () =>
          callTraveler({
            legID: expiredLegId,
            flightDetails: {
              airline: 'American Airlines',
              flightNumber: 'AA100',
              arrivalDate: validTrip1Arrival,
              arrivalTime: '12:00',
              numOfGuests: 2,
            },
          }),
        (err: unknown) => {
          assert.equal((err as { code?: string }).code, 'functions/permission-denied');
          return true;
        },
      );
    });

    it('completes happy-path submission on Trip 1 (omitting blank comments, editCount=0, lastMode=dry_run)', async () => {
      const callTraveler = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        travelerClient.functions,
        'submitFlightInfo',
      );

      const res = await callTraveler({
        legID: '904218',
        flightDetails: {
          airline: '  Aeroméxico  ',
          flightNumber: 'am 418',
          arrivalDate: validTrip1Arrival,
          arrivalTime: '13:45',
          numOfGuests: 3,
          comments: '   ',
        },
      });

      const { flightConfirmationNumber, ...answer } = res.data;
      assert.deepEqual(answer, { outcome: 'submitted', mode: 'dry_run' });
      assert.match(flightConfirmationNumber ?? '', FLIGHT_CONFIRMATION_NUMBER);

      const snap = await adminDb
        .collection('users')
        .doc(TRAVELER_UID)
        .collection('trips')
        .doc('904218')
        .get();
      const docData = snap.data() as InternationalTripDoc;
      assert.equal(docData.arrivalConfirmed, true);
      assert.equal(docData.submissionStatus, 'submitted');
      assert.equal(docData.editCount, 0);
      assert.equal(docData.lastMode, 'dry_run');
      assert.equal(docData.lastAttemptedFlightDetails, null);
      assert.equal(docData.pendingStartedAt, null);
      assert.equal(docData.hasUncertainPriorAttempt, false);
      assert.equal(docData.flightConfirmationNumber, flightConfirmationNumber);
      const firstConfirmedAtMs = docData.flightFirstConfirmedAtMs ?? 0;
      assert.ok(Math.abs(Date.now() - firstConfirmedAtMs) < 60_000, String(firstConfirmedAtMs));
      assert.equal(docData.flightLastUpdatedAtMs, firstConfirmedAtMs);
      assert.deepEqual(docData.flightDetails, {
        airline: 'Aeroméxico',
        flightNumber: 'AM418',
        arrivalDate: validTrip1Arrival,
        arrivalTime: '13:45',
        numOfGuests: 3,
      });
      assert.equal(Object.prototype.hasOwnProperty.call(docData.flightDetails, 'comments'), false);

      // Verify explicit `{ comments: undefined }` (serialized as `null` over httpsCallable) also succeeds and omits comments
      const undefCommentsRes = await callTraveler({
        legID: '904218',
        flightDetails: {
          airline: 'Aeroméxico',
          flightNumber: 'AM419',
          arrivalDate: validTrip1Arrival,
          arrivalTime: '14:00',
          numOfGuests: 3,
          comments: undefined,
        },
      });
      const { flightConfirmationNumber: changedNumber, ...changedAnswer } = undefCommentsRes.data;
      assert.deepEqual(changedAnswer, { outcome: 'submitted', mode: 'dry_run' });
      assert.match(changedNumber ?? '', FLIGHT_CONFIRMATION_NUMBER);
      assert.notEqual(changedNumber, flightConfirmationNumber);

      const snapAfterUndef = await adminDb
        .collection('users')
        .doc(TRAVELER_UID)
        .collection('trips')
        .doc('904218')
        .get();
      const docAfterUndef = snapAfterUndef.data() as InternationalTripDoc;
      assert.equal(docAfterUndef.editCount, 1);
      assert.equal(docAfterUndef.flightConfirmationNumber, changedNumber);
      assert.equal(docAfterUndef.flightFirstConfirmedAtMs, firstConfirmedAtMs);
      assert.ok((docAfterUndef.flightLastUpdatedAtMs ?? 0) > firstConfirmedAtMs);
      assert.equal(
        Object.prototype.hasOwnProperty.call(docAfterUndef.flightDetails, 'comments'),
        false,
      );
    });

    it('keeps hasUncertainPriorAttempt sticky across ZZ9999 -> ZZ422 -> ZZ401 and clears only on clean submitted', async () => {
      const callTraveler = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        travelerClient.functions,
        'submitFlightInfo',
      );
      const trip2Arrival = addDaysToIsoDate(todayIso, 21);
      const trip2Ref = adminDb
        .collection('users')
        .doc(TRAVELER_UID)
        .collection('trips')
        .doc('904295');

      // 1. ZZ9999 -> uncertain_timeout
      const timeoutRes = await callTraveler({
        legID: '904295',
        flightDetails: {
          airline: 'JetBlue Airways',
          flightNumber: 'ZZ9999',
          arrivalDate: trip2Arrival,
          arrivalTime: '16:10',
          numOfGuests: 2,
          comments: 'Draft 1',
        },
      });
      assert.equal(timeoutRes.data.outcome, 'uncertain_timeout');

      let trip2 = (await trip2Ref.get()).data() as InternationalTripDoc;
      assert.equal(trip2.submissionStatus, 'uncertain_timeout');
      assert.equal(trip2.hasUncertainPriorAttempt, true);
      assert.equal(trip2.arrivalConfirmed, false);
      assert.equal(trip2.flightDetails, null);
      assert.equal(trip2.lastAttemptedFlightDetails?.flightNumber, 'ZZ9999');

      // 2. ZZ422 -> upstream_error (hasUncertainPriorAttempt MUST remain true!)
      const err422Res = await callTraveler({
        legID: '904295',
        flightDetails: {
          airline: 'JetBlue Airways',
          flightNumber: 'ZZ422',
          arrivalDate: trip2Arrival,
          arrivalTime: '16:25',
          numOfGuests: 2,
          comments: 'Draft 2',
        },
      });
      assert.equal(err422Res.data.outcome, 'upstream_error');

      trip2 = (await trip2Ref.get()).data() as InternationalTripDoc;
      assert.equal(trip2.submissionStatus, 'failed');
      assert.equal(trip2.hasUncertainPriorAttempt, true);
      assert.equal(trip2.lastAttemptedFlightDetails?.flightNumber, 'ZZ422');

      // 3. ZZ401 -> upstream_auth_error (hasUncertainPriorAttempt MUST remain true!)
      const err401Res = await callTraveler({
        legID: '904295',
        flightDetails: {
          airline: 'JetBlue Airways',
          flightNumber: 'ZZ401',
          arrivalDate: trip2Arrival,
          arrivalTime: '16:25',
          numOfGuests: 2,
        },
      });
      assert.equal(err401Res.data.outcome, 'upstream_auth_error');

      trip2 = (await trip2Ref.get()).data() as InternationalTripDoc;
      assert.equal(trip2.submissionStatus, 'failed');
      assert.equal(trip2.hasUncertainPriorAttempt, true);
      assert.equal(trip2.lastError, 'Upstream authentication failed (401)');

      // 4. Clean B6123 -> clears hasUncertainPriorAttempt
      const okRes = await callTraveler({
        legID: '904295',
        flightDetails: {
          airline: 'JetBlue Airways',
          flightNumber: 'B6123',
          arrivalDate: trip2Arrival,
          arrivalTime: '16:40',
          numOfGuests: 2,
        },
      });
      assert.equal(okRes.data.outcome, 'submitted');

      trip2 = (await trip2Ref.get()).data() as InternationalTripDoc;
      assert.equal(trip2.submissionStatus, 'submitted');
      assert.equal(trip2.arrivalConfirmed, true);
      assert.equal(trip2.hasUncertainPriorAttempt, false);
      assert.equal(trip2.editCount, 0);
      assert.equal(trip2.flightDetails?.flightNumber, 'B6123');

      // 5. ZZ503 -> fails at first, but the automatic second try gets through
      const retriedRes = await callTraveler({
        legID: '904295',
        flightDetails: {
          airline: 'JetBlue Airways',
          flightNumber: 'ZZ503',
          arrivalDate: trip2Arrival,
          arrivalTime: '16:30',
          numOfGuests: 2,
        },
      });
      assert.equal(retriedRes.data.outcome, 'submitted');
      trip2 = (await trip2Ref.get()).data() as InternationalTripDoc;
      assert.equal(trip2.submissionStatus, 'submitted');
      assert.equal(trip2.hasUncertainPriorAttempt, false);
      assert.equal(trip2.flightDetails?.flightNumber, 'ZZ503');
      assert.equal(trip2.lastAttemptedFlightDetails, null);
    });

    it('preserves prior confirmed flightDetails during failed Group 2 edits and increments editCount on clean edit', async () => {
      const callTraveler = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        travelerClient.functions,
        'submitFlightInfo',
      );
      const trip3Arrival = addDaysToIsoDate(todayIso, 35);
      const trip3Ref = adminDb
        .collection('users')
        .doc(TRAVELER_UID)
        .collection('trips')
        .doc('905104');

      const flightRecord = (trip: InternationalTripDoc) => [
        trip.flightConfirmationNumber,
        trip.flightFirstConfirmedAtMs,
        trip.flightLastUpdatedAtMs,
      ];
      const recordBefore = flightRecord((await trip3Ref.get()).data() as InternationalTripDoc);

      // Failed edit on already-confirmed Trip 3
      const failedEdit = await callTraveler({
        legID: '905104',
        flightDetails: {
          airline: 'United Airlines',
          flightNumber: 'ZZ422',
          arrivalDate: trip3Arrival,
          arrivalTime: '18:00',
          numOfGuests: 4,
          comments: 'Attempted edit draft',
        },
      });
      assert.equal(failedEdit.data.outcome, 'upstream_error');
      assert.equal(failedEdit.data.flightConfirmationNumber, undefined);

      let trip3 = (await trip3Ref.get()).data() as InternationalTripDoc;
      assert.deepEqual(flightRecord(trip3), recordBefore);
      assert.equal(trip3.arrivalConfirmed, true);
      assert.equal(trip3.submissionStatus, 'submitted');
      assert.equal(trip3.flightDetails?.flightNumber, 'DL1482');
      assert.equal(trip3.lastAttemptedFlightDetails?.flightNumber, 'ZZ422');
      assert.equal(trip3.editCount, 0);

      // Successful edit on Trip 3
      const cleanEdit = await callTraveler({
        legID: '905104',
        flightDetails: {
          airline: 'United Airlines',
          flightNumber: 'UA1205',
          arrivalDate: trip3Arrival,
          arrivalTime: '18:15',
          numOfGuests: 4,
          comments: 'Updated luggage count',
        },
      });
      assert.equal(cleanEdit.data.outcome, 'submitted');

      trip3 = (await trip3Ref.get()).data() as InternationalTripDoc;
      assert.equal(trip3.arrivalConfirmed, true);
      assert.equal(trip3.submissionStatus, 'submitted');
      assert.equal(trip3.flightDetails?.flightNumber, 'UA1205');
      assert.equal(trip3.lastAttemptedFlightDetails, null);
      assert.equal(trip3.editCount, 1);
    });

    it('enforces <45s active pending lock (ZZ409 -> already_in_progress), >=45s stale-lock takeover uncertainty, and lastSubmissionId write fencing (superseded)', async () => {
      const callTraveler = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        travelerClient.functions,
        'submitFlightInfo',
      );
      const lockLegId = 'lock_test_leg';
      const lockArrival = addDaysToIsoDate(todayIso, 10);
      const lockRef = adminDb
        .collection('users')
        .doc(TRAVELER_UID)
        .collection('trips')
        .doc(lockLegId);

      // 1. Seed a STALE pending lock (50 seconds old) so first ZZ409 call performs a stale-lock takeover
      const staleStartedAt = new Date(Date.now() - 50_000).toISOString();
      await lockRef.set({
        ...buildSeedTrips(todayIso)[0],
        legID: lockLegId,
        arrivalDate: lockArrival,
        departureDate: addDaysToIsoDate(lockArrival, 4),
        submissionStatus: 'pending',
        pendingStartedAt: staleStartedAt,
        lastSubmissionId: 'old-crashed-attempt',
        hasUncertainPriorAttempt: false,
      });

      const slowPromise = callTraveler({
        legID: lockLegId,
        flightDetails: {
          airline: 'Southwest Airlines',
          flightNumber: 'ZZ409',
          arrivalDate: lockArrival,
          arrivalTime: '11:20',
          numOfGuests: 3,
        },
      });

      // Poll until ZZ409 acquires the lock (replaces old-crashed-attempt) and enters its 3000ms hold
      let midFlightSnap: InternationalTripDoc | undefined;
      for (let attempt = 0; attempt < 60; attempt += 1) {
        const candidate = (await lockRef.get()).data() as InternationalTripDoc;
        if (candidate.lastSubmissionId !== 'old-crashed-attempt') {
          midFlightSnap = candidate;
          break;
        }
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.ok(midFlightSnap, 'Expected ZZ409 lock transaction to acquire lock promptly');
      assert.equal(midFlightSnap.submissionStatus, 'pending');
      assert.equal(
        midFlightSnap.hasUncertainPriorAttempt,
        true,
        'Stale-lock takeover (>=45s) must set hasUncertainPriorAttempt: true immediately',
      );

      // 2. Concurrent request during active <45s window MUST receive already_in_progress
      const concurrentRes = await callTraveler({
        legID: lockLegId,
        flightDetails: {
          airline: 'Southwest Airlines',
          flightNumber: 'WN100',
          arrivalDate: lockArrival,
          arrivalTime: '11:20',
          numOfGuests: 3,
        },
      });
      assert.equal(concurrentRes.data.outcome, 'already_in_progress');

      // 3. Simulate a newer retry taking over lastSubmissionId before slowPromise finishes -> fenced 'superseded'
      const fencedPayload: FlightInfoPayload = {
        airline: 'Southwest Airlines',
        flightNumber: 'WN777',
        arrivalDate: lockArrival,
        arrivalTime: '19:00',
        numOfGuests: 3,
      };
      await lockRef.update({
        lastSubmissionId: 'newer-winning-submission-id',
        submissionStatus: 'submitted',
        arrivalConfirmed: true,
        pendingStartedAt: null,
        flightDetails: fencedPayload,
      });

      const slowResult = await slowPromise;
      assert.equal(slowResult.data.outcome, 'superseded');

      const afterSuperseded = (await lockRef.get()).data() as InternationalTripDoc;
      assert.equal(afterSuperseded.lastSubmissionId, 'newer-winning-submission-id');
      assert.equal(afterSuperseded.flightDetails?.flightNumber, 'WN777');
    });

    it('says that the details arrived when only saving the answer fails, and confirms them on the next try', async () => {
      const callTraveler = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        travelerClient.functions,
        'submitFlightInfo',
      );
      const legID = 'failed_save_leg';
      const [trip] = buildSeedTrips(todayIso);
      const tripRef = adminDb.doc(`users/${TRAVELER_UID}/trips/${legID}`);
      const readTrip = async () => (await tripRef.get()).data() as InternationalTripDoc;
      const send = async (flightNumber: string) =>
        (
          await callTraveler({
            legID,
            flightDetails: {
              airline: 'Delta Air Lines',
              flightNumber,
              arrivalDate: trip.arrivalDate,
              arrivalTime: '14:35',
              numOfGuests: 1,
            },
          })
        ).data;
      await tripRef.set({ ...trip, legID });

      // The reply to ZZ409 takes 3 seconds. Without the resort's name, its log entry can't be written
      const answer = send('ZZ409');
      while ((await readTrip()).submissionStatus !== 'pending') {
        await new Promise((r) => setTimeout(r, 25));
      }
      await tripRef.update({ resortName: adminFirestoreModule.FieldValue.delete() });
      assert.deepEqual(await answer, { outcome: 'submitted_not_recorded', mode: 'dry_run' });

      const unsaved = await readTrip();
      assert.equal(unsaved.submissionStatus, 'pending');
      assert.equal(unsaved.arrivalConfirmed, false);
      assert.equal(unsaved.flightDetails, null);
      assert.equal(unsaved.lastAttemptedFlightDetails?.flightNumber, 'ZZ409');

      await tripRef.update({ resortName: trip.resortName });
      assert.equal((await send('DL1482')).outcome, 'already_in_progress');
      await tripRef.update({ pendingStartedAt: new Date(Date.now() - 50_000).toISOString() });
      assert.equal((await send('DL1482')).outcome, 'submitted');
      const confirmed = await readTrip();
      assert.equal(confirmed.flightDetails?.flightNumber, 'DL1482');
      assert.equal(confirmed.hasUncertainPriorAttempt, false);
    });

    it('sends a trip at most 10 times in an hour, and leaves the trip as it was after that', async () => {
      const callTraveler = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        travelerClient.functions,
        'submitFlightInfo',
      );
      const legID = 'limit_test_leg';
      const [trip] = buildSeedTrips(todayIso);
      const tripRef = adminDb.doc(`users/${TRAVELER_UID}/trips/${legID}`);
      const readTrip = async () => (await tripRef.get()).data() as InternationalTripDoc;
      const send = async (flightNumber: string) =>
        (
          await callTraveler({
            legID,
            flightDetails: {
              airline: 'Delta Air Lines',
              flightNumber,
              arrivalDate: trip.arrivalDate,
              arrivalTime: '14:35',
              numOfGuests: 1,
            },
          })
        ).data;

      // Nine in the last hour, and one from before that. A failed send counts too
      const minutesAgo = (minutes: number) => Date.now() - minutes * 60_000;
      const lastHourMs = [50, 45, 40, 35, 30, 25, 20, 15, 10].map(minutesAgo);
      await tripRef.set({ ...trip, legID, recentSendsMs: [minutesAgo(61), ...lastHourMs] });
      assert.equal((await send('ZZ422')).outcome, 'upstream_error');

      const full = await readTrip();
      assert.equal(full.recentSendsMs?.length, MAX_SENDS_PER_HOUR);
      assert.deepEqual(full.recentSendsMs.slice(0, -1), lastHourMs);

      // Refused without sending or changing anything
      assert.deepEqual(await send('DL1482'), {
        outcome: 'too_many_sends',
        retryAtMs: lastHourMs[0] + 3_600_000,
      });
      assert.deepEqual(await readTrip(), full);

      // Works again once the oldest is over an hour old
      await tripRef.update({ recentSendsMs: [minutesAgo(61), ...lastHourMs.slice(1), Date.now()] });
      assert.equal((await send('DL1482')).outcome, 'submitted');
    });
  });

  describe('3. createMagicLink & redeemMagicLink expiry, switch-guard & token-mint flow', () => {
    it('stores only a hash, asks before switching accounts, opens again, and stops working after check-out day', async () => {
      const createUnauth = httpsCallable<CreateMagicLinkRequest, CreateMagicLinkResponse>(
        unauthClient.functions,
        'createMagicLink',
      );
      await assert.rejects(
        () => createUnauth({ legID: '904218' }),
        (err: unknown) => {
          assert.equal((err as { code?: string }).code, 'functions/unauthenticated');
          return true;
        },
      );

      // Guests are sent their links. Only an admin can make one, while no flight is confirmed
      const tripRef = adminDb.doc(`users/${TRAVELER_UID}/trips/904218`);
      const { departureDate, flightDetails } = (await tripRef.get()).data() as InternationalTripDoc;
      assert.ok(flightDetails);
      await adminDb.doc(`reviewerClaims/${sha256Hex(LINK_ADMIN_EMAIL)}`).set({ guestNumber: 91 });
      const adminClient = createTestClient('link-admin-client');
      const adminUid = await signInWithGoogle(adminClient, LINK_ADMIN_EMAIL);
      await expectPermissionDenied(() => createMagicLink(adminClient, '904218'));
      await tripRef.update({ flightDetails: null });
      await expectPermissionDenied(() => createMagicLink(travelerClient, '904218'));
      const code = await createMagicLink(adminClient, '904218');
      assert.match(code, /^[A-Za-z0-9_-]{43}$/);

      // Verify raw code does NOT exist as a doc ID; only SHA-256 hash is stored
      const rawDoc = await adminDb.collection('magicLinks').doc(code).get();
      assert.equal(rawDoc.exists, false);
      const hashedDoc = await adminDb.collection('magicLinks').doc(sha256Hex(code)).get();
      const { uid, legID, createdBy } = hashedDoc.data() ?? {};
      assert.deepEqual([uid, legID, createdBy], [TRAVELER_UID, '904218', adminUid]);

      // Malformed & unknown codes return invalid_or_expired
      const redeemUnauth = httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
        unauthClient.functions,
        'redeemMagicLink',
      );
      assert.deepEqual((await redeemUnauth({ code: 'bad-short-code' })).data, {
        status: 'invalid_or_expired',
      });

      assert.deepEqual((await redeemUnauth({ code: 'E'.repeat(43) })).data, {
        status: 'invalid_or_expired',
      });

      // Someone signed in to another account is asked first
      const redeemAsOtherUser = httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
        noTripsClient.functions,
        'redeemMagicLink',
      );
      const switchCheck = await redeemAsOtherUser({ code, confirmSwitch: false });
      assert.deepEqual(switchCheck.data, { status: 'requires_switch_confirmation' });

      // Confirming the switch returns a valid customToken for TRAVELER_UID
      const redeemed = await redeemAsOtherUser({ code, confirmSwitch: true });
      assert.equal(redeemed.data.status, 'redeemed');
      if (redeemed.data.status === 'redeemed') {
        assert.equal(redeemed.data.legID, '904218');
        const magicBrowserClient = createTestClient('magic-redeemed-client');
        const cred = await signInWithCustomToken(
          magicBrowserClient.auth,
          redeemed.data.customToken,
        );
        assert.equal(cred.user.uid, TRAVELER_UID);
      }

      // A login from before links were tied to a trip doesn't say which one it is for
      const oldLogin = createTestClient('old-link-login-client');
      await signInWithCustomToken(
        oldLogin.auth,
        await adminAuth.createCustomToken(TRAVELER_UID, { ownLink: false }),
      );
      await expectPermissionDenied(() => readTrip(oldLogin, '904218'));
      await assert.rejects(() => getResortNames(oldLogin), { code: 'functions/unauthenticated' });

      // The same link opens again through check-out day, and follows a stay that is moved
      const statusWithCheckOut = async (daysFromToday: number) => {
        await tripRef.update({
          departureDate: addDaysToIsoDate(getUtcMinus12hToday(), daysFromToday),
        });
        return (await redeemUnauth({ code })).data.status;
      };
      try {
        assert.equal(await statusWithCheckOut(7), 'redeemed');
        assert.equal(await statusWithCheckOut(0), 'redeemed');
        assert.equal(await statusWithCheckOut(-1), 'invalid_or_expired');
        await expectPermissionDenied(() => createMagicLink(adminClient, '904218'));
        assert.equal(await statusWithCheckOut(1), 'redeemed');

        // Also once the flight is confirmed, to change it. A leg that two guests share has no link
        await createMagicLink(adminClient, '904218');
        const copyRef = adminDb.doc(`users/${OTHER_UID}/trips/904218`);
        await copyRef.set((await tripRef.get()).data()!);
        await expectPermissionDenied(() => createMagicLink(adminClient, '904218'));
        await copyRef.delete();
        await tripRef.update({ flightDetails });
        assert.equal((await redeemUnauth({ code })).data.status, 'redeemed');
      } finally {
        await tripRef.update({ departureDate, flightDetails });
      }
    });

    it('opens only the trip that a link was made for, unless the guest had signed in already', async () => {
      const LEGS = ['linked-leg-1', 'linked-leg-2'];
      const admin = createTestClient('linked-admin-client');
      await adminDb.doc(`reviewerClaims/${sha256Hex(LINK_ADMIN_EMAIL)}`).set({ guestNumber: 91 });
      await signInWithGoogle(admin, LINK_ADMIN_EMAIL);
      const guest = createTestClient('linked-guest-client');
      const uid = await signInWithGoogle(guest, 'linked.guest@example.com');
      const [seeded] = buildSeedTrips(todayIso);
      const tripRefs = LEGS.map((legID) => adminDb.doc(`users/${uid}/trips/${legID}`));
      await Promise.all(
        tripRefs.map((ref, index) =>
          ref.set({ ...seeded, legID: LEGS[index], flightDetails: null }),
        ),
      );
      const codes = [await createMagicLink(admin, LEGS[0]), await createMagicLink(admin, LEGS[1])];

      const open = async (code: string, client: TestClient) => {
        const redeem = httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
          client.functions,
          'redeemMagicLink',
        );
        const reply = (await redeem({ code })).data;
        assert.ok(reply.status === 'redeemed');
        await signInWithCustomToken(client.auth, reply.customToken);
      };
      const listTrips = (client: TestClient) =>
        getDocs(
          query(
            collection(client.db, 'users', uid, 'trips'),
            where('departureDate', '>=', todayIso),
          ),
        );
      const choosePickup = (client: TestClient, legID: string) =>
        httpsCallable<SetPickupDeclinedRequest, SetPickupDeclinedResponse>(
          client.functions,
          'setPickupDeclined',
        )({ legID, pickupDeclined: true });
      const sendFlight = (client: TestClient, legID: string) =>
        httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
          client.functions,
          'submitFlightInfo',
        )({
          legID,
          flightDetails: {
            airline: 'Delta Air Lines',
            arrivalDate: seeded.arrivalDate,
            arrivalTime: '14:30',
            flightNumber: 'DL1482',
            numOfGuests: 1,
          },
        });
      const expectOnly = async (client: TestClient, own: string, other: string) => {
        assert.equal(await readTrip(client, own), true);
        await expectPermissionDenied(() => readTrip(client, other));
        await expectPermissionDenied(() => listTrips(client));
        await expectPermissionDenied(() => getDoc(doc(client.db, 'users', uid)));
        await expectPermissionDenied(() => sendFlight(client, other));
        await expectPermissionDenied(() => choosePickup(client, other));
      };

      const opened = createTestClient('linked-opened-client');
      await open(codes[0], opened);
      await expectOnly(opened, LEGS[0], LEGS[1]);
      await opened.auth.currentUser!.getIdToken(true); // Renewing the login doesn't widen it
      await expectOnly(opened, LEGS[0], LEGS[1]);
      assert.equal((await sendFlight(opened, LEGS[0])).data.outcome, 'submitted');
      assert.equal((await choosePickup(opened, LEGS[0])).data.outcome, 'saved');
      const other = (await tripRefs[1].get()).data() as InternationalTripDoc;
      assert.deepEqual([other.flightDetails, other.pickupDeclined], [null, false]);

      // The link to the other trip opens that one instead
      await open(codes[1], opened);
      await expectOnly(opened, LEGS[1], LEGS[0]);

      // Once the trips are gone, a link doesn't give its holder new demo trips, but Google sign-in does
      await open(codes[0], guest);
      assert.equal((await listTrips(guest)).size, 2);
      await Promise.all(tripRefs.map((ref) => ref.delete()));
      assert.equal(await ensureTrips(opened), false);
      assert.equal((await listTrips(guest)).size, 0);
      assert.equal(await ensureTrips(guest), true);
    });
  });

  describe('4. ensureReviewerTrips SHA-256 verified-email JIT provisioning', () => {
    it('rejects unauthenticated, unseeded, unverified-email, and duplicate-UID claims while provisioning verified reviewers once', async () => {
      const callUnauth = httpsCallable<Record<string, never>, EnsureReviewerTripsResponse>(
        unauthClient.functions,
        'ensureReviewerTrips',
      );
      await assert.rejects(
        () => callUnauth({}),
        (err: unknown) => {
          assert.equal((err as { code?: string }).code, 'functions/unauthenticated');
          return true;
        },
      );

      // An account that was set up without trips keeps none
      const callNoTrips = httpsCallable<Record<string, never>, EnsureReviewerTripsResponse>(
        noTripsClient.functions,
        'ensureReviewerTrips',
      );
      assert.deepEqual((await callNoTrips({})).data, { provisioned: false });

      // Seeded hash BUT email_verified === false -> provisioned: false
      const unverifiedClient = createTestClient('unverified-reviewer-client');
      await signInWithCustomToken(
        unverifiedClient.auth,
        await adminAuth.createCustomToken(UNVERIFIED_REVIEWER_UID),
      );
      const callUnverified = httpsCallable<Record<string, never>, EnsureReviewerTripsResponse>(
        unverifiedClient.functions,
        'ensureReviewerTrips',
      );
      assert.deepEqual((await callUnverified({})).data, { provisioned: false });

      // Verified seeded reviewer -> provisioned: true + 6 trips created relative to clientLocalDate (even when client is UTC-1d at 11pm EST!)
      const lateNightLocalDate = addDaysToIsoDate(todayIso, -1);
      const reviewerClient = createTestClient('verified-reviewer-client');
      await signInWithCustomToken(
        reviewerClient.auth,
        await adminAuth.createCustomToken(REVIEWER_UID),
      );
      const callReviewer = httpsCallable<EnsureReviewerTripsRequest, EnsureReviewerTripsResponse>(
        reviewerClient.functions,
        'ensureReviewerTrips',
      );
      assert.deepEqual((await callReviewer({ clientLocalDate: lateNightLocalDate })).data, {
        provisioned: true,
      });

      const provisionedTripsSnap = await getDocs(
        collection(reviewerClient.db, 'users', REVIEWER_UID, 'trips'),
      );
      assert.equal(provisionedTripsSnap.size, 6);
      const expectedTrips = buildSeedTrips(lateNightLocalDate, undefined, 3);
      const summary = (id: string, t: InternationalTripDoc) =>
        [id, t.legID, t.resID, t.confirmationNumber, t.name, t.arrivalDate].join(' ');
      assert.deepEqual(
        provisionedTripsSnap.docs.map((d) => summary(d.id, d.data() as InternationalTripDoc)),
        expectedTrips.map((t) => summary(t.legID, t)),
      );
      const reviewerLeg = expectedTrips[0].legID;
      assert.notEqual(reviewerLeg, '904218'); // That one is the traveler's

      // Submit an edit on Trip 1, then call ensureReviewerTrips a SECOND time:
      // must return { provisioned: false } and MUST NOT overwrite the confirmed flight details!
      const submitAsReviewer = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        reviewerClient.functions,
        'submitFlightInfo',
      );
      const editOnReviewerTrip = await submitAsReviewer({
        legID: reviewerLeg,
        flightDetails: {
          airline: 'Alaska Airlines',
          flightNumber: 'AS204',
          arrivalDate: addDaysToIsoDate(lateNightLocalDate, 7),
          arrivalTime: '15:20',
          numOfGuests: 3,
          comments: 'Must survive repeat ensureReviewerTrips call',
        },
      });
      assert.equal(editOnReviewerTrip.data.outcome, 'submitted');

      const secondProvisionCall = await callReviewer({ clientLocalDate: lateNightLocalDate });
      assert.deepEqual(secondProvisionCall.data, { provisioned: false });

      const afterRepeatSnap = await getDoc(
        doc(reviewerClient.db, 'users', REVIEWER_UID, 'trips', reviewerLeg),
      );
      const afterRepeatTrip = afterRepeatSnap.data() as InternationalTripDoc;
      assert.equal(afterRepeatTrip.arrivalConfirmed, true);
      assert.equal(afterRepeatTrip.flightDetails?.flightNumber, 'AS204');
      assert.equal(
        afterRepeatTrip.flightDetails?.comments,
        'Must survive repeat ensureReviewerTrips call',
      );

      const claimSnap = await adminDb
        .collection('reviewerClaims')
        .doc(sha256Hex(REVIEWER_EMAIL))
        .get();
      assert.equal(claimSnap.data()?.['claimedUid'], REVIEWER_UID);

      // Different UID with same email claim hash CANNOT take over an already-claimed reviewer record
      const impostorClient = createTestClient('impostor-reviewer-client');
      await signInWithCustomToken(
        impostorClient.auth,
        await adminAuth.createCustomToken(IMPOSTOR_UID),
      );
      const callImpostor = httpsCallable<Record<string, never>, EnsureReviewerTripsResponse>(
        impostorClient.functions,
        'ensureReviewerTrips',
      );
      assert.deepEqual((await callImpostor({})).data, { provisioned: false });
    });

    it('gives anyone else one trip in their Google name, and a new one once that stay is over', async () => {
      const readTrips = async (uid: string) =>
        (await adminDb.collection(`users/${uid}/trips`).orderBy('departureDate').get()).docs.map(
          (d) => d.data() as InternationalTripDoc,
        );
      const visitor = createTestClient('visitor-client');
      const uid = await signInWithGoogle(visitor, 'visitor.one@example.com', ' Maria García ');

      // Two tabs at once still make one trip
      const [first, second] = await Promise.all([
        ensureTrips(visitor, todayIso),
        ensureTrips(visitor, todayIso),
      ]);
      assert.deepEqual([first, second].sort(), [false, true]);
      const [trip, ...others] = await readTrips(uid);
      assert.equal(others.length, 0);
      assert.equal(trip.name, 'Maria García');
      assert.equal(trip.arrivalDate, addDaysToIsoDate(todayIso, 7));
      assert.equal(trip.flightDetails, null);
      assert.equal((await getDocs(collection(visitor.db, 'users', uid, 'trips'))).size, 1);

      // They can go through the whole guest process, but get none of the testers' pages
      const submit = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        visitor.functions,
        'submitFlightInfo',
      );
      const flightDetails: FlightInfoPayload = {
        airline: 'Alaska Airlines',
        flightNumber: 'AS204',
        arrivalDate: trip.arrivalDate,
        arrivalTime: '15:20',
        numOfGuests: 2,
      };
      assert.equal((await submit({ legID: trip.legID, flightDetails })).data.outcome, 'submitted');
      assert.deepEqual(await getResortNames(visitor), []);
      await expectPermissionDenied(() => getResortArrivals(visitor));
      await expectPermissionDenied(() => getReservations(visitor));

      // Someone else gets other booking numbers, and a name even if Google passes none on
      const nameless = createTestClient('nameless-visitor-client');
      const namelessUid = await signInWithGoogle(nameless, 'visitor.two@example.com');
      assert.equal(await ensureTrips(nameless, todayIso), true);
      const [otherTrip] = await readTrips(namelessUid);
      assert.equal(otherTrip.name, 'Demo Guest');
      for (const field of ['resID', 'legID', 'confirmationNumber'] as const) {
        assert.notEqual(otherTrip[field], trip[field]);
      }

      // The trip lasts through check-out day. After that, a new one starts without the old flight
      const tripRef = adminDb.doc(`users/${uid}/trips/${trip.legID}`);
      await tripRef.update({ departureDate: todayIso });
      assert.equal(await ensureTrips(visitor, todayIso), false);
      await tripRef.update({ departureDate: addDaysToIsoDate(todayIso, -1) });
      assert.equal(await ensureTrips(visitor, todayIso), true);
      const [oldTrip, newTrip, ...more] = await readTrips(uid);
      assert.equal(more.length, 0);
      assert.equal(oldTrip.flightDetails?.flightNumber, 'AS204');
      assert.notEqual(newTrip.legID, oldTrip.legID);
      assert.equal(newTrip.flightDetails, null);
      assert.equal(newTrip.arrivalDate, addDaysToIsoDate(todayIso, 7));
      await expectPermissionDenied(() => getDoc(doc(visitor.db, 'counters', 'visitorTrips')));
    });

    it('gives resort staff no trip, so that they still go straight to their arrivals', async () => {
      const email = 'staff.without.trips@example.com';
      await adminDb.doc(`resortStaff/${sha256Hex(email)}`).set({ resortName: RESORTS[0].name });
      const staff = createTestClient('staff-without-trips-client');
      const uid = await signInWithGoogle(staff, email);
      assert.equal(await ensureTrips(staff, todayIso), false);
      assert.equal((await adminDb.collection(`users/${uid}/trips`).get()).size, 0);
    });
  });

  describe('5. seed-emulator.mjs local DX persona & zero-composite-index verification', () => {
    it('seeds a guest, resort staff and an admin, who each only open their own pages', async () => {
      const seedRes = spawnSync(process.execPath, [resolve(__dirname, './seed-emulator.mjs')], {
        cwd: resolve(__dirname, '..'),
        encoding: 'utf8',
        env: process.env,
      });
      assert.equal(
        seedRes.status,
        0,
        `seed-emulator.mjs failed: ${seedRes.stderr || seedRes.stdout}`,
      );

      const seededTraveler = await adminAuth.getUserByEmail('traveler@example.com');
      assert.equal(seededTraveler.uid, 'demo-traveler-uid');
      assert.equal(seededTraveler.providerData[0]?.providerId, 'google.com');

      const seededNoTrips = await adminAuth.getUserByEmail('notrips@example.com');
      assert.equal(seededNoTrips.uid, 'demo-notrips-uid');
      assert.equal(seededNoTrips.providerData[0]?.providerId, 'google.com');

      const seededAdmin = await adminAuth.getUserByEmail('admin@example.com');
      assert.equal(seededAdmin.uid, 'demo-admin-uid');
      assert.equal(seededAdmin.displayName, 'Demo Admin');
      assert.equal(seededAdmin.providerData[0]?.providerId, 'google.com');

      // As picked from the emulator's list of Google accounts
      const signInAsSeeded = async (user: { email?: string; providerData: { uid: string }[] }) => {
        const client = createTestClient(`seeded-${user.email}`);
        const { uid: sub } = user.providerData[0];
        await signInWithCredential(
          client.auth,
          GoogleAuthProvider.credential(
            JSON.stringify({ sub, email: user.email, email_verified: true }),
          ),
        );
        return client;
      };

      // The guests see their own trips and nothing else
      await expectGuestOnly(await signInAsSeeded(seededTraveler), '904218');
      await expectGuestOnly(await signInAsSeeded(seededNoTrips), '904218');

      const staffClient = createTestClient('seeded-demo-staff-client');
      await signInWithGoogle(staffClient, 'resort@example.com');
      const board = await getResortArrivals(staffClient);
      assert.equal(board.resortName, 'Villa Del Palmar Cabo');
      assert.ok(board.pickups.length >= 3 && board.awaitingDetails.length >= 2);
      assert.deepEqual(await getResortNames(staffClient), [board.resortName]);
      await expectPermissionDenied(() => getReservations(staffClient));
      for (const { id, name } of RESORTS.filter((resort) => resort.name !== board.resortName)) {
        await expectPermissionDenied(() => getResortArrivals(staffClient, id));
        const [elsewhere] = buildDemoGuestTrips(new Date()).filter((t) => t.resortName === name);
        await expectPermissionDenied(() => createMagicLink(staffClient, elsewhere.legID));
      }
      // The traveler is on the list like anyone else. (The tests above have a guest with the same legs)
      const traveler = board.awaitingDetails.find((b) => b.confirmationNumber === 'INTL-829-8841');
      assert.equal(traveler?.legID, '904218');
      const doubles = await adminDb.collection(`users/${TRAVELER_UID}/trips`).get();
      await Promise.all(doubles.docs.map(({ ref }) => ref.delete()));
      await createMagicLink(staffClient, '904218');

      // The admin gets six trips at the first sign-in, and pages that all have something to show
      const testerClient = await signInAsSeeded(seededAdmin);
      assert.equal(await ensureTrips(testerClient), true);
      const ownTrips = await getDocs(
        collection(testerClient.db, 'users', seededAdmin.uid, 'trips'),
      );
      assert.equal(ownTrips.size, 6);
      assert.ok((await getReservations(testerClient)).reservations.length > 6);
      assert.equal((await getResortNames(testerClient)).length, RESORTS.length);
      for (const { id, name, arrivalAirport } of RESORTS) {
        const page = await getResortArrivals(testerClient, id);
        assert.deepEqual([page.resortName, page.arrivalAirport], [name, arrivalAirport]);
        assert.ok(page.pickups.length >= 1 && page.awaitingDetails.length >= 1, name);
        assert.ok(page.noPickup.length >= 1 || name === board.resortName, name);
      }

      const seededClient = createTestClient('seeded-demo-traveler-client');
      await signInWithCustomToken(
        seededClient.auth,
        await adminAuth.createCustomToken(seededTraveler.uid),
      );

      const q = query(
        collection(seededClient.db, 'users', seededTraveler.uid, 'trips'),
        where('departureDate', '>=', todayIso),
      );
      const snap = await getDocs(q);
      assert.equal(snap.size, 6);
    });
  });

  describe('6. seed-reviewers.ts hash-only reviewer authorization & claimed-trip refresh', () => {
    const SEEDED_EMAIL = 'seeded.reviewer@example.com';
    const SEEDED_UID = 'uid-seeded-reviewer';
    const claimPath = `reviewerClaims/${sha256Hex(SEEDED_EMAIL)}`;
    const tripsPath = `users/${SEEDED_UID}/trips`;
    const listDir = mkdtempSync(join(tmpdir(), 'integration-reviewers-'));
    const listPath = join(listDir, 'reviewers.json');

    after(() => rmSync(listDir, { recursive: true, force: true }));

    function runSeeder(...args: string[]) {
      const result = spawnSync(
        process.execPath,
        [
          resolve(__dirname, '../node_modules/tsx/dist/cli.mjs'),
          resolve(__dirname, './seed-reviewers.ts'),
          '--file',
          listPath,
          ...args,
        ],
        { encoding: 'utf8', env: process.env },
      );
      const output = result.stdout + result.stderr;
      assert.doesNotMatch(output, /@/, 'Seeder output must not contain emails');
      return { status: result.status, output };
    }

    async function readTrips(): Promise<InternationalTripDoc[]> {
      const snap = await adminDb.collection(tripsPath).get();
      return snap.docs.map((d) => d.data() as InternationalTripDoc);
    }

    it('authorizes by hash, lets the reviewer claim, then refreshes or resets their trips', async () => {
      // Unclaimed: stores only the hash of the normalized email and creates no Auth user
      writeFileSync(listPath, JSON.stringify([` ${SEEDED_EMAIL.toUpperCase()} `, SEEDED_EMAIL]));
      const first = runSeeder();
      assert.equal(first.status, 0, first.output);
      assert.match(first.output, /Seeding 1 reviewer/);
      const claim = (await adminDb.doc(claimPath).get()).data();
      assert.deepEqual(Object.keys(claim ?? {}).sort(), [
        'claimedAt',
        'claimedUid',
        'guestNumber',
        'seededAt',
      ]);
      assert.equal(claim?.['claimedUid'], null);
      assert.equal(claim?.['claimedAt'], null);
      await assert.rejects(() => adminAuth.getUserByEmail(SEEDED_EMAIL), /no user record/i);

      // Someone added later, even above them in the list, doesn't take their number
      const guestNumber: number = claim?.['guestNumber'];
      writeFileSync(listPath, JSON.stringify(['added.later@example.com', SEEDED_EMAIL]));
      const second = runSeeder();
      assert.equal(second.status, 0, second.output);
      const claims = await adminDb.collection('reviewerClaims').get();
      const numbers = claims.docs.map((d) => d.data()['guestNumber']).filter(Boolean);
      assert.ok(numbers.length >= 2);
      assert.equal(new Set(numbers).size, numbers.length);
      assert.equal((await adminDb.doc(claimPath).get()).data()?.['guestNumber'], guestNumber);
      writeFileSync(listPath, JSON.stringify([SEEDED_EMAIL]));

      // The reviewer signs in and claims it through the real callable
      await adminAuth.createUser({ uid: SEEDED_UID, email: SEEDED_EMAIL, emailVerified: true });
      const client = createTestClient('seeded-reviewer-client');
      await signInWithCustomToken(client.auth, await adminAuth.createCustomToken(SEEDED_UID));
      const ensureTrips = httpsCallable<EnsureReviewerTripsRequest, EnsureReviewerTripsResponse>(
        client.functions,
        'ensureReviewerTrips',
      );
      assert.deepEqual((await ensureTrips({})).data, { provisioned: true });
      const [expected] = buildSeedTrips(todayIso, undefined, guestNumber);
      const provisioned = (await readTrips()).find((t) => t.legID === expected.legID)!;
      assert.equal(provisioned.name, expected.name);
      assert.equal(provisioned.confirmationNumber, expected.confirmationNumber);

      // 40 days later: confirmed details and an in-progress draft move along with the stay
      const oldTrips = buildSeedTrips(addDaysToIsoDate(todayIso, -40), undefined, guestNumber);
      const submitted = {
        ...oldTrips[0],
        arrivalConfirmed: true,
        submissionStatus: 'submitted' as const,
        flightDetails: {
          airline: 'Alaska Airlines',
          flightNumber: 'AS204',
          arrivalDate: oldTrips[0].arrivalDate,
          arrivalTime: '15:20',
          numOfGuests: 3,
        },
        lastSubmissionId: 'reviewer-submission',
        editCount: 2,
      };
      for (const trip of [submitted, ...oldTrips.slice(1)]) {
        await adminDb.doc(`${tripsPath}/${trip.legID}`).set(trip);
      }
      const refreshed = runSeeder();
      assert.equal(refreshed.status, 0, refreshed.output);
      assert.match(refreshed.output, /6 trip\(s\) moved/);
      assert.equal((await adminDb.doc(claimPath).get()).data()?.['claimedUid'], SEEDED_UID);

      const trips = await readTrips();
      const trip1 = trips.find((t) => t.legID === oldTrips[0].legID)!;
      const trip3 = trips.find((t) => t.legID === oldTrips[2].legID)!;
      const movedDays = diffIsoDateDays(trip1.arrivalDate, submitted.arrivalDate);
      assert.ok(movedDays >= 39 && movedDays <= 41, `moved ${movedDays} days`);
      assert.deepEqual(trip1, {
        ...submitted,
        arrivalDate: addDaysToIsoDate(submitted.arrivalDate, movedDays),
        departureDate: addDaysToIsoDate(submitted.departureDate, movedDays),
        flightDetails: {
          ...submitted.flightDetails,
          arrivalDate: addDaysToIsoDate(submitted.arrivalDate, movedDays),
        },
      });
      assert.equal(trip3.flightDetails?.arrivalDate, trip3.arrivalDate);

      // Running again straight away changes nothing
      assert.match(runSeeder().output, /0 trip\(s\) moved/);
      assert.deepEqual(await readTrips(), trips);

      // A reviewer who is submitting right now is skipped, and their trips are not left locked
      const tripRef = adminDb.doc(`${tripsPath}/${trip1.legID}`);
      await tripRef.update({
        submissionStatus: 'pending',
        pendingStartedAt: new Date().toISOString(),
      });
      const skipped = runSeeder();
      assert.equal(skipped.status, 1, skipped.output);
      assert.match(skipped.output, /SKIPPED/);

      // --reset restores the original trips, including the one being submitted
      const reset = runSeeder('--reset');
      assert.equal(reset.status, 0, reset.output);
      const baseline = buildSeedTrips(
        addDaysToIsoDate(trip1.arrivalDate, -7),
        undefined,
        guestNumber,
      );
      const withoutFlightRecord = (list: InternationalTripDoc[]) =>
        list.map((t) => ({
          ...t,
          flightConfirmationNumber: null,
          flightFirstConfirmedAtMs: null,
          flightLastUpdatedAtMs: null,
        }));
      assert.deepEqual(withoutFlightRecord(await readTrips()), withoutFlightRecord(baseline));
      assert.equal((await adminDb.doc(claimPath).get()).data()?.['claimedUid'], SEEDED_UID);
    });

    it('gives a visitor the six trips as soon as they are put on the list', async () => {
      const email = 'visitor.turned.reviewer@example.com';
      const client = createTestClient('visitor-turned-reviewer-client');
      const uid = await signInWithGoogle(client, email, 'Noor Haddad');
      assert.equal(await ensureTrips(client), true);

      writeFileSync(listPath, JSON.stringify([email]));
      const added = runSeeder();
      assert.equal(added.status, 0, added.output);
      assert.match(added.output, /had tried the site as a visitor, trips added/);
      const claim = (await adminDb.doc(`reviewerClaims/${sha256Hex(email)}`).get()).data()!;
      assert.equal(claim['claimedUid'], uid);
      const trips = await adminDb.collection(`users/${uid}/trips`).get();
      assert.equal(trips.size, 7);
      assert.equal((await getResortNames(client)).length, RESORTS.length);

      // From then on they are like any other reviewer
      assert.match(runSeeder().output, /already signed in, 0 trip\(s\) moved/);
    });

    it('gives resort staff access by hash, and takes it away again', async () => {
      const email = 'front.desk@example.com';
      const staffDoc = adminDb.doc(`resortStaff/${sha256Hex(email)}`);
      const client = createTestClient('seeded-staff-client');
      await signInWithGoogle(client, email);

      writeFileSync(
        listPath,
        JSON.stringify([{ email: ' Front.Desk@example.com ', resort: 'TRYP by Wyndham Dubai' }]),
      );
      const granted = runSeeder();
      assert.equal(granted.status, 0, granted.output);
      assert.deepEqual(Object.keys((await staffDoc.get()).data()!).sort(), [
        'resortName',
        'seededAt',
      ]);
      assert.equal((await getResortArrivals(client)).resortName, 'TRYP by Wyndham Dubai');

      // Every resort has demo guests, whose dates start from today again on every run
      const demoGuests = buildDemoGuestTrips(new Date())
        .filter((t) => t.resortName === 'TRYP by Wyndham Dubai')
        .map((t) => t.name);
      assert.equal(demoGuests.length, 3);
      const oldGuests = await adminDb
        .collectionGroup('trips')
        .where('name', 'in', demoGuests)
        .get();
      for (let run = 0; run < 2; run += 1) {
        const seeded = runSeeder();
        assert.equal(seeded.status, 0, seeded.output);
        assert.match(seeded.output, /Demo guests: 20 bookings at 6 resorts/);
        const { pickups, awaitingDetails, noPickup } = await getResortArrivals(client);
        const shown = new Set([...pickups, ...awaitingDetails, ...noPickup].map((b) => b.name));
        assert.ok(demoGuests.every((name) => shown.has(name)));
        for (const guest of oldGuests.docs) {
          await guest.ref.update({ departureDate: '2020-01-06' }); // Long gone, until the next run
        }
      }

      writeFileSync(listPath, JSON.stringify([{ email, resort: null }]));
      const removed = runSeeder();
      assert.equal(removed.status, 0, removed.output);
      assert.equal((await staffDoc.get()).exists, false);
      await expectPermissionDenied(() => getResortArrivals(client));
    });

    it('gives made-up guests a new stay once they have arrived, and nobody else', async () => {
      const readTrips = async () => (await adminDb.collectionGroup('trips').get()).docs;
      const isDemoGuest = (path: string) => path.startsWith('users/demo-guest-');
      const before = new Map((await readTrips()).map((doc) => [doc.ref.path, doc.data()]));

      const later = new Date(Date.now() + 14 * 86_400_000);
      assert.equal(await moveDemoGuests(adminDb, later), 20);
      assert.equal(await moveDemoGuests(adminDb, later), 0);
      const after = await readTrips();
      assert.equal(after.filter(({ ref }) => isDemoGuest(ref.path)).length, 20);
      for (const doc of after) {
        const [old, moved] = [before.get(doc.ref.path)!, doc.data()];
        if (isDemoGuest(doc.ref.path)) {
          assert.ok(moved['arrivalDate'] > old['arrivalDate'], doc.ref.path);
          const landsOn = moved['flightDetails']?.arrivalDate ?? moved['arrivalDate'];
          assert.equal(landsOn, moved['arrivalDate'], doc.ref.path);
        } else {
          assert.deepEqual(moved, old, doc.ref.path);
        }
      }
    });
  });

  describe('7. getResorts and getResortArrivals access', () => {
    const STAFF_EMAIL = 'staff@example.com';
    const TESTER_EMAIL = 'resort.tester@example.com';
    const [OTHER_RESORT, RESORT] = RESORTS;

    it("follows a booking from missing details to pickup, and shows only the staff member's resort", async () => {
      const [trip] = buildSeedTrips(todayIso);
      const booking = {
        ...trip,
        resortName: RESORT.name,
        legID: 'resort-test-leg',
        confirmationNumber: 'RESORT-TEST',
      };
      await adminDb.doc(`users/${OTHER_UID}/trips/${booking.legID}`).set(booking);
      await adminDb.doc(`users/${NO_TRIPS_UID}/trips/other-resort`).set({
        ...booking,
        legID: 'other-resort',
        resortName: OTHER_RESORT.name,
      });
      await adminDb.doc(`resortStaff/${sha256Hex(STAFF_EMAIL)}`).set({ resortName: RESORT.name });
      const staff = createTestClient('staff-client');
      await signInWithGoogle(staff, STAFF_EMAIL);

      const base = {
        confirmationNumber: booking.confirmationNumber,
        name: booking.name,
        checkInDate: booking.arrivalDate,
        hasUnconfirmedDetails: false,
      };
      const empty = {
        resortName: RESORT.name,
        arrivalAirport: RESORT.arrivalAirport,
        today: formatIsoDateInTimeZone(RESORT.timeZone),
      };
      // Leaves out the demo guests, who stay at the same resort
      const readArrivals = async (): Promise<ResortArrivals> => {
        const all = await getResortArrivals(staff, RESORT.id);
        const isTest = (b: { confirmationNumber: string }) =>
          b.confirmationNumber === booking.confirmationNumber;
        return {
          ...all,
          pickups: all.pickups.filter(isTest),
          awaitingDetails: all.awaitingDetails.filter(isTest),
          noPickup: all.noPickup.filter(isTest),
        };
      };
      assert.deepEqual(await readArrivals(), {
        ...empty,
        pickups: [],
        awaitingDetails: [
          {
            ...base,
            checkOutDate: booking.departureDate,
            numInParty: booking.numInParty,
            legID: booking.legID,
          },
        ],
        noPickup: [],
      });

      const submit = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        otherClient.functions,
        'submitFlightInfo',
      );
      const flight: FlightInfoPayload = {
        airline: 'Alaska Airlines',
        flightNumber: 'AS204',
        arrivalDate: booking.arrivalDate,
        arrivalTime: '15:20',
        numOfGuests: 3,
        comments: 'Child car seat needed.',
      };
      const submitted = await submit({ legID: booking.legID, flightDetails: flight });
      assert.equal(submitted.data.outcome, 'submitted');
      assert.deepEqual(await readArrivals(), {
        ...empty,
        pickups: [{ ...base, flight }],
        awaitingDetails: [],
        noPickup: [],
      });

      const declinePickup = httpsCallable<SetPickupDeclinedRequest, SetPickupDeclinedResponse>(
        otherClient.functions,
        'setPickupDeclined',
      );
      await declinePickup({ legID: booking.legID, pickupDeclined: true });
      const { confirmationNumber, name, checkInDate } = base;
      assert.deepEqual(await readArrivals(), {
        ...empty,
        pickups: [],
        awaitingDetails: [],
        noPickup: [{ confirmationNumber, name, checkInDate }],
      });

      // Their own resort is also the one they get without asking for one. Others are refused
      assert.deepEqual(await getResortNames(staff), [RESORT.name]);
      assert.equal((await getResortArrivals(staff)).resortName, RESORT.name);
      await expectPermissionDenied(() => getResortArrivals(staff, OTHER_RESORT.id));

      // Staff get the function's answer only, never the database behind it
      await expectPermissionDenied(() =>
        getDocs(query(collectionGroup(staff.db, 'trips'), where('resortName', '==', RESORT.name))),
      );
      await expectPermissionDenied(() =>
        getDoc(doc(staff.db, 'resortStaff', sha256Hex(STAFF_EMAIL))),
      );
      await expectPermissionDenied(() =>
        setDoc(doc(staff.db, 'resortStaff', sha256Hex(STAFF_EMAIL)), { resortName: 'Any' }),
      );
    });

    it('opens every resort to testers, but nothing that is not a resort', async () => {
      await adminDb.doc(`reviewerClaims/${sha256Hex(TESTER_EMAIL)}`).set({ guestNumber: 90 });
      const tester = createTestClient('resort-tester-client');
      await signInWithGoogle(tester, TESTER_EMAIL);
      assert.deepEqual(
        await getResortNames(tester),
        RESORTS.map(({ name }) => name),
      );
      const pages = await Promise.all(RESORTS.map(({ id }) => getResortArrivals(tester, id)));
      assert.deepEqual(
        pages.map(({ resortName }) => resortName),
        RESORTS.map(({ name }) => name),
      );
      for (const unknown of ['no-such-resort', '', RESORT.name, 5 as unknown as string]) {
        await expectPermissionDenied(() => getResortArrivals(tester, unknown));
      }
    });

    it('gives testers every reservation of every guest, and nobody else any', async () => {
      const tester = createTestClient('admin-tester-client');
      await signInWithGoogle(tester, TESTER_EMAIL);
      const { reservations } = await getReservations(tester);
      const allTrips = await adminDb.collectionGroup('trips').get();
      const atResorts = allTrips.docs.filter((doc) =>
        RESORTS.some(({ name }) => name === doc.data()['resortName']),
      );
      assert.equal(reservations.length, atResorts.length);
      assert.deepEqual(
        [...new Set(reservations.map(({ resortName }) => resortName))].sort(),
        RESORTS.map(({ name }) => name).sort(),
      );
      assert.ok(reservations.every(({ name, legID, status }) => name && legID && status));

      for (const email of [STAFF_EMAIL, 'some.guest@example.com']) {
        const client = createTestClient(`admin-refused-${email}`);
        await signInWithGoogle(client, email);
        await expectPermissionDenied(() => getReservations(client));
      }
    });

    it('lets testers make links for every guest without a confirmed flight', async () => {
      const guestTrips = buildDemoGuestTrips(new Date());
      await Promise.all(
        guestTrips.map((trip, index) => adminDb.doc(DEMO_GUEST_TRIP_PATHS[index]).set(trip)),
      );
      const tester = createTestClient('link-tester-client');
      const uid = await signInWithGoogle(tester, TESTER_EMAIL);
      const [ownTrip, ownPastTrip] = buildSeedTrips(todayIso, undefined, 90);
      await adminDb.doc(`users/${uid}/trips/${ownTrip.legID}`).set(ownTrip);
      await adminDb.doc(`users/${uid}/trips/${ownPastTrip.legID}`).set({
        ...ownPastTrip,
        arrivalDate: addDaysToIsoDate(todayIso, -10),
        departureDate: addDaysToIsoDate(todayIso, -5),
      });

      // Every trip on the Admin page: the link works where the button shows, and only there
      const { reservations } = await getReservations(tester);
      const allTrips = await adminDb.collectionGroup('trips').get();
      const flightless = new Set(
        allTrips.docs.filter((d) => !d.data()['flightDetails']).map(({ ref }) => ref.id),
      );
      for (const { legID, status, canCreateMagicLink } of reservations) {
        assert.equal(canCreateMagicLink, status !== 'past' && flightless.has(legID), legID);
      }
      const offered = reservations.flatMap((r) => (r.canCreateMagicLink ? r.legID : []));
      const isMadeUp = (legID: string) => guestTrips.some((trip) => trip.legID === legID);
      assert.ok(offered.includes(ownTrip.legID) && !offered.includes(ownPastTrip.legID));
      assert.ok(offered.filter((legID) => !isMadeUp(legID)).length > 1);
      for (const { legID, canCreateMagicLink } of reservations) {
        if (canCreateMagicLink) {
          await createMagicLink(tester, legID);
        } else {
          await expectPermissionDenied(() => createMagicLink(tester, legID));
        }
      }

      // The link opens the made-up guest's trip, with none of the tester's access
      const index = guestTrips.findIndex((trip) => !trip.flightDetails);
      const guestTrip = guestTrips[index];
      const code = await createMagicLink(tester, guestTrip.legID);
      const opened = createTestClient('admin-link-opened');
      const redeem = httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
        opened.functions,
        'redeemMagicLink',
      );
      const reply = (await redeem({ code })).data;
      assert.ok(reply.status === 'redeemed');
      assert.equal(reply.legID, guestTrip.legID);
      const { user } = await signInWithCustomToken(opened.auth, reply.customToken);
      assert.equal(`users/${user.uid}/trips/${guestTrip.legID}`, DEMO_GUEST_TRIP_PATHS[index]);
      await expectPermissionDenied(() => getReservations(opened));

      // Guests can't make one, not even for the account that they are signed in to
      for (const client of [travelerClient, opened]) {
        await expectPermissionDenied(() => createMagicLink(client, guestTrip.legID));
      }
    });

    it('lets staff make links for every guest of their resort who has not sent a flight', async () => {
      const guestTrips = buildDemoGuestTrips(new Date());
      const staff = createTestClient('link-staff-client');
      await signInWithGoogle(staff, STAFF_EMAIL);
      const { awaitingDetails } = await getResortArrivals(staff);
      const isAwaited = (trip: InternationalTripDoc) =>
        trip.resortName === RESORT.name && !trip.flightDetails && !trip.pickupDeclined;
      const madeUp = guestTrips.filter(isAwaited).map(({ legID }) => legID);
      const listed = awaitingDetails.map(({ legID }) => legID);
      assert.ok(madeUp.length > 0 && madeUp.every((legID) => listed.includes(legID)));
      assert.ok(listed.length > madeUp.length, 'Expected real accounts on the list too');
      for (const legID of listed) {
        await createMagicLink(staff, legID);
      }
      for (const trip of guestTrips) {
        if (isAwaited(trip)) {
          await createMagicLink(staff, trip.legID);
        } else {
          await expectPermissionDenied(() => createMagicLink(staff, trip.legID));
        }
      }

      // Once the flight is in, there is nothing left to ask for
      const index = guestTrips.findIndex(isAwaited);
      const tripRef = adminDb.doc(DEMO_GUEST_TRIP_PATHS[index]);
      const flightDetails = guestTrips.find((trip) => trip.flightDetails)!.flightDetails;
      try {
        await tripRef.update({ flightDetails });
        await expectPermissionDenied(() => createMagicLink(staff, guestTrips[index].legID));
      } finally {
        await tripRef.update({ flightDetails: null });
      }
    });

    it('refuses visitors, guests, and staff who came in through a magic link', async () => {
      for (const request of [getResortArrivals, getResortNames, getReservations, getActivity]) {
        await assert.rejects(
          () => request(unauthClient),
          (err: unknown) => (err as { code?: string }).code === 'functions/unauthenticated',
        );
      }

      const guest = createTestClient('google-guest-client');
      await signInWithGoogle(guest, 'some.guest@example.com');
      await expectGuestOnly(guest, '904218');

      const signInByLink = async (email: string): Promise<TestClient> => {
        const { uid } = await adminAuth.getUserByEmail(email);
        const client = createTestClient(`magic-link-client-${uid}`);
        await signInWithCustomToken(client.auth, await adminAuth.createCustomToken(uid));
        const { claims } = await client.auth.currentUser!.getIdTokenResult();
        assert.equal(claims['email'], email);
        return client;
      };
      await expectGuestOnly(await signInByLink(STAFF_EMAIL), '904218');
      await expectGuestOnly(await signInByLink(TESTER_EMAIL), '904218');
    });

    it("never opens a tester's pages to whoever holds a link to their trip", async () => {
      const tester = createTestClient('owner-tester-client');
      const uid = await signInWithGoogle(tester, TESTER_EMAIL);
      const trip = buildSeedTrips(todayIso, undefined, 90).find(
        (t) => t.resortName === RESORT.name,
      )!;
      await adminDb.doc(`users/${uid}/trips/${trip.legID}`).set(trip);
      const staff = createTestClient('curious-staff-client');
      await signInWithGoogle(staff, STAFF_EMAIL);

      const open = async (code: string, client: TestClient): Promise<TestClient> => {
        const redeem = httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
          client.functions,
          'redeemMagicLink',
        );
        const reply = (await redeem({ code, confirmSwitch: true })).data;
        assert.ok(reply.status === 'redeemed');
        assert.equal((await signInWithCustomToken(client.auth, reply.customToken)).user.uid, uid);
        return client;
      };
      const expectEveryPage = async (client: TestClient) => {
        assert.equal((await getResortNames(client)).length, RESORTS.length);
        assert.equal((await getResortArrivals(client, RESORT.id)).resortName, RESORT.name);
        assert.ok((await getReservations(client)).reservations.length > 0);
      };

      // Staff get to see the tester's trip as a guest would, also after the login is renewed
      const byStaff = await createMagicLink(staff, trip.legID);
      const opened = await open(byStaff, createTestClient('staff-link-opened'));
      await expectGuestOnly(opened, trip.legID);
      await opened.auth.currentUser!.getIdToken(true);
      await expectGuestOnly(opened, trip.legID);
      await expectGuestOnly(await open(byStaff, opened), trip.legID);

      // Nor does the tester's own link, which could end up in anyone's hands
      const byTester = await createMagicLink(tester, trip.legID);
      const ownLink = await open(byTester, createTestClient('own-link-opened'));
      await expectGuestOnly(ownLink, trip.legID);
      await expectGuestOnly(await open(byTester, ownLink), trip.legID);

      // Signed in already, the tester keeps every page whoever made the link, also after a renewal
      await expectEveryPage(await open(byStaff, tester));
      await tester.auth.currentUser!.getIdToken(true);
      await expectEveryPage(tester);
      await expectEveryPage(await open(byTester, tester));
    });
  });

  describe('8. setPickupDeclined opt-out and the way back', () => {
    const LEG = 'opt-out-leg';
    const setDeclined = async (client: TestClient, legID: string, pickupDeclined: unknown) =>
      (
        await httpsCallable<SetPickupDeclinedRequest, SetPickupDeclinedResponse>(
          client.functions,
          'setPickupDeclined',
        )({ legID, pickupDeclined: pickupDeclined as boolean })
      ).data.outcome;
    const isError = (code: string) => (err: unknown) =>
      (err as { code?: string }).code === `functions/${code}`;

    it("refuses visitors, bad input, other guests' trips and trips that are over", async () => {
      const [trip] = buildSeedTrips(todayIso);
      await adminDb.doc(`users/${OTHER_UID}/trips/${LEG}`).set({ ...trip, legID: LEG });
      await adminDb.doc(`users/${OTHER_UID}/trips/opt-out-over`).set({
        ...trip,
        legID: 'opt-out-over',
        arrivalDate: addDaysToIsoDate(todayIso, -10),
        departureDate: addDaysToIsoDate(todayIso, -5),
      });

      await assert.rejects(setDeclined(unauthClient, LEG, true), isError('unauthenticated'));
      await assert.rejects(setDeclined(otherClient, 'a/b', true), isError('invalid-argument'));
      await assert.rejects(setDeclined(otherClient, LEG, 'yes'), isError('invalid-argument'));
      await assert.rejects(setDeclined(noTripsClient, LEG, true), isError('permission-denied'));
      await assert.rejects(
        setDeclined(otherClient, 'opt-out-over', true),
        isError('permission-denied'),
      );
    });

    it('saves the choice, keeps a confirmed flight for the way back, and waits for a submission', async () => {
      const tripRef = adminDb.doc(`users/${OTHER_UID}/trips/${LEG}`);
      const read = async () => (await tripRef.get()).data() as InternationalTripDoc;
      const submit = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        otherClient.functions,
        'submitFlightInfo',
      );
      const { arrivalDate } = await read();
      const flight = (flightNumber: string): FlightInfoPayload => ({
        airline: 'Alaska Airlines',
        flightNumber,
        arrivalDate,
        arrivalTime: '15:20',
        numOfGuests: 2,
      });

      assert.equal(await setDeclined(otherClient, LEG, true), 'saved');
      const optedOut = await read();
      assert.equal(optedOut.pickupDeclined, true);
      /** When the pickups were turned down that the log says are wanted again. */
      const readWantedAgain = async () => {
        const entries = await adminDb.collection('activity').where('legID', '==', LEG).get();
        return entries.docs
          .filter((entry) => entry.data().type === 'pickup_requested')
          .map((entry) => entry.data().createdAtMs);
      };
      assert.deepEqual(await readWantedAgain(), []);

      // Sending a flight after all, such as from an old tab, opts back in even if it is rejected
      await submit({ legID: LEG, flightDetails: flight('ZZ422') });
      assert.equal((await read()).pickupDeclined, false);
      assert.deepEqual(await readWantedAgain(), [optedOut.pickupDeclinedAtMs]);

      await submit({ legID: LEG, flightDetails: flight('AS204') });
      assert.equal((await readWantedAgain()).length, 1);
      const confirmed = await read();
      assert.equal(await setDeclined(otherClient, LEG, true), 'saved');
      const { pickupDeclinedAtMs, ...declined } = await read();
      assert.ok(Date.now() - pickupDeclinedAtMs! < 60_000);
      const { pickupDeclinedAtMs: cleared, ...before } = confirmed;
      assert.equal(cleared, null);
      assert.deepEqual(declined, { ...before, pickupDeclined: true });
      assert.equal(await setDeclined(otherClient, LEG, false), 'saved');
      assert.deepEqual(await read(), confirmed);

      await tripRef.update({
        submissionStatus: 'pending',
        pendingStartedAt: new Date().toISOString(),
      });
      assert.equal(await setDeclined(otherClient, LEG, true), 'already_in_progress');
      assert.equal((await read()).pickupDeclined, false);
      await tripRef.update({ pendingStartedAt: new Date(Date.now() - 50_000).toISOString() });
      assert.equal(await setDeclined(otherClient, LEG, true), 'saved');
    });
  });

  describe('9. activity log and getActivity', () => {
    const ADMIN_EMAIL = 'activity.admin@example.com';
    const STAFF_EMAIL = 'activity.staff@example.com';
    const LEG = 'activity-leg';

    it('records what happens to a trip once, and shows it to admins only', async () => {
      const [trip] = buildSeedTrips(todayIso);
      const tripRef = adminDb.doc(`users/${OTHER_UID}/trips/${LEG}`);
      await tripRef.set({ ...trip, legID: LEG });
      await adminDb.doc(`reviewerClaims/${sha256Hex(ADMIN_EMAIL)}`).set({ guestNumber: 92 });
      await adminDb
        .doc(`resortStaff/${sha256Hex(STAFF_EMAIL)}`)
        .set({ resortName: trip.resortName });
      const admin = createTestClient('activity-admin-client');
      const staff = createTestClient('activity-staff-client');
      await signInWithGoogle(admin, ADMIN_EMAIL);
      await signInWithGoogle(staff, STAFF_EMAIL);

      const readLog = async () => {
        const { entries } = await getActivity(admin);
        assert.deepEqual(
          entries.map(({ atMs }) => atMs),
          entries.map(({ atMs }) => atMs).sort((a, b) => b - a),
        );
        return entries.filter(({ legID }) => legID === LEG).reverse();
      };
      assert.deepEqual(await readLog(), []);

      // The guest gets a link from the staff and another from an admin, and opens one of them
      await createMagicLink(staff, LEG);
      const code = await createMagicLink(admin, LEG);
      const redeem = httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
        unauthClient.functions,
        'redeemMagicLink',
      );
      assert.equal((await redeem({ code })).data.status, 'redeemed');

      // Choosing the same again changes nothing, so it isn't news either
      const choosePickup = httpsCallable<SetPickupDeclinedRequest, SetPickupDeclinedResponse>(
        otherClient.functions,
        'setPickupDeclined',
      );
      for (const pickupDeclined of [true, true, false]) {
        await choosePickup({ legID: LEG, pickupDeclined });
      }

      const submit = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
        otherClient.functions,
        'submitFlightInfo',
      );
      const send = async (flightNumber: string) =>
        (
          await submit({
            legID: LEG,
            flightDetails: {
              airline: 'Delta Air Lines',
              flightNumber,
              arrivalDate: trip.arrivalDate,
              arrivalTime: '14:35',
              numOfGuests: 1,
              comments: 'Private note',
            },
          })
        ).data;
      await send('ZZ422');
      await send('ZZ9999');
      const first = await send('DL1482');
      const lastHourMs = Array.from({ length: MAX_SENDS_PER_HOUR - 1 }, () => Date.now());
      await tripRef.update({ recentSendsMs: lastHourMs });
      const second = await send('DL1490');
      for (let attempt = 0; attempt < 2; attempt += 1) {
        assert.equal((await send('DL1500')).outcome, 'too_many_sends');
      }

      const log = await readLog();
      const { name, confirmationNumber, resortName } = trip;
      assert.deepEqual(
        log.map(({ id, atMs, createdAtMs, updatedAtMs, ...entry }) => entry),
        [
          { type: 'link_created', createdBy: 'resort' },
          { type: 'link_created', createdBy: 'admin' },
          { type: 'link_opened' },
          { type: 'pickup_declined' },
          { type: 'pickup_requested' },
          {
            type: 'flight_failed',
            flightNumber: 'ZZ422',
            reason: 'Upstream rejected submission (422)',
          },
          {
            type: 'flight_unconfirmed',
            flightNumber: 'ZZ9999',
            reason: 'Simulated upstream timeout (ZZ9999)',
          },
          {
            type: 'flight_confirmed',
            flightNumber: 'DL1482',
            flightConfirmationNumber: first.flightConfirmationNumber,
          },
          { type: 'limit_reached' },
          {
            type: 'flight_changed',
            flightNumber: 'DL1490',
            flightConfirmationNumber: second.flightConfirmationNumber,
          },
        ].map((entry) => ({ ...entry, legID: LEG, name, confirmationNumber, resortName })),
      );

      // A change has the time of what it changed as well
      const timeOf = (type: string) => log.find((entry) => entry.type === type)!.atMs;
      const changes = new Map([
        ['pickup_requested', timeOf('pickup_declined')],
        ['flight_changed', timeOf('flight_confirmed')],
      ]);
      for (const { type, atMs, createdAtMs, updatedAtMs } of log) {
        const changedAtMs = changes.get(type);
        assert.deepEqual(
          [createdAtMs, updatedAtMs],
          changedAtMs ? [changedAtMs, atMs] : [atMs, null],
          type,
        );
      }

      // Stored with a date to be deleted on, and without anything private
      const stored = await adminDb.collection('activity').where('legID', '==', LEG).get();
      assert.equal(stored.size, log.length);
      for (const entry of stored.docs) {
        const { atMs, expiresAt } = entry.data();
        assert.equal(expiresAt.toMillis() - atMs, ACTIVITY_DAYS * 24 * 60 * 60 * 1000);
        const text = JSON.stringify([entry.id, entry.data()]);
        for (const secret of [code, sha256Hex(code), OTHER_UID, 'Private note', '@']) {
          assert.ok(!text.includes(secret), `Expected no ${secret} in ${text}`);
        }
      }

      for (const client of [staff, otherClient]) {
        await expectPermissionDenied(() => getActivity(client));
      }
    });
  });

  describe('10. waking up functions', () => {
    it('starts a function for anyone, but answers nothing and changes nothing', async () => {
      const tripRef = adminDb.doc(`users/${TRAVELER_UID}/trips/904218`);
      const before = (await tripRef.get()).data();
      const wake = async ({ functions }: TestClient, name: string, data = {}) =>
        (await httpsCallable(functions, name)({ ...data, wakeUp: true })).data;

      for (const client of [unauthClient, travelerClient]) {
        for (const name of [
          'getResorts',
          'ensureReviewerTrips',
          'getReservations',
          'getActivity',
        ]) {
          assert.equal(await wake(client, name), null, name);
        }
      }
      // Not even with details that could be sent
      const flightDetails: FlightInfoPayload = {
        airline: 'Delta Air Lines',
        flightNumber: 'DL1482',
        arrivalDate: addDaysToIsoDate(todayIso, 7),
        arrivalTime: '14:35',
        numOfGuests: 1,
      };
      const legID = '904218';
      assert.equal(await wake(travelerClient, 'submitFlightInfo', { legID, flightDetails }), null);
      const choice = { legID, pickupDeclined: true };
      assert.equal(await wake(travelerClient, 'setPickupDeclined', choice), null);
      assert.equal(await wake(travelerClient, 'createMagicLink', { legID }), null);
      assert.equal(await wake(travelerClient, 'cancelMagicLinks', { legID }), null);
      const disabling = { legID, disabled: true };
      assert.equal(await wake(travelerClient, 'setAccountDisabled', disabling), null);
      assert.deepEqual((await tripRef.get()).data(), before);

      // Everything else is still refused
      await expectPermissionDenied(() => getReservations(travelerClient));
      await expectPermissionDenied(() => getActivity(travelerClient));
    });
  });

  describe('11. logins that ended', () => {
    const TESTER_EMAIL = 'ended.tester@example.com';
    const FUNCTIONS_WITH_LOGIN = [
      'cancelMagicLinks',
      'createMagicLink',
      'ensureReviewerTrips',
      'getActivity',
      'getReservations',
      'getResortArrivals',
      'getResorts',
      'setAccountDisabled',
      'setPickupDeclined',
      'submitFlightInfo',
    ];

    /** The code that each function answers with. Nothing that is sent along is valid. */
    const answersTo = (client: TestClient) =>
      Promise.all(
        FUNCTIONS_WITH_LOGIN.map((name) =>
          httpsCallable(
            client.functions,
            name,
          )({ resortId: 'nowhere' }).then(
            () => 'ok',
            (error: { code: string }) => error.code,
          ),
        ),
      );
    const allRefused = FUNCTIONS_WITH_LOGIN.map(() => 'functions/unauthenticated');

    before(async () => {
      await adminDb.doc(`reviewerClaims/${sha256Hex(TESTER_EMAIL)}`).set({ guestNumber: 93 });
    });

    it('refuses an account from the moment it is disabled, and lets it back in after that', async () => {
      const tester = createTestClient('disabled-tester-client');
      const uid = await signInWithGoogle(tester, TESTER_EMAIL);
      assert.ok(!(await answersTo(tester)).includes('functions/unauthenticated'));

      await adminAuth.updateUser(uid, { disabled: true });
      assert.deepEqual(await answersTo(tester), allRefused);
      await adminAuth.updateUser(uid, { disabled: false });
      assert.ok(!(await answersTo(tester)).includes('functions/unauthenticated'));
    });

    it("refuses a login that was revoked, also when it opens the account's own magic link", async () => {
      const tester = createTestClient('revoked-tester-client');
      const uid = await signInWithGoogle(tester, TESTER_EMAIL);
      await ensureTrips(tester);
      const [trip] = buildSeedTrips(todayIso, undefined, 93);
      const code = await createMagicLink(tester, trip.legID);
      assert.equal((await getResortNames(tester)).length, RESORTS.length);

      // Logins count in whole seconds, so the next one has to start in a later second
      await new Promise((resolve) => setTimeout(resolve, 1_100));
      await adminAuth.revokeRefreshTokens(uid);
      assert.deepEqual(await answersTo(tester), allRefused);

      // It still holds a login token, but only gets in as anyone with the link would
      const redeem = httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
        tester.functions,
        'redeemMagicLink',
      );
      const reply = (await redeem({ code })).data;
      assert.ok(reply.status === 'redeemed');
      const opened = createTestClient('revoked-tester-link-client');
      await signInWithCustomToken(opened.auth, reply.customToken);
      await expectGuestOnly(opened, trip.legID);

      // Signing in again opens everything again
      const again = createTestClient('returning-tester-client');
      assert.equal(await signInWithGoogle(again, TESTER_EMAIL), uid);
      assert.equal((await getResortNames(again)).length, RESORTS.length);
    });

    it("cancels a trip's magic links and the logins they gave, but not the guest's own", async () => {
      const guestEmail = 'ended.guest@example.com';
      const staffEmail = 'ended.staff@example.com';
      const own = createTestClient('ended-guest-client');
      const uid = await signInWithGoogle(own, guestEmail);
      const [seeded] = buildSeedTrips(todayIso);
      const trip = { ...seeded, legID: 'ended-leg', flightDetails: null };
      const tripRef = adminDb.doc(`users/${uid}/trips/${trip.legID}`);
      await tripRef.set(trip);
      await adminDb
        .doc(`resortStaff/${sha256Hex(staffEmail)}`)
        .set({ resortName: trip.resortName });
      const admin = createTestClient('ended-admin-client');
      await signInWithGoogle(admin, TESTER_EMAIL);
      const staff = createTestClient('ended-staff-client');
      await signInWithGoogle(staff, staffEmail);

      const redeem = async (code: string, client: TestClient) =>
        (
          await httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
            client.functions,
            'redeemMagicLink',
          )({ code, confirmSwitch: true })
        ).data;
      const open = async (code: string, client: TestClient) => {
        const reply = await redeem(code, client);
        assert.ok(reply.status === 'redeemed');
        await signInWithCustomToken(client.auth, reply.customToken);
        return client;
      };
      const hasMagicLink = async () => {
        const { reservations } = await getReservations(admin, {
          ...NO_FILTERS,
          search: trip.legID,
        });
        return reservations.map((reservation) => reservation.hasMagicLink);
      };

      assert.deepEqual(await hasMagicLink(), [false]);
      const codes = [
        await createMagicLink(admin, trip.legID),
        await createMagicLink(staff, trip.legID),
      ];
      assert.deepEqual(await hasMagicLink(), [true]);
      const opened = await open(codes[0], createTestClient('ended-link-client'));
      const openedElsewhere = await open(codes[1], createTestClient('ended-link-client-2'));
      const ownThroughLink = await open(codes[0], own);
      for (const client of [opened, openedElsewhere, ownThroughLink]) {
        assert.equal(await readTrip(client, trip.legID), true);
        assert.ok(!(await answersTo(client)).includes('functions/unauthenticated'));
      }

      // Only admins can, and also once the flight is confirmed, as links go on working then
      await tripRef.update({ flightDetails: seeded.flightDetails ?? { flightNumber: 'DL1482' } });
      for (const client of [opened, staff]) {
        await expectPermissionDenied(() => cancelMagicLinks(client, trip.legID));
      }
      assert.equal(await cancelMagicLinks(admin, trip.legID), 2);
      assert.deepEqual(await hasMagicLink(), [false]);

      for (const code of codes) {
        assert.deepEqual(await redeem(code, unauthClient), { status: 'invalid_or_expired' });
      }
      for (const client of [opened, openedElsewhere]) {
        assert.deepEqual(await answersTo(client), allRefused);
        await expectPermissionDenied(() => readTrip(client, trip.legID));
        await client.auth.currentUser!.getIdToken(true); // A renewed login doesn't get in either
        assert.deepEqual(await answersTo(client), allRefused);
        await expectPermissionDenied(() => readTrip(client, trip.legID));
      }
      // The guest was signed in with Google before opening the link, so that login is their own
      assert.equal(await readTrip(ownThroughLink, trip.legID), true);
      assert.ok(!(await answersTo(ownThroughLink)).includes('functions/unauthenticated'));

      // Cancelling nothing isn't logged, and a new link works like any other
      assert.equal(await cancelMagicLinks(admin, trip.legID), 0);
      const { entries } = await getActivity(admin);
      const cancelled = entries.filter(({ type }) => type === 'links_cancelled');
      assert.deepEqual(
        cancelled.map(({ legID }) => legID),
        [trip.legID],
      );
      await tripRef.update({ flightDetails: null });
      const again = await open(await createMagicLink(admin, trip.legID), opened);
      assert.equal(await readTrip(again, trip.legID), true);
      await tripRef.delete();
    });

    describe('with the button on the Admin page', () => {
      const [seeded] = buildSeedTrips(todayIso);
      const LEGS = ['disabled-leg-1', 'disabled-leg-2'];
      const GUEST_EMAIL = 'disabled.guest@example.com';
      let admin: TestClient;

      const addTrips = (uid: string, legIDs: string[]) =>
        Promise.all(
          legIDs.map((legID) =>
            adminDb
              .doc(`users/${uid}/trips/${legID}`)
              .set({ ...seeded, legID, flightDetails: null }),
          ),
        );
      const redeem = async (code: string) =>
        (
          await httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
            unauthClient.functions,
            'redeemMagicLink',
          )({ code })
        ).data;
      const open = async (code: string, name: string) => {
        const reply = await redeem(code);
        assert.ok(reply.status === 'redeemed');
        const client = createTestClient(name);
        await signInWithCustomToken(client.auth, reply.customToken);
        return client;
      };
      const accountOf = async (legID: string) => {
        const { reservations } = await getReservations(admin, { ...NO_FILTERS, search: legID });
        return reservations.find((reservation) => reservation.legID === legID)?.account;
      };

      before(async () => {
        admin = createTestClient('disabling-admin-client');
        await signInWithGoogle(admin, TESTER_EMAIL);
      });

      it('shuts an account out of everything at once, until it is enabled again', async () => {
        const guest = createTestClient('disabled-guest-client');
        const uid = await signInWithGoogle(guest, GUEST_EMAIL);
        await addTrips(uid, LEGS);
        const code = await createMagicLink(admin, LEGS[0]);
        const opened = await open(code, 'disabled-guest-link-client');
        assert.equal(await accountOf(LEGS[1]), 'active');

        // Logins count in whole seconds, so disabling has to happen in a later one
        await new Promise((resolve) => setTimeout(resolve, 1_100));
        assert.deepEqual((await setAccountDisabled(admin, LEGS[0], true)).sort(), LEGS);
        for (const client of [guest, opened]) {
          assert.deepEqual(await answersTo(client), allRefused);
          // With the login token that they still have, which is good for an hour
          await expectPermissionDenied(() => readTrip(client, LEGS[0]));
        }
        await assert.rejects(
          () => signInWithGoogle(createTestClient('disabled-guest-again'), GUEST_EMAIL),
          { code: 'auth/user-disabled' },
        );
        assert.deepEqual(await redeem(code), { status: 'invalid_or_expired' });
        await expectPermissionDenied(() => createMagicLink(admin, LEGS[1]));
        assert.deepEqual(
          [await accountOf(LEGS[0]), await accountOf(LEGS[1])],
          ['disabled', 'disabled'],
        );

        // From any of its trips. Doing it twice changes nothing more
        await setAccountDisabled(admin, LEGS[1], true);
        await setAccountDisabled(admin, LEGS[1], false);
        await setAccountDisabled(admin, LEGS[0], false);
        assert.equal(await accountOf(LEGS[0]), 'active');
        assert.deepEqual(await answersTo(guest), allRefused); // Has to sign in again
        const back = createTestClient('enabled-guest-client');
        assert.equal(await signInWithGoogle(back, GUEST_EMAIL), uid);
        assert.equal(await readTrip(back, LEGS[1]), true);
        assert.ok(!(await answersTo(back)).includes('functions/unauthenticated'));
        assert.equal(await readTrip(await open(code, 'enabled-guest-link-client'), LEGS[0]), true);

        const { entries } = await getActivity(admin);
        assert.deepEqual(
          entries
            .filter(({ type, legID }) => type.startsWith('account_') && LEGS.includes(legID))
            .map(({ type, legID }) => [type, legID]),
          [
            ['account_enabled', LEGS[1]],
            ['account_disabled', LEGS[0]],
          ],
        );
      });

      it('also works for a guest who never signed in, and so has no login to disable', async () => {
        const legID = 'never-signed-in-leg';
        await addTrips('uid-never-signed-in', [legID]);
        const code = await createMagicLink(admin, legID);
        const openedBefore = await redeem(code);
        assert.ok(openedBefore.status === 'redeemed');
        assert.deepEqual(await setAccountDisabled(admin, legID, true), [legID]);
        assert.equal(await accountOf(legID), 'disabled');
        assert.deepEqual(await redeem(code), { status: 'invalid_or_expired' });

        // Firebase Auth didn't know this account yet, so it still accepts the login
        const late = createTestClient('late-sign-in-client');
        await signInWithCustomToken(late.auth, openedBefore.customToken);
        assert.deepEqual(await answersTo(late), allRefused);
        await expectPermissionDenied(() => readTrip(late, legID));

        await setAccountDisabled(admin, legID, false);
        assert.equal(await readTrip(await open(code, 'first-sign-in-client'), legID), true);
      });

      it("refuses guests, staff, bad input and every admin's account, so no admin is locked out", async () => {
        const staffEmail = 'disabling.staff@example.com';
        await adminDb
          .doc(`resortStaff/${sha256Hex(staffEmail)}`)
          .set({ resortName: seeded.resortName });
        const staff = createTestClient('disabling-staff-client');
        await signInWithGoogle(staff, staffEmail);
        for (const client of [staff, travelerClient]) {
          await expectPermissionDenied(() => setAccountDisabled(client, LEGS[0], true));
        }
        await expectPermissionDenied(() => setAccountDisabled(admin, 'no-such-leg', true));
        const callable = httpsCallable(admin.functions, 'setAccountDisabled');
        for (const request of [{ legID: LEGS[0] }, { legID: '../x', disabled: true }]) {
          await assert.rejects(() => callable(request), { code: 'functions/invalid-argument' });
        }

        // The tester's own trips, and someone who was put on the list after getting a trip
        await ensureTrips(admin);
        const [own] = buildSeedTrips(todayIso, undefined, 93);
        assert.equal(await accountOf(own.legID), 'admin');
        const late = createTestClient('late-admin-client');
        const lateEmail = 'late.admin@example.com';
        await addTrips(await signInWithGoogle(late, lateEmail), ['late-admin-leg']);
        await adminDb.doc(`reviewerClaims/${sha256Hex(lateEmail)}`).set({ guestNumber: 95 });
        for (const legID of [own.legID, 'late-admin-leg']) {
          await assert.rejects(() => setAccountDisabled(admin, legID, true), {
            code: 'functions/failed-precondition',
          });
        }
        assert.equal((await getResortNames(admin)).length, RESORTS.length);
      });
    });
  });

  describe('12. Admin pages with more trips than fit in one reply', () => {
    const ADMIN_EMAIL = 'busy.admin@example.com';
    const CURRENT = 130;
    const PAST = 110;
    const soonMs = Date.now() + 60 * 60_000; // After everything that the other tests do
    const [seeded] = buildSeedTrips(todayIso).filter(({ flightDetails }) => flightDetails);
    // Several share each check-out day, and so do the last of one page and the first of the next
    const trips = Array.from({ length: CURRENT + PAST }, (_, index): InternationalTripDoc => {
      const isPast = index >= CURRENT;
      return {
        ...seeded,
        legID: `busy-${String(index).padStart(3, '0')}`,
        name: index === CURRENT - 1 ? 'Zoë Last' : 'Busy Guest',
        departureDate: addDaysToIsoDate(
          todayIso,
          isPast ? index - 400 : 30 + Math.floor(index / 7),
        ),
        flightFirstConfirmedAtMs: soonMs + index,
        flightLastUpdatedAtMs: soonMs + index,
      };
    });
    const tripRef = ({ legID }: InternationalTripDoc) =>
      adminDb.doc(`users/uid-busy-guest/trips/${legID}`);
    const busyLegs = ({ reservations }: Pick<GetReservationsResponse, 'reservations'>) =>
      reservations.map(({ legID }) => legID).filter((legID) => legID.startsWith('busy-'));
    let admin: TestClient;

    before(async () => {
      await adminDb.doc(`reviewerClaims/${sha256Hex(ADMIN_EMAIL)}`).set({ guestNumber: 94 });
      admin = createTestClient('busy-admin-client');
      await signInWithGoogle(admin, ADMIN_EMAIL);
      const batch = adminDb.batch();
      trips.forEach((trip) => batch.set(tripRef(trip), trip));
      await batch.commit();
    });
    after(async () => {
      const batch = adminDb.batch();
      trips.forEach((trip) => batch.delete(tripRef(trip)));
      await batch.commit();
    });

    it('lists every trip once, page by page, with the stays that are over last', async () => {
      const first = await getReservationsPage(admin);
      assert.equal(first.reservations.length, 100);
      assert.ok(first.next);

      const { reservations } = await getReservations(admin);
      assert.equal(reservations.length, first.total);
      assert.deepEqual(
        busyLegs({ reservations }),
        trips.map(({ legID }) => legID),
      );
    });

    it('searches and filters the trips of every page at once', async () => {
      const last = trips[CURRENT - 1];
      const found = await getReservationsPage(admin, {
        filters: { ...NO_FILTERS, search: 'zoe last' },
      });
      assert.deepEqual(busyLegs(found), [last.legID]);
      assert.equal(found.next, null);

      const past: ReservationFilters = {
        search: 'busy',
        resortName: seeded.resortName,
        kind: 'past',
      };
      assert.deepEqual(
        busyLegs(await getReservations(admin, past)),
        trips.slice(CURRENT).map(({ legID }) => legID),
      );
      const [{ name: otherResort }] = RESORTS.filter(({ name }) => name !== seeded.resortName);
      for (const nothing of [{ resortName: otherResort }, { kind: 'needs-info' as const }]) {
        const filters = { ...NO_FILTERS, search: 'busy', ...nothing };
        assert.deepEqual(busyLegs(await getReservations(admin, filters)), []);
      }
    });

    it('refuses filters and places in the list that the page never sends', async () => {
      const callable = httpsCallable(admin.functions, 'getReservations');
      for (const request of [{ filters: { search: 'x' } }, { after: { section: 9 } }]) {
        await assert.rejects(() => callable(request), { code: 'functions/invalid-argument' });
      }
    });

    it('keeps the newest entries in the Activity Log', async () => {
      const { entries } = await getActivity(admin);
      assert.equal(entries.length, 200);
      assert.deepEqual(
        entries.map(({ legID }) => legID),
        trips
          .map(({ legID }) => legID)
          .reverse()
          .slice(0, 200),
      );
    });
  });

  describe('13. signing in with a password', () => {
    const PASSWORD = 'correct horse battery';

    /** Chooses a password through the emailed link, as the sign-in page has it. */
    async function choosePassword({ auth }: TestClient, email: string): Promise<void> {
      await createUserWithEmailAndPassword(auth, email, 'nobody knows this one').catch(
        ({ code }: { code: string }) => assert.equal(code, 'auth/email-already-in-use'),
      );
      await sendPasswordResetEmail(auth, email);
      const url = `http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_ID}/oobCodes`;
      const { oobCodes } = (await (await fetch(url)).json()) as {
        oobCodes: { email: string; oobCode: string }[];
      };
      const sent = oobCodes.findLast((mail) => mail.email === email);
      await confirmPasswordReset(auth, sent!.oobCode, PASSWORD);
    }
    const signIn = async ({ auth }: TestClient, email: string, password = PASSWORD) =>
      (await signInWithEmailAndPassword(auth, email, password)).user.uid;
    const countTrips = async ({ auth, db }: TestClient) =>
      (await getDocs(collection(db, 'users', auth.currentUser!.uid, 'trips'))).size;

    it('gives nothing to whoever registers an address that is not theirs', async () => {
      const email = 'password.owner@example.com';
      await adminDb.doc(`reviewerClaims/${sha256Hex(email)}`).set({ guestNumber: 96 });
      const stranger = createTestClient('password-stranger-client');
      await createUserWithEmailAndPassword(stranger.auth, email, 'known to a stranger');
      assert.equal(await ensureTrips(stranger, todayIso), false);
      assert.deepEqual(await getResortNames(stranger), []);

      // The owner's own password replaces that one, and ends its logins
      await new Promise((resolve) => setTimeout(resolve, 1_100)); // They count in whole seconds
      const owner = createTestClient('password-owner-client');
      await choosePassword(owner, email);
      await assert.rejects(() => signIn(stranger, email, 'known to a stranger'));
      await assert.rejects(
        () => getResortNames(stranger),
        (err: unknown) => (err as { code?: string }).code === 'functions/unauthenticated',
      );
      await signIn(owner, email);
      assert.equal(await ensureTrips(owner, todayIso), true);
      assert.equal(await countTrips(owner), 6);
    });

    it('keeps the account and trip of a guest who used Google before, and both ways in', async () => {
      const email = 'password.and.google@example.com';
      const uid = await signInWithGoogle(createTestClient('password-google-client'), email);
      const client = createTestClient('password-too-client');
      await choosePassword(client, email);
      assert.equal(await signIn(client, email), uid);
      assert.equal(await ensureTrips(client, todayIso), true);

      const again = createTestClient('password-google-again-client');
      assert.equal(await signInWithGoogle(again, email), uid);
      assert.equal(await countTrips(again), 1);
      assert.equal(await signIn(client, email), uid);
      assert.equal(await countTrips(client), 1);
    });

    it('opens only guest pages to admins and staff, also after their own magic link', async () => {
      const adminEmail = 'password.admin@example.com';
      const staffEmail = 'password.staff@example.com';
      await adminDb.doc(`reviewerClaims/${sha256Hex(adminEmail)}`).set({ guestNumber: 97 });
      await adminDb
        .doc(`resortStaff/${sha256Hex(staffEmail)}`)
        .set({ resortName: RESORTS[0].name });
      const staff = createTestClient('password-staff-client');
      await choosePassword(staff, staffEmail);
      await signIn(staff, staffEmail);
      await expectGuestOnly(staff, '904218');

      const admin = createTestClient('password-admin-client');
      await choosePassword(admin, adminEmail);
      const uid = await signIn(admin, adminEmail);
      await ensureTrips(admin, todayIso);
      const trip = buildSeedTrips(todayIso, undefined, 97).find((t) => !t.flightDetails)!;
      await expectGuestOnly(admin, trip.legID);

      const withGoogle = createTestClient('password-admin-google-client');
      assert.equal(await signInWithGoogle(withGoogle, adminEmail), uid);
      assert.equal((await getResortNames(withGoogle)).length, RESORTS.length);
      const code = await createMagicLink(withGoogle, trip.legID);
      const open = async (client: TestClient) => {
        const redeem = httpsCallable<RedeemMagicLinkRequest, RedeemMagicLinkResponse>(
          client.functions,
          'redeemMagicLink',
        );
        const reply = (await redeem({ code })).data;
        assert.ok(reply.status === 'redeemed');
        await signInWithCustomToken(client.auth, reply.customToken);
      };

      // They were signed in already, so they keep their trips, also when opening it once more
      await signIn(admin, adminEmail);
      for (let times = 0; times < 2; times++) {
        await open(admin);
        assert.equal(await countTrips(admin), 6);
        await expectGuestOnly(admin, trip.legID);
      }
      const holder = createTestClient('password-link-holder-client');
      await open(holder);
      await expectPermissionDenied(() => countTrips(holder));
    });
  });
});
