import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDemoGuestTrips } from './demo-guests';
import { getRoomCapacity } from './flight-info.schema';
import { RESORTS } from './resorts';
import { buildSeedTrips, buildTripDateRefresh, buildVisitorTrip } from './trip-fixtures';

describe('demo trips', () => {
  const trips = [
    ...buildSeedTrips('2027-01-01'),
    ...buildDemoGuestTrips(new Date('2027-01-01T00:00:00.000Z')),
  ];

  it('puts a name on every trip, each a different one at the same resort', () => {
    assert.ok(trips.every((t) => /^\p{L}+( \p{L}+)+$/u.test(t.name)));
    for (const { name } of RESORTS) {
      const atResort = trips.filter((t) => t.resortName === name);
      assert.equal(new Set(atResort.map((t) => t.name)).size, atResort.length, name);
    }
  });

  it('gives every resort its own address and a trip to try out', () => {
    assert.ok(RESORTS.every(({ id }) => /^[a-z]+(-[a-z]+)*$/.test(id)));
    assert.equal(new Set(RESORTS.map(({ id }) => id)).size, RESORTS.length);
    const names = RESORTS.map(({ name }) => name);
    assert.deepEqual(
      names,
      [...names].sort((a, b) => a.localeCompare(b)),
    );
    const booked = new Set(buildSeedTrips('2027-01-01').map((t) => t.resortName));
    assert.deepEqual([...booked].sort(), [...names].sort());
  });

  it('has demo guests of every kind to show at each resort', () => {
    const guests = buildDemoGuestTrips(new Date());
    for (const { name } of RESORTS) {
      const atResort = guests.filter((t) => t.resortName === name);
      assert.ok(
        atResort.some((t) => t.flightDetails),
        name,
      );
      assert.ok(
        atResort.some((t) => !t.flightDetails && !t.pickupDeclined),
        name,
      );
      assert.ok(name === 'Villa Del Palmar Cabo' || atResort.some((t) => t.pickupDeclined), name);
    }
  });

  it('gives every reviewer the same trips under their own name and booking numbers', () => {
    const guests = Array.from({ length: 132 }, (_, n) => buildSeedTrips('2027-01-01', 0, n));
    assert.equal(new Set(guests.map(([trip]) => trip.name)).size, guests.length);
    assert.ok(guests.every(([first, ...rest]) => rest.every((t) => t.name === first.name)));

    const all = [...guests.flat(), ...buildDemoGuestTrips(new Date())];
    assert.ok(all.every((t) => /^INTL-\d{3}-\d{4}$/.test(t.confirmationNumber)));
    assert.ok(all.every((t) => /^\d{6}$/.test(t.legID) && /^\d{6}$/.test(String(t.resID))));
    assert.equal(new Set(all.map((t) => t.confirmationNumber)).size, all.length);
    assert.equal(new Set(all.map((t) => t.legID)).size, all.length);

    // A reservation can have several legs, but only ever belongs to one guest
    const reservations = new Set(all.map((t) => t.resID));
    assert.equal(new Set(all.map((t) => `${t.resID} ${t.name}`)).size, reservations.size);
    assert.ok(guests.every(([first, second]) => first.resID === second.resID));

    const { name, resID, legID, confirmationNumber } = guests[0][0];
    assert.deepEqual(
      [name, resID, legID, confirmationNumber],
      ['Jordan Riverton', 551056, '904218', 'INTL-829-8841'],
    );
    assert.deepEqual({ ...guests[7][0], name, resID, legID, confirmationNumber }, guests[0][0]);
  });

  it('numbers and dates every confirmed flight, and dates every pickup turned down', () => {
    const now = new Date('2027-01-01T00:00:00.000Z');
    const all = [
      ...Array.from({ length: 9 }, (_, n) => buildSeedTrips('2027-01-01', now.getTime(), n)).flat(),
      ...buildDemoGuestTrips(now),
      buildVisitorTrip('2027-01-01', 'V', 1),
    ];
    const confirmed = all.filter((t) => t.flightDetails);
    assert.equal(new Set(confirmed.map((t) => t.flightConfirmationNumber)).size, confirmed.length);
    for (const trip of all) {
      const dates = [trip.flightFirstConfirmedAtMs, trip.flightLastUpdatedAtMs];
      const expected = trip.flightDetails ? now.getTime() : null;
      assert.deepEqual(dates, [expected, expected], trip.legID);
      assert.equal(trip.flightConfirmationNumber !== null, trip.flightDetails !== null, trip.legID);
      const declinedAtMs = trip.pickupDeclined ? now.getTime() : null;
      assert.equal(trip.pickupDeclinedAtMs ?? null, declinedAtMs, trip.legID);
    }
  });

  it('gives a visitor one trip in their own name, a week before check-in and without a flight', () => {
    const visit = buildVisitorTrip('2027-01-01', 'Maria García', 1);
    assert.equal(visit.name, 'Maria García');
    assert.deepEqual([visit.arrivalDate, visit.departureDate], ['2027-01-08', '2027-01-12']);
    assert.deepEqual(
      [visit.flightDetails, visit.lastAttemptedFlightDetails, visit.submissionStatus],
      [null, null, 'not_submitted'],
    );
  });

  it('gives no visitor the booking numbers of anyone else', () => {
    const visits = Array.from({ length: 500 }, (_, n) =>
      buildVisitorTrip('2027-01-01', 'V', n + 1),
    );
    const reviewers = Array.from({ length: 132 }, (_, n) => buildSeedTrips('2027-01-01', 0, n));
    const others = [...reviewers.flat(), ...buildDemoGuestTrips(new Date())];
    for (const field of ['resID', 'legID', 'confirmationNumber'] as const) {
      const own = new Set(visits.map((t) => t[field]));
      assert.equal(own.size, visits.length, field);
      assert.ok(
        others.every((t) => !own.has(t[field])),
        field,
      );
    }
    assert.ok(visits.every((t) => /^INTL-\d{3}-\d{4}$/.test(t.confirmationNumber)));
    assert.ok(visits.every((t) => /^\d{6}$/.test(t.legID) && /^\d{6}$/.test(String(t.resID))));
  });

  it('gives every trip its own numbers, an airport code and a room its party fits in', () => {
    assert.equal(new Set(trips.map((t) => t.legID)).size, trips.length);
    assert.equal(new Set(trips.map((t) => t.confirmationNumber)).size, trips.length);
    for (const trip of trips) {
      assert.match(trip.arrivalAirport, / \([A-Z]{3}\)$/, trip.resortName);
      assert.equal(trip.numOfAdults + trip.numOfChildren, trip.numInParty, trip.resortName);
      assert.ok(trip.numInParty <= getRoomCapacity(trip.roomType)!, trip.resortName);
    }
  });
});

describe('buildTripDateRefresh', () => {
  const [unsubmitted, , confirmed] = buildSeedTrips('2027-01-01');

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
