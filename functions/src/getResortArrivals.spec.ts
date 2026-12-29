import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InternationalTripDoc } from '../../shared/flight-info.schema';
import { buildSeedTrips } from '../../shared/trip-fixtures';
import { buildResortArrivals } from './getResortArrivals';

describe('buildResortArrivals', () => {
  const today = '2027-01-10';
  const resort = {
    name: 'Quiet Resort',
    arrivalAirport: 'Test Airport (TST)',
    timeZone: 'America/Cancun', // Five hours behind UTC
  };
  const noon = new Date('2027-01-10T17:00:00.000Z');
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

  it('lists pickups by landing time and missing details by check-in', () => {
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
        dueOn('due-two-days-ago', '2027-01-08'),
      ],
      noon,
    );

    assert.deepEqual(
      pickups.map((p) => p.confirmationNumber),
      ['today-early', 'today-late', 'tomorrow'],
    );
    assert.deepEqual(
      awaitingDetails.map((a) => a.confirmationNumber),
      ['due-yesterday', 'due-today', 'due-later'],
    );
  });

  it('keeps a flight for six hours after landing, also past midnight at the resort', () => {
    const listedAt = (utc: string) =>
      buildResortArrivals(
        resort,
        [landing('early', '2027-01-09', '18:20'), landing('late', '2027-01-09', '23:45')],
        new Date(utc),
      ).pickups.map((p) => p.confirmationNumber);

    assert.deepEqual(listedAt('2027-01-10T04:59:00.000Z'), ['early', 'late']); // 23:59
    assert.deepEqual(listedAt('2027-01-10T05:05:00.000Z'), ['early', 'late']); // 00:05
    assert.deepEqual(listedAt('2027-01-10T05:30:00.000Z'), ['late']); // 00:30
    assert.deepEqual(listedAt('2027-01-10T10:45:00.000Z'), ['late']); // 05:45
    assert.deepEqual(listedAt('2027-01-10T10:46:00.000Z'), []); // 05:46
  });

  it('passes on the name, with or without a flight', () => {
    const { pickups, awaitingDetails } = buildResortArrivals(
      resort,
      [
        { ...landing('landing', today, '10:00'), name: 'Ana Test' },
        { ...dueOn('due', today), name: 'Ben Test' },
      ],
      noon,
    );
    assert.equal(pickups[0].name, 'Ana Test');
    assert.equal(awaitingDetails[0].name, 'Ben Test');
  });

  it('gives the leg number only of guests without a flight, to make a magic link with', () => {
    const waiting = { ...dueOn('waiting', today), legID: '999998' };
    const landingToday = { ...landing('landing', today, '10:00'), legID: '999999' };
    const arrivals = buildResortArrivals(resort, [waiting, landingToday], noon);
    assert.equal(arrivals.awaitingDetails[0].legID, waiting.legID);
    assert.ok(!JSON.stringify(arrivals.pickups).includes(landingToday.legID));
  });

  it('keeps the confirmed flight and flags a newer change that is not confirmed', () => {
    const trip = landing('changed', today, '10:00');
    const draft = { ...trip.flightDetails!, arrivalTime: '18:00' };
    const { pickups } = buildResortArrivals(
      resort,
      [{ ...trip, lastAttemptedFlightDetails: draft }],
      noon,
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
      noon,
    );
    assert.deepEqual([pickups, awaitingDetails], [[], []]);
    assert.deepEqual(noPickup, [
      { confirmationNumber: 'delayed', name: 'Ana Test', checkInDate: '2027-01-09' },
      { confirmationNumber: 'later', name: 'Ana Test', checkInDate: '2027-01-14' },
    ]);
  });

  it('works for a resort with no upcoming bookings', () => {
    assert.deepEqual(buildResortArrivals(resort, [], noon), {
      resortName: 'Quiet Resort',
      arrivalAirport: 'Test Airport (TST)',
      today,
      pickups: [],
      awaitingDetails: [],
      noPickup: [],
    });
  });
});
