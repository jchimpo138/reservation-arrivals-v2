import type { ReservationFilters } from './admin-filters';

export const APP_TITLE = 'Pre-Arrival International Flight Information';

// Normalize flightNumber FIRST with normalizeFlightNumber ("aa 100" and "AA-100" -> "AA100").
// 2-char IATA (at least one letter) or 3-letter ICAO carrier + 1-4 digit flight # (not all zeros, even with suffix).
// Accepts: "DL1482", "BA0123", "AA100", "B6123", "WN42A". Rejects: "000", "1482", "BA0000", "BA0000A".
export const FLIGHT_NUMBER_REGEX =
  /^(?:[A-Z]{3}|[A-Z]{2}|[A-Z]\d|\d[A-Z])(?!0+[A-Z]?$)\d{1,4}[A-Z]?$/;

// Strict 24-hour HH:mm (destination airport local time)
export const ARRIVAL_TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

// Strict ISO date format (must ALSO pass calendar round-trip check so 2027-02-31 is rejected)
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// Path-safe legID & magic-link code patterns
export const LEG_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
export const MAGIC_LINK_CODE_REGEX = /^[A-Za-z0-9_-]{32,64}$/;

// 45-second stale lock threshold (shared between Cloud Function lock takeover & Angular badge fallback)
export const PENDING_LOCK_STALE_MS = 45_000;

/** How many times one trip's flight details can be sent in any 60 minutes. */
export const MAX_SENDS_PER_HOUR = 10;

/** How long the Activity Log goes back. Older entries are deleted. */
export const ACTIVITY_DAYS = 30;

export const AIRLINE_MIN_LENGTH = 2;
export const AIRLINE_MAX_LENGTH = 100;
export const MIN_GUESTS = 1;
export const MAX_GUESTS = 20;
export const COMMENTS_MAX_LENGTH = 500;

const UNICODE_LETTER_GLOBAL_REGEX = /\p{L}/gu;
// Control characters, invisible ones such as a zero-width space, and half an emoji
const HIDDEN_OR_BROKEN_CHAR_REGEX = /[\p{Cc}\p{Cf}\p{Cs}]/u;
const BROKEN_CHAR_REGEX = /\p{Cs}/u;
// Allow \t (0x09), \n (0x0A), \r (0x0D) inside multiline comments while blocking other control chars
const DISALLOWED_COMMENT_CONTROL_CHAR_REGEX =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u;

export interface FlightInfoPayload {
  airline: string;
  arrivalDate: string;
  arrivalTime: string;
  flightNumber: string;
  numOfGuests: number;
  comments?: string;
}

export type SubmissionStatus =
  'not_submitted' | 'pending' | 'submitted' | 'uncertain_timeout' | 'failed';

export type SubmissionMode = 'live' | 'dry_run';

export interface InternationalTripDoc {
  // Simulated CRM Context (1 resID -> many legIDs; generic public-safe office/destination strings)
  resID: number;
  legID: string;
  confirmationNumber: string;
  /** Who the booking is under, which can be someone other than the person signed in. */
  name: string;
  category: 'international';
  reservationStatus: 'Confirmed';
  salesOffice: string;
  arrivalConfirmed: boolean;

  // Resort & Stay Details
  destination: string;
  developer: string;
  resortName: string;
  resortAddress: string;
  arrivalAirport: string;
  roomType: string;
  arrivalDate: string;
  departureDate: string;
  numOfNights: number;
  numInParty: number;
  numOfAdults: number;
  numOfChildren: number;

  /** The guest is making their own way to the resort, so no flight details are needed. */
  pickupDeclined: boolean;
  /** When they said so, in milliseconds since 1970. */
  pickupDeclinedAtMs?: number | null;

  // Flight Submission & Concurrency State (Admin SDK writes only)
  flightDetails: FlightInfoPayload | null;
  lastAttemptedFlightDetails: FlightInfoPayload | null;
  submissionStatus: SubmissionStatus;
  pendingStartedAt: string | null;
  lastSubmissionId: string | null;
  /** When details were sent in the last hour, in milliseconds since 1970. Missing before the first. */
  recentSendsMs?: number[];
  hasUncertainPriorAttempt: boolean;
  /** For the confirmed flight, unlike `confirmationNumber`. Every confirmed change gets a new one. */
  flightConfirmationNumber: string | null;
  /** In milliseconds since 1970. Only the Admin pages show these two. */
  flightFirstConfirmedAtMs: number | null;
  flightLastUpdatedAtMs: number | null;
  editCount: number;
  lastError: string | null;
  lastMode: SubmissionMode | null;
}

