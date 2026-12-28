import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InternationalTripDoc } from '../../shared/flight-info.schema';
import { buildSeedTrips } from '../../shared/trip-fixtures';
import { buildResortArrivals } from './getResortArrivals';

describe('buildResortArrivals', () => {
  const today = '2027-01-10';
  const resort = { name: 'Quiet Resort', arrivalAirport: 'Test Airport (TST)' };
  const [awaiting, , confirmed] = buildSeedTrips('2027-01-01');

  function landing(
    confirmationNumber: string,
    arrivalDate: string,
    arrivalTime: string,
  ): InternationalTripDoc {
    const flightDetails = { ...confirmed.flightDetails!, arrivalDate, arrivalTime };
    return { ...confirmed, confirmationNumber, flightDetails };
  }

  function dueOn(confirmationNumber: string, arrivalDate: string): InternationalTripDoc {
    return { ...awaiting, confirmationNumber, arrivalDate };
  }

  it('lists pickups by landing time and missing details by check-in, from today on', () => {
    const { pickups, awaitingDetails } = buildResortArrivals(
      resort,
      [
        landing('tomorrow', '2027-01-11', '00:05'),
        landing('today-late', today, '21:40'),
        landing('yesterday', '2027-01-09', '23:59'),
        landing('today-early', today, '08:15'),
        dueOn('due-later', '2027-01-14'),
        dueOn('due-today', today),
        dueOn('due-yesterday', '2027-01-09'),
      ],
      today,
    );

    assert.deepEqual(
      pickups.map((p) => p.confirmationNumber),
      ['today-early', 'today-late', 'tomorrow'],
    );
    assert.deepEqual(
      awaitingDetails.map((a) => a.confirmationNumber),
      ['due-today', 'due-later'],
    );
  });

  it('passes on the name, with or without a flight', () => {
    const { pickups, awaitingDetails } = buildResortArrivals(
      resort,
      [
        { ...landing('landing', today, '10:00'), name: 'Ana Test' },
        { ...dueOn('due', today), name: 'Ben Test' },
      ],
      today,
    );
    assert.equal(pickups[0].name, 'Ana Test');
    assert.equal(awaitingDetails[0].name, 'Ben Test');
  });

  it('keeps the confirmed flight and flags a newer change that is not confirmed', () => {
    const trip = landing('changed', today, '10:00');
    const draft = { ...trip.flightDetails!, arrivalTime: '18:00' };
    const { pickups } = buildResortArrivals(
      resort,
      [{ ...trip, lastAttemptedFlightDetails: draft }],
      today,
    );
    assert.equal(pickups[0].flight.arrivalTime, '10:00');
    assert.equal(pickups[0].hasUnconfirmedDetails, true);
  });

  it('lists guests who need no pickup apart from the others, by check-in, from today on', () => {
    const { pickups, awaitingDetails, noPickup } = buildResortArrivals(
      resort,
      [
        dueOn('later', '2027-01-14'),
        { ...landing('delayed', today, '10:00'), arrivalDate: '2027-01-09' },
        dueOn('due-yesterday', '2027-01-09'),
        landing('landed-yesterday', '2027-01-09', '10:00'),
      ].map((trip) => ({ ...trip, name: 'Ana Test', pickupDeclined: true })),
      today,
    );
    assert.deepEqual([pickups, awaitingDetails], [[], []]);
    assert.deepEqual(noPickup, [
      { confirmationNumber: 'delayed', name: 'Ana Test', checkInDate: '2027-01-09' },
      { confirmationNumber: 'later', name: 'Ana Test', checkInDate: '2027-01-14' },
    ]);
  });

  it('works for a resort with no upcoming bookings', () => {
    assert.deepEqual(buildResortArrivals(resort, [], today), {
      resortName: 'Quiet Resort',
      arrivalAirport: 'Test Airport (TST)',
      today,
      pickups: [],
      awaitingDetails: [],
      noPickup: [],
    });
  });
});
