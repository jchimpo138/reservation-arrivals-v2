import type {
  FlightInfoPayload,
  InternationalTripDoc,
} from '../../../../shared/flight-info.schema';
import { buildSeedTrips } from '../../../../shared/trip-fixtures';
import { fromPayload, fromTrip } from './flight-form-value';
import { followTrip, openTrip, type TripView } from './trip-view';

describe('trip view', () => {
  const today = '2026-12-27';
  const [withoutFlight, , confirmed] = buildSeedTrips(today);
  const oldFlight = confirmed.flightDetails!;
  const newFlight: FlightInfoPayload = { ...oldFlight, comments: 'Two car seats' };
  const typed = fromPayload(newFlight);

  const sending: InternationalTripDoc = {
    ...confirmed,
    submissionStatus: 'pending',
    lastAttemptedFlightDetails: newFlight,
  };
  const failed: InternationalTripDoc = { ...sending, submissionStatus: 'failed' };
  const changed: InternationalTripDoc = { ...confirmed, flightDetails: newFlight };

  const open = (trip: InternationalTripDoc, unsent = undefined as TripView['form'] | undefined) =>
    openTrip(trip, unsent, today, false);
  const follow = (
    view: TripView,
    [before, ...updates]: InternationalTripDoc[],
    hasUnsent = false,
  ) => {
    let previous = before;
    return updates.reduce((current, trip) => {
      const next = followTrip(current, previous, trip, hasUnsent, today);
      previous = trip;
      return next;
    }, view);
  };

  it('opens with the confirmed flight, unless there is something to send', () => {
    expect(open(confirmed)).toEqual({ mode: 'details', form: fromPayload(oldFlight) });
    expect(open(withoutFlight).mode).toBe('form');
    expect(open(failed)).toEqual({ mode: 'form', form: typed });
    expect(open(sending).mode).toBe('form');
    expect(open(confirmed, typed)).toEqual({ mode: 'edit', form: typed });
    expect(open(confirmed, fromPayload(oldFlight)).mode).toBe('details');
  });

  it('starts in the form for a guest who already chose to edit', () => {
    expect(openTrip(confirmed, undefined, today, true).mode).toBe('edit');
    expect(openTrip(withoutFlight, undefined, today, true).mode).toBe('form');
  });

  it('goes back to the details once the trip shows that they arrived', () => {
    const editing: TripView = { mode: 'edit', form: typed };
    expect(follow(editing, [confirmed, sending, changed])).toEqual({ mode: 'sent', form: typed });
    // Updates can be skipped, and the same details can be sent again
    expect(follow(editing, [confirmed, changed]).mode).toBe('sent');
    expect(follow({ mode: 'form', form: typed }, [failed, sending, changed]).mode).toBe('sent');
    expect(follow({ mode: 'form', form: typed }, [withoutFlight, changed]).mode).toBe('sent');
  });

  it('shows the flight the resort still has once a change fails, not while it is being sent', () => {
    const editing: TripView = { mode: 'edit', form: typed };
    expect(follow(editing, [confirmed, sending])).toBe(editing);
    expect(follow(editing, [confirmed, sending, failed])).toEqual({ mode: 'form', form: typed });
  });

  it('follows changes from elsewhere, but leaves what the guest is typing alone', () => {
    const details = open(confirmed);
    const inForm: TripView = { mode: 'edit', form: { ...typed, comments: 'Half-written' } };

    expect(follow(details, [confirmed, sending])).toBe(details);
    expect(follow(details, [confirmed, sending, changed])).toEqual({
      mode: 'details',
      form: typed,
    });
    expect(follow(details, [confirmed, sending, failed])).toEqual({ mode: 'form', form: typed });

    expect(follow(inForm, [confirmed, { ...confirmed }], true)).toBe(inForm);
    expect(follow(inForm, [confirmed, sending, changed], true)).toEqual({
      mode: 'form',
      form: inForm.form,
    });
    // Nothing was typed, so an open form would only show an outdated flight
    const untouched: TripView = { mode: 'form', form: fromTrip(withoutFlight, today) };
    expect(follow(untouched, [withoutFlight, changed]).mode).toBe('details');
  });

  it('says only once that the details were confirmed', () => {
    const sent: TripView = { mode: 'sent', form: typed };
    // The answer can arrive before the trip shows it
    expect(follow(sent, [confirmed, sending, changed])).toBe(sent);
    expect(follow(sent, [changed, { ...changed, pickupDeclined: true }]).mode).toBe('details');
    expect(follow(sent, [changed, confirmed]).mode).toBe('details');
  });
});