export type SubmitFlightInfoOutcome =
  | 'submitted'
  /** The reservation service has the details, but Firestore couldn't record that. */
  | 'submitted_not_recorded'
  | 'upstream_auth_error'
  | 'upstream_error'
  | 'uncertain_timeout'
  | 'already_in_progress'
  | 'too_many_sends'
  | 'superseded';

export interface SubmitFlightInfoRequest {
  legID: string;
  flightDetails: FlightInfoPayload;
}

export interface SubmitFlightInfoResponse {
  outcome: SubmitFlightInfoOutcome;
  mode?: SubmissionMode;
  /** Only for the outcome `submitted`. */
  flightConfirmationNumber?: string;
  /** Only for the outcome `too_many_sends`: when the next one is allowed. */
  retryAtMs?: number;
}

export interface SetPickupDeclinedRequest {
  legID: string;
  pickupDeclined: boolean;
}

export interface SetPickupDeclinedResponse {
  outcome: 'saved' | 'already_in_progress';
}

export interface CreateMagicLinkRequest {
  legID: string;
}

export interface CreateMagicLinkResponse {
  code: string;
}

export interface CancelMagicLinksRequest {
  legID: string;
}

export interface CancelMagicLinksResponse {
  /** How many links there were. */
  cancelled: number;
}

export interface SetAccountDisabledRequest {
  /** Any trip of the account. */
  legID: string;
  disabled: boolean;
}

export interface SetAccountDisabledResponse {
  /** Every trip of the account. */
  legIDs: string[];
}

/**
 * Names the magic link that a login came from, and the only trip that it may open. The functions and
 * firestore.rules check it, and the site only asks for that trip.
 */
export const LINK_CLAIM = 'link';

export interface LinkClaim {
  /** The link's document, which is gone once the link is cancelled. */
  id: string;
  legID: string;
}

export interface RedeemMagicLinkRequest {
  code: string;
  confirmSwitch?: boolean;
}

export type RedeemMagicLinkResponse =
  | { status: 'redeemed'; customToken: string; legID: string }
  | { status: 'requires_switch_confirmation' }
  | { status: 'invalid_or_expired' };

export interface EnsureReviewerTripsRequest {
  clientLocalDate?: string;
}

export interface EnsureReviewerTripsResponse {
  provisioned: boolean;
}

/**
 * - `guest`: only their own trips
 * - `resort`: a resort's staff, who only see its arrivals
 * - `admin`: a tester of this demo, who can open everything
 */
export type AccountRole = 'guest' | 'resort' | 'admin';

export interface GetResortsResponse {
  role: AccountRole;
  resorts: ResortLink[];
}

export interface ResortLink {
  id: string;
  name: string;
}

export interface GetResortArrivalsRequest {
  /** Left out for the caller's first resort. Resort staff only have one. */
  resortId?: string;
}

interface ResortBooking {
  confirmationNumber: string;
  name: string;
  checkInDate: string;
}

interface PickupBooking extends ResortBooking {
  /** The guest entered details that the reservation service has not confirmed. */
  hasUnconfirmedDetails: boolean;
}

export interface ResortPickup extends PickupBooking {
  flight: FlightInfoPayload;
}

export interface AwaitingBooking extends PickupBooking {
  checkOutDate: string;
  numInParty: number;
  /** To make a magic link with, which asks the guest for their flight. */
  legID: string;
}

/** What a resort's staff see. Contains no account IDs or submission errors. */
export interface ResortArrivals {
  resortName: string;
  arrivalAirport: string;
  /** The date at the resort when the list was made, which the caller's own can differ from. */
  today: string;
  pickups: ResortPickup[];
  awaitingDetails: AwaitingBooking[];
  /** Guests who are making their own way to the resort. */
  noPickup: ResortBooking[];
}

