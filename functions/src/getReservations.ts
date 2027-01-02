import {
  FieldPath,
  getFirestore,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  filterReservations,
  NO_FILTERS,
  RESERVATION_KINDS,
  type ReservationFilters,
} from '../../shared/admin-filters';
import {
  addDaysToIsoDate,
  formatIsoDateInTimeZone,
  getUtcMinus12hToday,
  isValidIsoCalendarDate,
  validateLegId,
  type GetReservationsResponse,
  type InternationalTripDoc,
  type Reservation,
  type ReservationCursor,
  type ReservationStatus,
} from '../../shared/flight-info.schema';
import { RESORTS } from '../../shared/resorts';
import { requireReviewer } from './accessibleResorts';
import { SITE_ORIGINS } from './siteOrigins';
import { wakeable } from './wakeable';

/** How many trips are read at a time. A page has at least as many, unless there are no more. */
export const PAGE_SIZE = 100;
/** Ends the search for a page that few trips match, so that no call takes long or reads them all. */
const MAX_TRIPS_READ = 1000;
const MAX_SEARCH_LENGTH = 200;

function readStatus(trip: InternationalTripDoc, today: string): ReservationStatus {
  if (trip.departureDate < today) {
    return 'past';
  }
  if (trip.pickupDeclined) {
    return 'no-pickup';
  }
  return trip.flightDetails ? 'confirmed' : 'needs-info';
}

/** Picks out what the Admin page shows, leaving out account IDs, comments and submission errors. */
export function buildReservation(trip: InternationalTripDoc, today: string): Reservation {
  const status = readStatus(trip, today);
  const flight = trip.pickupDeclined ? null : trip.flightDetails;
  const createdAtMs = trip.flightFirstConfirmedAtMs ?? null;
  const updatedAtMs = trip.flightLastUpdatedAtMs ?? null;
  return {
    name: trip.name,
    resID: trip.resID,
    legID: trip.legID,
    confirmationNumber: trip.confirmationNumber,
    resortName: trip.resortName,
    checkInDate: trip.arrivalDate,
    checkOutDate: trip.departureDate,
    numOfGuests: flight?.numOfGuests ?? trip.numInParty,
    status,
    // Set while a submission is running, and kept if it failed or its reply was lost
    hasUnconfirmedDetails:
      (status === 'needs-info' || status === 'confirmed') &&
      trip.lastAttemptedFlightDetails !== null,
    canCreateMagicLink: !trip.flightDetails && status !== 'past',
    hasMagicLink: false, // The trip itself doesn't say, so addAccessInfo fills in these two
    account: 'active',
    flight: flight && {
      flightNumber: flight.flightNumber,
      arrivalDate: flight.arrivalDate,
      arrivalTime: flight.arrivalTime,
      createdAtMs,
      updatedAtMs: updatedAtMs === createdAtMs ? null : updatedAtMs,
    },
  };
}

/** `null` for anything that the website would never send, like the next one. */
export function parseFilters(data: unknown): ReservationFilters | null {
  const { search, resortName, kind } = (data ?? NO_FILTERS) as Record<string, unknown>;
  const resort = RESORTS.find(({ name }) => name === resortName);
  const knownKind = RESERVATION_KINDS.find((choice) => choice === kind);
  if (typeof search !== 'string' || (!resort && resortName !== '') || (!knownKind && kind !== '')) {
    return null;
  }
  return {
    search: search.slice(0, MAX_SEARCH_LENGTH),
    resortName: resort?.name ?? '',
    kind: knownKind ?? '',
  };
}

export function parseCursor(data: unknown): ReservationCursor | null {
  const { section, last } = (data ?? { section: 0 }) as Record<string, unknown>;
  if (section !== 0 && section !== 1) {
    return null;
  }
  if (!last) {
    return { section };
  }
  const { checkOutDate, legID } = last as Record<string, unknown>;
  const legCheck = validateLegId(legID);
  return typeof checkOutDate === 'string' && isValidIsoCalendarDate(checkOutDate) && legCheck.valid
    ? { section, last: { checkOutDate, legID: legCheck.legID } }
    : null;
}

/** The parts that the list is read in, leaving out the one that the filters rule out anyway. */
function listSections(trips: Query, { kind }: ReservationFilters, now: Date): Query[] {
  const firstToday = getUtcMinus12hToday(now); // Anywhere on Earth it is this day or a later one
  const current = trips.where('departureDate', '>=', firstToday);
  switch (kind) {
    case '':
      return [current, trips.where('departureDate', '<', firstToday)];
    case 'past': // By the date at the resort, which is up to two days later
      return [trips.where('departureDate', '<', addDaysToIsoDate(firstToday, 2))];
    default:
      return [current];
  }
}

