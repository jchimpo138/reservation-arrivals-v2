import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSeedTrips } from '../../shared/trip-fixtures';
import { buildActivityEntry } from './activity';
import { MAX_ACTIVITY_ENTRIES, mergeActivity } from './getActivity';

describe('mergeActivity', () => {
  const FIRST_MS = Date.UTC(2026, 11, 20, 9);
  const LAST_MS = Date.UTC(2026, 11, 29, 21);
  const [waiting, , seeded] = buildSeedTrips('2026-12-29', FIRST_MS);
  const number = 'FLT-7K3M-9QXC';
  const confirmed = { ...seeded, flightConfirmationNumber: number };
  const changed = { ...confirmed, flightLastUpdatedAtMs: LAST_MS };
  const typesOf = (entries: ReturnType<typeof mergeActivity>) =>
    entries.map(({ type, atMs }) => [type, atMs]);

  it('knows from the trip when a flight was confirmed and changed, even before there was a log', () => {
    assert.deepEqual(mergeActivity([], [waiting], 0), []);
    const { name, legID, confirmationNumber, resortName } = confirmed;
    assert.deepEqual(mergeActivity([], [confirmed], 0), [
      {
        id: `${legID}_${FIRST_MS}_flight_confirmed`,
        type: 'flight_confirmed',
        atMs: FIRST_MS,
        createdAtMs: FIRST_MS,
        updatedAtMs: null,
        name,
        legID,
        confirmationNumber,
        resortName,
        flightNumber: 'DL1482',
        flightConfirmationNumber: number,
      },
    ]);
    const [latest, first] = mergeActivity([], [changed], 0);
    assert.deepEqual(typesOf([latest, first]), [
      ['flight_changed', LAST_MS],
      ['flight_confirmed', FIRST_MS],
    ]);
    assert.deepEqual([latest.createdAtMs, latest.updatedAtMs], [FIRST_MS, LAST_MS]);
    // Which flight it was at first is no longer known
    assert.deepEqual([latest.flightNumber, first.flightNumber], ['DL1482', undefined]);
  });

  it('knows from the trip when a pickup was turned down, whether or not it has a flight', () => {
    const declined = { pickupDeclined: true, pickupDeclinedAtMs: LAST_MS };
    const typesFor = (trip: typeof waiting) => typesOf(mergeActivity([], [trip], 0));
    assert.deepEqual(typesFor({ ...waiting, ...declined }), [['pickup_declined', LAST_MS]]);
    assert.deepEqual(typesFor({ ...confirmed, ...declined }), [
      ['pickup_declined', LAST_MS],
      ['flight_confirmed', FIRST_MS],
    ]);
    assert.deepEqual(typesFor({ ...waiting, ...declined, pickupDeclined: false }), []);

    const wanted = buildActivityEntry(
      { ...waiting, ...declined },
      { type: 'pickup_requested', atMs: LAST_MS + 5 },
    );
    assert.deepEqual([wanted.createdAtMs, wanted.updatedAtMs], [LAST_MS, LAST_MS + 5]);
  });

  it('lists what is also in the log only once, with the details from the log', () => {
    const logged = [
      buildActivityEntry(changed, {
        type: 'flight_confirmed',
        atMs: FIRST_MS,
        flightNumber: 'AA100',
      }),
      buildActivityEntry(changed, { type: 'link_opened', atMs: FIRST_MS - 1 }),
    ];
    const entries = mergeActivity(logged, [changed], 0);
    assert.deepEqual(typesOf(entries), [
      ['flight_changed', LAST_MS],
      ['flight_confirmed', FIRST_MS],
      ['link_opened', FIRST_MS - 1],
    ]);
    assert.equal(entries[1].flightNumber, 'AA100');
  });

  it('leaves out what is too old, and keeps the newest if there is too much', () => {
    assert.deepEqual(typesOf(mergeActivity([], [changed], FIRST_MS)), [
      ['flight_changed', LAST_MS],
    ]);
    const many = Array.from({ length: MAX_ACTIVITY_ENTRIES + 5 }, (_, index) =>
      buildActivityEntry(waiting, { type: 'link_opened', atMs: FIRST_MS + index }),
    );
    const entries = mergeActivity(many, [], 0);
    assert.equal(entries.length, MAX_ACTIVITY_ENTRIES);
    assert.equal(entries[0].atMs, FIRST_MS + MAX_ACTIVITY_ENTRIES + 4);
  });
});