export type ReservationStatus = 'needs-info' | 'confirmed' | 'no-pickup' | 'past';

/** What can be done with a guest's account. An admin's can't be disabled, so that nobody is locked out. */
export type AccountState = 'active' | 'disabled' | 'admin';

/** One leg of a guest's reservation, as the Admin page lists it. */
export interface Reservation {
  name: string;
  resID: number;
  legID: string;
  confirmationNumber: string;
  resortName: string;
  checkInDate: string;
  checkOutDate: string;
  numOfGuests: number;
  status: ReservationStatus;
  /** The guest entered details that the reservation service has not confirmed. */
  hasUnconfirmedDetails: boolean;
  /** There is no confirmed flight yet, so an admin may make a magic link to ask for it. */
  canCreateMagicLink: boolean;
  /** At least one link was made for it that wasn't cancelled, even if it no longer opens. */
  hasMagicLink: boolean;
  account: AccountState;
  flight: ReservationFlight | null;
}

interface ReservationFlight extends Pick<
  FlightInfoPayload,
  'flightNumber' | 'arrivalDate' | 'arrivalTime'
> {
  /** When it was first confirmed, in milliseconds since 1970. */
  createdAtMs: number | null;
  /** When a change was last confirmed, or `null` if there was none. */
  updatedAtMs: number | null;
}

/** Where the list goes on. Only fits the filters that it came with. */
export interface ReservationCursor {
  /** Which part of the list it is in: first the stays that aren't over, then those that are. */
  section: number;
  /** The last trip that was looked at, if any of that part were. */
  last?: { checkOutDate: string; legID: string };
}

export interface GetReservationsRequest {
  /** Left out for every trip. */
  filters?: ReservationFilters;
  /** Left out for the start of the list. */
  after?: ReservationCursor;
}

export interface GetReservationsResponse {
  reservations: Reservation[];
  /** How many trips there are altogether, whatever the filters. */
  total: number;
  /** `null` once every trip was looked at. */
  next: ReservationCursor | null;
}

export type ActivityType =
  | 'flight_confirmed'
  | 'flight_changed'
  | 'flight_unconfirmed'
  | 'flight_failed'
  | 'limit_reached'
  | 'pickup_declined'
  | 'pickup_requested'
  | 'link_created'
  | 'link_opened'
  | 'links_cancelled'
  | 'account_disabled'
  | 'account_enabled';

/** Something that happened to a trip. Has no comments, email addresses, account IDs or link codes. */
export interface ActivityEntry {
  id: string;
  type: ActivityType;
  /** In milliseconds since 1970, like the next two. */
  atMs: number;
  /** The same moment, unless this is a change: then when what it changed was first saved. */
  createdAtMs: number | null;
  /** The moment of a change, or `null` if this isn't one. */
  updatedAtMs: number | null;
  name: string;
  legID: string;
  confirmationNumber: string;
  resortName: string;
  flightNumber?: string;
  flightConfirmationNumber?: string;
  /** Why the reservation service didn't confirm the flight. */
  reason?: string;
  /** Who made a magic link. */
  createdBy?: Exclude<AccountRole, 'guest'>;
}

export interface GetActivityResponse {
  entries: ActivityEntry[];
}

export type FlightInfoField =
  'airline' | 'flightNumber' | 'arrivalDate' | 'arrivalTime' | 'numOfGuests' | 'comments';

export type FlightInfoFieldErrors = Partial<Record<FlightInfoField | 'legID', string>>;

export interface ValidateFlightInfoOptions {
  readonly minDate: string;
  readonly maxDate?: string;
  readonly maxGuests?: number | null;
}

export type FlightInfoValidationResult =
  | { readonly valid: true; readonly payload: FlightInfoPayload }
  | { readonly valid: false; readonly fieldErrors: FlightInfoFieldErrors };

/**
 * The most guests a room allows, read from the CRM room type: "Standard - Sleeps (4)" is 4 and
 * "Standard - Sleeps (2a/2c)" is 2 adults + 2 children = 4. `null` if the room type doesn't say.
 */
