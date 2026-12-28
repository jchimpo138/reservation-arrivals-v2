import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSeedTrips } from '../../shared/trip-fixtures';
import { buildReservation } from './getReservations';

describe('buildReservation', () => {
  const today = '2027-01-01';
  const [unsubmitted, , confirmed] = buildSeedTrips(today);
  const draft = { ...confirmed.flightDetails!, comments: 'Private note' };

  it('passes on what the list shows, and nothing about the account, comments or errors', () => {
    const { flightNumber, arrivalDate, arrivalTime } = confirmed.flightDetails!;
    const trip = { ...confirmed, flightDetails: draft, lastError: 'Upstream rejected submission' };
    assert.deepEqual(buildReservation(trip, today), {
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
      flight: { flightNumber, arrivalDate, arrivalTime },
    });
  });

  it('knows who needs info, and who entered details that were not confirmed', () => {
    const waiting = buildReservation(unsubmitted, today);
    assert.deepEqual(
      [waiting.status, waiting.hasUnconfirmedDetails, waiting.flight, waiting.numOfGuests],
      ['needs-info', false, null, unsubmitted.numInParty],
    );
    for (const trip of [unsubmitted, confirmed]) {
      const { status, hasUnconfirmedDetails } = buildReservation(
        { ...trip, lastAttemptedFlightDetails: draft },
        today,
      );
      assert.equal(status, trip === confirmed ? 'confirmed' : 'needs-info');
      assert.equal(hasUnconfirmedDetails, true);
    }
  });

  it('leaves the flight out for guests who need no pickup', () => {
    const declined = { ...confirmed, pickupDeclined: true, lastAttemptedFlightDetails: draft };
    const { status, flight, hasUnconfirmedDetails } = buildReservation(declined, today);
    assert.deepEqual([status, flight, hasUnconfirmedDetails], ['no-pickup', null, false]);
  });

  it('counts a stay as past the day after check-out, whatever it was before', () => {
    const lastDay = confirmed.departureDate;
    const dayAfter = '2027-12-31';
    for (const pickupDeclined of [false, true]) {
      const trip = { ...confirmed, pickupDeclined };
      assert.notEqual(buildReservation(trip, lastDay).status, 'past');
      assert.equal(buildReservation(trip, dayAfter).status, 'past');
    }
  });
});
