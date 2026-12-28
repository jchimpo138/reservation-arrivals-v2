import type {
  FlightInfoPayload,
  InternationalTripDoc,
} from '../../../../shared/flight-info.schema';

/** What the flight form's fields hold. Unlike the payload, every field always has a value. */
export type FlightFormValue = Required<FlightInfoPayload>;

export const EMPTY_FLIGHT_FORM: FlightFormValue = {
  airline: '',
  flightNumber: '',
  arrivalDate: '',
  arrivalTime: '',
  numOfGuests: 1,
  comments: '',
};

export function fromPayload(payload: FlightInfoPayload): FlightFormValue {
  return { ...payload, comments: payload.comments ?? '' };
}

/**
 * The guest's last attempt if it isn't confirmed, else the confirmed flight. Without either, only
 * what the reservation already says: check-in day (or today, if that has passed) and party size.
 */
export function fromTrip(trip: InternationalTripDoc, localToday: string): FlightFormValue {
  const saved = trip.lastAttemptedFlightDetails ?? trip.flightDetails;
  return saved
    ? fromPayload(saved)
    : {
        ...EMPTY_FLIGHT_FORM,
        arrivalDate: trip.arrivalDate >= localToday ? trip.arrivalDate : localToday,
        numOfGuests: trip.numInParty,
      };
}

/** Whether the resort has confirmed exactly these details, and nothing newer was sent since. */
export function isConfirmed(payload: FlightInfoPayload, trip: InternationalTripDoc): boolean {
  const { flightDetails, lastAttemptedFlightDetails } = trip;
  return (
    flightDetails !== null &&
    lastAttemptedFlightDetails === null &&
    isSameFlight(fromPayload(payload), fromPayload(flightDetails))
  );
}

/** Whether the form says the same as the trip, so there is nothing left to send. */
export function matchesTrip(
  value: FlightFormValue,
  trip: InternationalTripDoc,
  localToday: string,
): boolean {
  return isSameFlight(value, fromTrip(trip, localToday));
}

function isSameFlight(a: FlightFormValue, b: FlightFormValue): boolean {
  return (Object.keys(EMPTY_FLIGHT_FORM) as Array<keyof FlightFormValue>).every(
    (name) => a[name] === b[name],
  );
}
