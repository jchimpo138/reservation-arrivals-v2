import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDemoGuestTrips, buildNextDemoGuestStay } from './demo-guests';
import {
  addDaysToIsoDate,
  formatIsoDateInTimeZone,
  type InternationalTripDoc,
} from './flight-info.schema';
import { RESORTS } from './resorts';

describe('made-up guests', () => {
  const byResort = (trips: readonly InternationalTripDoc[], name: string) =>
    trips.filter((trip) => trip.resortName === name);

  it("arrive from the resort's own date on", () => {
    const now = new Date('2027-01-01T06:30:00.000Z'); // Still December 31 in Cabo
    const trips = buildDemoGuestTrips(now);
    const [caboFirst] = byResort(trips, 'Villa Del Palmar Cabo');
    const [dubaiFirst] = byResort(trips, 'TRYP by Wyndham Dubai');
    assert.equal(caboFirst.arrivalDate, '2026-12-31');
    assert.equal(caboFirst.flightDetails?.arrivalDate, '2026-12-31');
    assert.equal(dubaiFirst.arrivalDate, '2027-01-02');
  });

  it('stay on their dates until the day is over at the resort', () => {
    const [cabo] = buildDemoGuestTrips(new Date('2027-01-01T18:00:00.000Z'));
    assert.equal(buildNextDemoGuestStay(cabo, new Date('2027-01-02T06:59:00.000Z')), null);

    const next = buildNextDemoGuestStay(cabo, new Date('2027-01-02T07:00:00.000Z'));
    assert.equal(next?.arrivalDate, '2027-01-12');
    assert.equal(next?.departureDate, '2027-01-17');
    assert.deepEqual(next?.flightDetails, { ...cabo.flightDetails, arrivalDate: '2027-01-12' });
  });

  it('never run out at any resort, even after a long break', () => {
    const start = new Date('2027-01-01T12:00:00.000Z');
    let trips = buildDemoGuestTrips(start);
    const kinds = (trip: InternationalTripDoc) =>
      trip.pickupDeclined ? 'none' : trip.flightDetails ? 'pickup' : 'waiting';

    for (const day of [1, 2, 3, 5, 8, 11, 12, 20, 21, 90, 91, 400]) {
      const now = new Date(start.getTime() + day * 86_400_000);
      trips = trips.map((trip) => ({ ...trip, ...buildNextDemoGuestStay(trip, now) }));
      for (const { name, timeZone } of RESORTS) {
        const today = formatIsoDateInTimeZone(timeZone, now);
        const guests = byResort(trips, name);
        assert.ok(
          guests.every(
            ({ arrivalDate }) =>
              arrivalDate >= today && arrivalDate <= addDaysToIsoDate(today, 10),
          ),
          `${name}, day ${day}`,
        );
        assert.ok(new Set(guests.map(kinds)).size >= 2, `${name}, day ${day}`);
      }
    }
  });
});