/** Firestore takes at most 30 values to look for at once. */
const MAX_VALUES = 30;

async function findByValues(
  query: Query,
  field: string | FieldPath,
  values: readonly string[],
): Promise<QueryDocumentSnapshot[]> {
  const parts = Array.from({ length: Math.ceil(values.length / MAX_VALUES) }, (_, index) =>
    values.slice(index * MAX_VALUES, (index + 1) * MAX_VALUES),
  );
  const snaps = await Promise.all(parts.map((part) => query.where(field, 'in', part).get()));
  return snaps.flatMap(({ docs }) => docs);
}

/** Adds which trips have magic links, and what can be done with the accounts that they belong to. */
async function addAccessInfo(
  reservations: readonly Reservation[],
  uidOf: ReadonlyMap<string, string>,
): Promise<Reservation[]> {
  const db = getFirestore();
  const legIDs = reservations.map(({ legID }) => legID);
  const uids = [...new Set(legIDs.map((legID) => uidOf.get(legID)!))];
  const [links, disabled, reviewers] = await Promise.all([
    findByValues(db.collection('magicLinks').select('legID'), 'legID', legIDs),
    findByValues(db.collection('disabledAccounts').select(), FieldPath.documentId(), uids),
    findByValues(db.collection('reviewerClaims').select('claimedUid'), 'claimedUid', uids),
  ]);
  const linkedLegs = new Set(links.map((link) => link.get('legID')));
  const disabledUids = new Set(disabled.map(({ id }) => id));
  const reviewerUids = new Set(reviewers.map((reviewer) => reviewer.get('claimedUid')));
  return reservations.map((reservation) => {
    const uid = uidOf.get(reservation.legID)!;
    return {
      ...reservation,
      hasMagicLink: linkedLegs.has(reservation.legID),
      account: disabledUids.has(uid) ? 'disabled' : reviewerUids.has(uid) ? 'admin' : 'active',
    };
  });
}

/** The next trips that match the filters, one entry per leg, and where to go on after them. */
async function readPage(
  filters: ReservationFilters,
  after: ReservationCursor,
  now: Date,
): Promise<Omit<GetReservationsResponse, 'total'>> {
  const todayAt = new Map<string, string>(
    RESORTS.map(({ name, timeZone }) => [name, formatIsoDateInTimeZone(timeZone, now)]),
  );
  const trips = getFirestore()
    .collectionGroup('trips')
    .where('resortName', 'in', filters.resortName ? [filters.resortName] : [...todayAt.keys()])
    .orderBy('departureDate')
    .orderBy('legID');
  const sections = listSections(trips, filters, now);

  const reservations: Reservation[] = [];
  const uidOf = new Map<string, string>(); // Only for here. The Admin page never gets account IDs
  let next = after.section < sections.length ? after : null;
  let tripsRead = 0;
  while (next && reservations.length < PAGE_SIZE && tripsRead < MAX_TRIPS_READ) {
    const { section, last }: ReservationCursor = next;
    const rest = last
      ? sections[section].startAfter(last.checkOutDate, last.legID)
      : sections[section];
    const { docs }: QuerySnapshot = await rest.limit(PAGE_SIZE).get();
    const batch = docs.map((doc) => {
      const trip = doc.data() as InternationalTripDoc;
      uidOf.set(trip.legID, doc.ref.parent.parent!.id);
      return buildReservation(trip, todayAt.get(trip.resortName)!);
    });
    reservations.push(...filterReservations(batch, filters));
    tripsRead += batch.length;
    if (batch.length === PAGE_SIZE) {
      const { checkOutDate, legID } = batch[PAGE_SIZE - 1];
      next = { section, last: { checkOutDate, legID } };
    } else {
      next = section + 1 < sections.length ? { section: section + 1 } : null;
    }
  }
  return { reservations: await addAccessInfo(reservations, uidOf), next };
}

/** The reservations at every resort, in parts. */
export const getReservations = onCall(
  { cors: SITE_ORIGINS },
  wakeable(async (request): Promise<GetReservationsResponse> => {
    await requireReviewer(request);
    const data = request.data as { filters?: unknown; after?: unknown } | null;
    const filters = parseFilters(data?.filters);
    const after = parseCursor(data?.after);
    if (!filters || !after) {
      throw new HttpsError('invalid-argument', 'Invalid filters or place in the list.');
    }

    const [page, totalSnap] = await Promise.all([
      readPage(filters, after, new Date()),
      getFirestore()
        .collectionGroup('trips')
        .where(
          'resortName',
          'in',
          RESORTS.map(({ name }) => name),
        )
        .orderBy('departureDate')
        .count()
        .get(),
    ]);
    return { ...page, total: totalSnap.data().count };
  }),
);