export function getRoomCapacity(roomType: string): number | null {
  const match = /Sleeps\s*\((?:(\d+)|(\d+)a\s*\/\s*(\d+)c)\)/i.exec(roomType);
  if (!match) {
    return null;
  }
  const [, total, adults, children] = match;
  return total !== undefined ? Number(total) : Number(adults) + Number(children);
}

export function formatRoomCapacityError(capacity: number): string {
  return `Your room sleeps up to ${capacity} guest${capacity === 1 ? '' : 's'}.`;
}

// The dash behind an airline code, also when that code was typed behind the one the form filled in
const DASH_AFTER_CODE_REGEX = /^((?:[A-Z\d]{2})?(?:[A-Z]{2,3}|[A-Z]\d|\d[A-Z]))\p{Pd}+(?=\d)/u;

/** Keeps any other dash, so that two flights such as "AA10-11" are never sent as AA1011. */
export function normalizeFlightNumber(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase().replace(DASH_AFTER_CODE_REGEX, '$1');
}

export function isValidIsoCalendarDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function formatLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** The calendar date in a time zone, such as `Asia/Dubai`. */
export function formatIsoDateInTimeZone(timeZone: string, date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const [year, month, day] = ['year', 'month', 'day'].map(
    (type) => parts.find((part) => part.type === type)!.value,
  );
  return `${year}-${month}-${day}`;
}

/** For people to read, such as "Jan 4, 2027". Templates use the date pipe's 'MMM d, y' instead. */
export function formatDisplayDate(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-US', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
}

export function formatUtcIsoDate(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Computes "today" in UTC-12 (the latest timezone on Earth) so server-side checks never
 * reject a valid same-day local flight arrival when UTC has already crossed midnight.
 */
export function getUtcMinus12hToday(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() - 12 * 60 * 60 * 1000);
  return formatUtcIsoDate(shifted);
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  if (!isValidIsoCalendarDate(isoDate)) {
    throw new Error(`Invalid ISO calendar date: ${isoDate}`);
  }
  if (!Number.isInteger(days)) {
    throw new Error(`Day offset must be an integer, got: ${days}`);
  }
  const [yearStr, monthStr, dayStr] = isoDate.split('-');
  const utcMs = Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr) + days);
  return formatUtcIsoDate(new Date(utcMs));
}

export function diffIsoDateDays(laterIso: string, earlierIso: string): number {
  if (!isValidIsoCalendarDate(laterIso) || !isValidIsoCalendarDate(earlierIso)) {
    throw new Error(`Invalid ISO calendar date range: ${earlierIso} -> ${laterIso}`);
  }
  const [y1, m1, d1] = laterIso.split('-').map(Number);
  const [y0, m0, d0] = earlierIso.split('-').map(Number);
  const msDiff = Date.UTC(y1, m1 - 1, d1) - Date.UTC(y0, m0 - 1, d0);
  return Math.round(msDiff / 86_400_000);
}

export function validateLegId(
  raw: unknown,
):
  | { readonly valid: true; readonly legID: string }
  | { readonly valid: false; readonly error: string } {
  if (typeof raw !== 'string' || !LEG_ID_REGEX.test(raw)) {
    return {
      valid: false,
      error: 'Invalid trip identifier.',
    };
  }
  return { valid: true, legID: raw };
}

export function isValidMagicLinkCode(raw: unknown): raw is string {
  return typeof raw === 'string' && MAGIC_LINK_CODE_REGEX.test(raw);
}

/**
 * Validates that a trimmed string is safe as an HTTP header value in Fetch (`ByteString`):
 * non-empty, contains no CR/LF/NUL or other ASCII control characters (except horizontal tab),
 * and contains no code points > 0xFF (such as U+2019 curly apostrophes).
 */
