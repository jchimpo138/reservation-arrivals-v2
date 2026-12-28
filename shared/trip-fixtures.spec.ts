import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSeedTrips, buildTripDateRefresh } from './trip-fixtures';

describe('buildTripDateRefresh', () => {
  const [unsubmitted, , confirmed] = buildSeedTrips('2027-01-01', '2027-01-01T00:00:00.000Z');

  it('moves the stay, the confirmed flight and the draft by the same number of days', () => {
    const flight = confirmed.flightDetails!;
    const trip = {
      ...confirmed,
      // Lands the day after check-in, so the offset has to survive the move
      flightDetails: { ...flight, arrivalDate: '2027-02-06' },
      lastAttemptedFlightDetails: { ...flight, flightNumber: 'ZZ422', arrivalDate: '2027-02-05' },
    };

    assert.deepEqual(buildTripDateRefresh(trip, '2027-02-26'), {
      arrivalDate: '2027-02-26',
      departureDate: '2027-03-02',
      flightDetails: { ...flight, arrivalDate: '2027-02-27' },
      lastAttemptedFlightDetails: {
        ...flight,
        flightNumber: 'ZZ422',
        arrivalDate: '2027-02-26',
      },
    });
  });

  it('keeps missing flight details null', () => {
    const refresh = buildTripDateRefresh(unsubmitted, '2027-01-18');
    assert.equal(refresh?.departureDate, '2027-01-22');
    assert.equal(refresh?.flightDetails, null);
    assert.equal(refresh?.lastAttemptedFlightDetails, null);
  });

  it('never moves a trip backwards or rewrites one that is already up to date', () => {
    assert.equal(buildTripDateRefresh(unsubmitted, unsubmitted.arrivalDate), null);
    assert.equal(buildTripDateRefresh(unsubmitted, '2027-01-02'), null);
  });
});
