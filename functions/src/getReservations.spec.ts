import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addDaysToIsoDate } from '../../shared/flight-info.schema';
import { buildSeedTrips } from '../../shared/trip-fixtures';
import { buildReservation } from './getReservations';

describe('buildReservation', () => {
  const today = '2027-01-01';
  const [unsubmitted, , confirmed] = buildSeedTrips(today);
  const draft = { ...confirmed.flightDetails!, comments: 'Private note' };

  it('passes on what the list shows, and nothing about the account, comments or errors', () => {
    const { flightNumber, arrivalDate, arrivalTime } = confirmed.flightDetails!;
    const trip = { ...confirmed, flightDetails: draft, lastError: 'Upstream rejected submission' };
    assert.deepEqual(buildReservation(trip, today, true), {
      name: confirmed.name,
      resID: confirmed.resID,
      legID: confirmed.legID,
      confirmationNumber: confirmed.confirmationNumber,
      resortName: confirmed.resortName,
      checkInDate: confirmed.arrivalDate,
      checkOutDate: confirmed.departureDate,
      numOfGuests: confirmed.flightDetails!.numOfGuests,
      status: 'confirmed',
      hasUnconfirmedDetails: false,
      canCreateMagicLink: true,
      flight: { flightNumber, arrivalDate, arrivalTime },
    });
  });

  it('knows who needs info, and who entered details that were not confirmed', () => {
    const waiting = buildReservation(unsubmitted, today, false);
    assert.deepEqual(
      [waiting.status, waiting.hasUnconfirmedDetails, waiting.flight, waiting.numOfGuests],
      ['needs-info', false, null, unsubmitted.numInParty],
    );
    for (const trip of [unsubmitted, confirmed]) {
      const { status, hasUnconfirmedDetails } = buildReservation(
        { ...trip, lastAttemptedFlightDetails: draft },
        today,
        false,
      );
      assert.equal(status, trip === confirmed ? 'confirmed' : 'needs-info');
      assert.equal(hasUnconfirmedDetails, true);
    }
  });

  it('leaves the flight out for guests who need no pickup', () => {
    const declined = { ...confirmed, pickupDeclined: true, lastAttemptedFlightDetails: draft };
    const { status, flight, hasUnconfirmedDetails } = buildReservation(declined, today, false);
    assert.deepEqual([status, flight, hasUnconfirmedDetails], ['no-pickup', null, false]);
  });

  it('counts a stay as past the day after check-out, whatever it was before', () => {
    const lastDay = confirmed.departureDate;
    const dayAfter = '2027-12-31';
    for (const pickupDeclined of [false, true]) {
      const trip = { ...confirmed, pickupDeclined };
      assert.notEqual(buildReservation(trip, lastDay, false).status, 'past');
      assert.equal(buildReservation(trip, dayAfter, false).status, 'past');
    }
  });

  it('offers a magic link through check-out day, if the caller may open the account', () => {
    const lastDay = confirmed.departureDate;
    const dayAfter = addDaysToIsoDate(lastDay, 1);
    const isOffered = (day: string, mayOpenAccount: boolean) =>
      buildReservation(confirmed, day, mayOpenAccount).canCreateMagicLink;
    assert.equal(isOffered(lastDay, true), true);
    assert.equal(isOffered(dayAfter, true), false);
    assert.equal(isOffered(today, false), false);
  });
});
