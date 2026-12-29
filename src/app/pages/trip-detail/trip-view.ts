import type { InternationalTripDoc } from '../../../../shared/flight-info.schema';
import {
  fromTrip,
  hasSettledFlight,
  isConfirmed,
  isSameFlight,
  type FlightFormValue,
} from './flight-form-value';

/**
 * What the trip page shows:
 * - `details`: the flight the resort has, with a button to change it
 * - `sent`: the same, right after the guest sent it
 * - `edit`: the form, to change the flight the resort has
 * - `form`: the form, because the resort has no flight yet, or another one than the form says
 */
export type TripViewMode = 'details' | 'sent' | 'edit' | 'form';

export interface TripView {
  readonly mode: TripViewMode;
  readonly form: FlightFormValue;
}

/** `unsent` is what the guest entered on an earlier visit to the page, but didn't send. */
export function openTrip(
  trip: InternationalTripDoc,
  unsent: FlightFormValue | undefined,
  localToday: string,
  startsInForm: boolean,
): TripView {
  const form = unsent ?? fromTrip(trip, localToday);
  if (!hasSettledFlight(trip)) {
    return { mode: 'form', form };
  }
  return { mode: startsInForm || !isConfirmed(form, trip) ? 'edit' : 'details', form };
}

/** Keeps up with changes to the trip, but never takes away what the guest is typing. */
export function followTrip(
  view: TripView,
  before: InternationalTripDoc,
  trip: InternationalTripDoc,
  hasUnsent: boolean,
  localToday: string,
): TripView {
  const { mode, form } = view;
  const isFormOpen = mode === 'edit' || mode === 'form';

  if (!hasSettledFlight(trip)) {
    if (trip.submissionStatus === 'pending' || mode === 'form') {
      return view;
    }
    // A change didn't get through, so it has to be sent again
    return { mode: 'form', form: isFormOpen ? form : fromTrip(trip, localToday) };
  }

  if (isConfirmed(form, trip)) {
    if (isFormOpen && !isConfirmed(form, before)) {
      return { mode: 'sent', form };
    }
    return mode === 'sent' && trip.pickupDeclined ? { mode: 'details', form } : view;
  }

  // The flight was changed elsewhere, such as in another tab
  if (!isFormOpen || !hasUnsent) {
    return { mode: 'details', form: fromTrip(trip, localToday) };
  }
  const isNews = !before.flightDetails || !isSameFlight(before.flightDetails, trip.flightDetails);
  return isNews ? { mode: 'form', form } : view;
}
