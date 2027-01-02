import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addDaysToIsoDate, type InternationalTripDoc } from '../../shared/flight-info.schema';
import { buildSeedTrips } from '../../shared/trip-fixtures';
import { RESORTS } from '../../shared/resorts';
import { buildReservation, parseCursor, parseFilters } from './getReservations';

describe('what the Admin page can ask for', () => {
  it('starts with every trip, and takes the filters of the page', () => {
    for (const nothing of [undefined, null]) {
      assert.deepEqual(parseFilters(nothing), { search: '', resortName: '', kind: '' });
      assert.deepEqual(parseCursor(nothing), { section: 0 });
    }
    const filters = { search: 'ana', resortName: RESORTS[1].name, kind: 'unconfirmed' };
    assert.deepEqual(parseFilters(filters), filters);
    const last = { checkOutDate: '2027-01-15', legID: '904218' };
    assert.deepEqual(parseCursor({ section: 1, last }), { section: 1, last });
    assert.deepEqual(parseCursor({ section: 1, last: null }), { section: 1 });
  });

  it('refuses anything else, and cuts off an endless search', () => {
    const all = { search: '', resortName: '', kind: '' };
    for (const wrong of [
      'ana',
      {},
      { ...all, search: 5 },
      { ...all, resortName: 'Nowhere' },
      { ...all, kind: 'missing' },
    ]) {
      assert.equal(parseFilters(wrong), null, JSON.stringify(wrong));
    }
    const last = { checkOutDate: '2027-01-15', legID: '904218' };
    for (const wrong of [
      'start',
      {},
      { section: 2 },
      { section: 0, last: 'x' },
      { section: 0, last: { ...last, checkOutDate: '2027-02-31' } },
      { section: 0, last: { ...last, legID: '../x' } },
    ]) {
      assert.equal(parseCursor(wrong), null, JSON.stringify(wrong));
    }
    assert.equal(parseFilters({ ...all, search: 'x'.repeat(5_000) })?.search.length, 200);
  });
});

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
      canCreateMagicLink: false,
      hasMagicLink: false,
      account: 'active',
      flight: {
        flightNumber,
        arrivalDate,
        arrivalTime,
        createdAtMs: confirmed.flightFirstConfirmedAtMs,
        updatedAtMs: null,
      },
    });
  });

  it('says when a flight was updated only if it was changed after it was first confirmed', () => {
    const [flightFirstConfirmedAtMs, flightLastUpdatedAtMs] = [1_000, 2_000];
    const changed = { ...confirmed, flightFirstConfirmedAtMs, flightLastUpdatedAtMs };
    const { flight } = buildReservation(changed, today);
    assert.deepEqual([flight?.createdAtMs, flight?.updatedAtMs], [1_000, 2_000]);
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

  it('offers a magic link through check-out day, while there is no confirmed flight', () => {
    const lastDay = unsubmitted.departureDate;
    const isOffered = (changes: Partial<InternationalTripDoc>, day = today) =>
      buildReservation({ ...unsubmitted, ...changes }, day).canCreateMagicLink;
    assert.equal(isOffered({}), true);
    assert.equal(isOffered({}, lastDay), true);
    assert.equal(isOffered({}, addDaysToIsoDate(lastDay, 1)), false);
    assert.equal(isOffered({ lastAttemptedFlightDetails: draft }), true);
    assert.equal(isOffered({ pickupDeclined: true }), true);
    assert.equal(isOffered({ flightDetails: draft }), false);
    assert.equal(isOffered({ flightDetails: draft, pickupDeclined: true }), false);
  });
});