export function isValidHttpHeaderValue(trimmedValue: string): boolean {
  if (trimmedValue.length === 0) {
    return false;
  }
  if (/[\u0000-\u0008\u000A-\u001F\u007F]/.test(trimmedValue)) {
    return false;
  }
  for (let i = 0; i < trimmedValue.length; i += 1) {
    if (trimmedValue.charCodeAt(i) > 0xff) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves the caller's `YYYY-MM-DD` calendar date.
 * Accepts `clientLocalDate` from the browser only when it is a valid ISO calendar date within
 * [-1, +1] days of server UTC today (covering all real timezones UTC-12..UTC+14 without
 * permitting arbitrary date spoofing), falling back to `getUtcMinus12hToday(now)`.
 */
export function resolveClientLocalDate(clientLocalDate: unknown, now: Date = new Date()): string {
  if (typeof clientLocalDate === 'string') {
    const trimmed = clientLocalDate.trim();
    if (isValidIsoCalendarDate(trimmed)) {
      const utcToday = formatUtcIsoDate(now);
      const deltaDays = diffIsoDateDays(trimmed, utcToday);
      if (deltaDays >= -1 && deltaDays <= 1) {
        return trimmed;
      }
    }
  }
  return getUtcMinus12hToday(now);
}

export function validateFlightInfoInput(
  raw: unknown,
  options: ValidateFlightInfoOptions,
): FlightInfoValidationResult {
  const fieldErrors: FlightInfoFieldErrors = {};

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      valid: false,
      fieldErrors: {
        airline: 'Airline name is required.',
        flightNumber: 'Flight number is required.',
        arrivalDate: 'Arrival date is required.',
        arrivalTime: 'Arrival time is required.',
        numOfGuests: 'Number of guests is required.',
      },
    };
  }

  const record = raw as Record<string, unknown>;

  // 1. airline
  let cleanAirline = '';
  const rawAirline = record['airline'];
  if (typeof rawAirline !== 'string') {
    fieldErrors.airline = 'Airline name is required.';
  } else {
    const trimmed = rawAirline.trim();
    const letterCount = trimmed.match(UNICODE_LETTER_GLOBAL_REGEX)?.length ?? 0;
    if (trimmed.length === 0) {
      fieldErrors.airline = 'Airline name is required.';
    } else if (HIDDEN_OR_BROKEN_CHAR_REGEX.test(trimmed)) {
      fieldErrors.airline =
        'Airline name has a hidden or broken character. Please clear this field and type the name again.';
    } else if (trimmed.length < AIRLINE_MIN_LENGTH || trimmed.length > AIRLINE_MAX_LENGTH) {
      fieldErrors.airline = `Airline name must be between ${AIRLINE_MIN_LENGTH} and ${AIRLINE_MAX_LENGTH} characters.`;
    } else if (letterCount < 2) {
      fieldErrors.airline = 'Airline name must contain at least 2 letters.';
    } else {
      cleanAirline = trimmed.replace(/\s+/g, ' ');
    }
  }

  // 2. flightNumber
  let cleanFlightNumber = '';
  const rawFlightNumber = record['flightNumber'];
  if (typeof rawFlightNumber !== 'string') {
    fieldErrors.flightNumber = 'Flight number is required.';
  } else {
    const normalized = normalizeFlightNumber(rawFlightNumber);
    if (normalized.length === 0) {
      fieldErrors.flightNumber = 'Flight number is required.';
    } else if (!FLIGHT_NUMBER_REGEX.test(normalized)) {
      fieldErrors.flightNumber =
        'Enter a valid airline code and flight number (for example, AA100 or DL1482).';
    } else {
      cleanFlightNumber = normalized;
    }
  }

  // 3. arrivalDate
  let cleanArrivalDate = '';
  const rawArrivalDate = record['arrivalDate'];
  if (typeof rawArrivalDate !== 'string') {
    fieldErrors.arrivalDate = 'Arrival date is required.';
  } else {
    const trimmed = rawArrivalDate.trim();
    if (trimmed.length === 0) {
      fieldErrors.arrivalDate = 'Arrival date is required.';
    } else if (!isValidIsoCalendarDate(trimmed)) {
      fieldErrors.arrivalDate = 'Enter a valid calendar date in YYYY-MM-DD format.';
    } else if (trimmed < options.minDate) {
      fieldErrors.arrivalDate = `Arrival date cannot be earlier than ${formatDisplayDate(options.minDate)}.`;
    } else if (options.maxDate !== undefined && trimmed > options.maxDate) {
      fieldErrors.arrivalDate = `Arrival date must be on or before your resort check-out date (${formatDisplayDate(options.maxDate)}).`;
    } else {
      cleanArrivalDate = trimmed;
    }
  }

  // 4. arrivalTime
  let cleanArrivalTime = '';
  const rawArrivalTime = record['arrivalTime'];
  if (typeof rawArrivalTime !== 'string') {
    fieldErrors.arrivalTime = 'Arrival time is required.';
  } else {
    const trimmed = rawArrivalTime.trim();
    if (trimmed.length === 0) {
      fieldErrors.arrivalTime = 'Arrival time is required.';
    } else if (!ARRIVAL_TIME_REGEX.test(trimmed)) {
      fieldErrors.arrivalTime = 'Enter a valid arrival time, such as 2:35 PM or 14:35.';
    } else {
      cleanArrivalTime = trimmed;
    }
  }

  // 5. numOfGuests (strict JSON number, integer 1..20)
  let cleanNumOfGuests = 0;
  const rawNumOfGuests = record['numOfGuests'];
  if (typeof rawNumOfGuests !== 'number' || Number.isNaN(rawNumOfGuests)) {
    fieldErrors.numOfGuests = 'Number of guests must be a whole number between 1 and 20.';
  } else if (
    !Number.isInteger(rawNumOfGuests) ||
    rawNumOfGuests < MIN_GUESTS ||
    rawNumOfGuests > MAX_GUESTS
  ) {
    fieldErrors.numOfGuests = `Number of guests must be a whole number between ${MIN_GUESTS} and ${MAX_GUESTS}.`;
  } else if (typeof options.maxGuests === 'number' && rawNumOfGuests > options.maxGuests) {
    fieldErrors.numOfGuests = formatRoomCapacityError(options.maxGuests);
  } else {
    cleanNumOfGuests = rawNumOfGuests;
  }

  // 6. comments (optional; omit key completely if undefined, null, or empty)
  // Note: `@firebase/functions` serializes `{ comments: undefined }` as `{"comments": null}` on the wire.
  let cleanComments: string | undefined;
  const rawComments = record['comments'];
  if (rawComments !== undefined && rawComments !== null) {
    if (typeof rawComments !== 'string') {
      fieldErrors.comments = 'Comments must be plain text.';
    } else if (DISALLOWED_COMMENT_CONTROL_CHAR_REGEX.test(rawComments)) {
      fieldErrors.comments = 'Comments contain invalid control characters.';
    } else if (BROKEN_CHAR_REGEX.test(rawComments)) {
      fieldErrors.comments =
        'Comments contain a broken emoji or symbol. Please remove it and add it again.';
    } else {
      const normalizedComments = rawComments.replace(/\r\n/g, '\n').trim();
      if (normalizedComments.length > COMMENTS_MAX_LENGTH) {
        fieldErrors.comments = `Comments must be ${COMMENTS_MAX_LENGTH} characters or fewer.`;
      } else if (normalizedComments.length > 0) {
        cleanComments = normalizedComments;
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { valid: false, fieldErrors };
  }

  const payload: FlightInfoPayload = {
    airline: cleanAirline,
    arrivalDate: cleanArrivalDate,
    arrivalTime: cleanArrivalTime,
    flightNumber: cleanFlightNumber,
    numOfGuests: cleanNumOfGuests,
    ...(cleanComments !== undefined ? { comments: cleanComments } : {}),
  };

  return { valid: true, payload };
}

/**
 * Sorts trips that need flight details first, then confirmed ones, then those that need no pickup.
 * Each group is ordered by soonest scheduled check-in (arrivalDate asc), then legID asc.
 */
export function sortInternationalTrips(
  trips: readonly InternationalTripDoc[],
): InternationalTripDoc[] {
  const group = (trip: InternationalTripDoc) =>
    trip.pickupDeclined ? 2 : trip.arrivalConfirmed ? 1 : 0;
  return [...trips].sort((a, b) => {
    if (group(a) !== group(b)) {
      return group(a) - group(b);
    }
    if (a.arrivalDate !== b.arrivalDate) {
      return a.arrivalDate < b.arrivalDate ? -1 : 1;
    }
    return a.legID.localeCompare(b.legID);
  });
}
