import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addDaysToIsoDate,
  COMMENTS_MAX_LENGTH,
  diffIsoDateDays,
  FLIGHT_NUMBER_REGEX,
  formatDisplayDate,
  formatIsoDateInTimeZone,
  getRoomCapacity,
  getUtcMinus12hToday,
  isValidHttpHeaderValue,
  isValidIsoCalendarDate,
  isValidMagicLinkCode,
  normalizeFlightNumber,
  resolveClientLocalDate,
  sortInternationalTrips,
  validateFlightInfoInput,
  validateLegId,
} from './flight-info.schema';
import { buildSeedTrips } from './trip-fixtures';

describe('shared/flight-info.schema', () => {
  const baseValidInput = {
    airline: 'Delta Air Lines',
    flightNumber: 'DL1482',
    arrivalDate: '2027-01-10',
    arrivalTime: '14:35',
    numOfGuests: 3,
  };

  const defaultBounds = {
    minDate: '2027-01-03',
    maxDate: '2027-01-14',
  };

  describe('normalizeFlightNumber & FLIGHT_NUMBER_REGEX', () => {
    it('accepts valid IATA (2-char) and ICAO (3-char) flight numbers and normalizes whitespace/case', () => {
      const accepted: Array<[string, string]> = [
        ['DL1482', 'DL1482'],
        ['ba 0123', 'BA0123'],
        ['  aa 100 \t', 'AA100'],
        ['B6123', 'B6123'],
        ['9W8', '9W8'],
        ['WN42A', 'WN42A'],
        ['ual 0042', 'UAL0042'],
        ['DL-1482', 'DL1482'],
        ['dl \u2013 1482', 'DL1482'], // Phones turn a hyphen into a longer dash
        ['B6-123', 'B6123'],
        ['UAL-0042', 'UAL0042'],
      ];

      for (const [raw, expected] of accepted) {
        const normalized = normalizeFlightNumber(raw);
        assert.equal(normalized, expected);
        assert.equal(
          FLIGHT_NUMBER_REGEX.test(normalized),
          true,
          `Expected "${normalized}" (from "${raw}") to match FLIGHT_NUMBER_REGEX`
        );
      }
    });

    it('rejects all-zero flight numbers (even with letter suffix), missing carriers, and malformed formats', () => {
      const rejected = [
        '',
        '   ',
        '000',
        '1482',
        'DL',
        'BA0',
        'BA00',
        'BA000',
        'BA0000',
        'BA0000A',
        'UAL0000Z',
        '99123',
        'ABCD123',
        'AA12345',
        'AA10-11', // Two flights, not AA1011
        'AA-10-11',
        'AA100-',
        'A-100',
        '-100',
        'AA100BB',
      ];

      for (const raw of rejected) {
        const normalized = normalizeFlightNumber(raw);
        assert.equal(
          FLIGHT_NUMBER_REGEX.test(normalized),
          false,
          `Expected "${normalized}" (from "${raw}") to be rejected`
        );
      }
    });
  });

  describe('airline validation', () => {
    it('sends only single spaces between the words of an airline', () => {
      const res = validateFlightInfoInput(
        { ...baseValidInput, airline: ' Delta   Air \u00a0Lines ' },
        defaultBounds
      );
      assert.equal(res.valid && res.payload.airline, 'Delta Air Lines');
    });

    it('accepts trimmed Unicode airline names with at least 2 letters up to 100 chars', () => {
      for (const airline of [
        '  Aeroméxico  ',
        'KL',
        'LATAM Airlines Perú',
        '全日本空輸 (ANA)',
        'A'.repeat(100),
      ]) {
        const res = validateFlightInfoInput({ ...baseValidInput, airline }, defaultBounds);
        assert.equal(res.valid, true, `Expected airline "${airline}" to pass`);
        if (res.valid) {
          assert.equal(res.payload.airline, airline.trim());
        }
      }
    });

    it('rejects blank, control-char, <2 letter, >100 char, or non-string airline values', () => {
      const badAirlines: unknown[] = [
        '',
        '   ',
        'A',
        'A1',
        '1234',
        '---',
        '✈️✈️',
        'Delta\nAir',
        'Delta\u0000Air',
        'Delta\u200b Air', // An invisible space
        'Delta \ud83d', // Half an emoji
        'A'.repeat(101),
        null,
        undefined,
        42,
      ];

      for (const airline of badAirlines) {
        const res = validateFlightInfoInput({ ...baseValidInput, airline }, defaultBounds);
        assert.equal(res.valid, false, `Expected airline ${String(airline)} to fail`);
        if (!res.valid) {
          assert.equal(typeof res.fieldErrors.airline, 'string');
        }
      }
    });
  });

  describe('calendar date helpers & arrivalDate bounds', () => {
    it('validates real calendar dates including leap years and rejects impossible dates', () => {
      assert.equal(isValidIsoCalendarDate('2028-02-29'), true);
      assert.equal(isValidIsoCalendarDate('2027-02-28'), true);

      for (const invalid of [
        '2027-02-29',
        '2027-02-31',
        '2027-04-31',
        '2027-00-10',
        '2027-13-01',
        '2027-1-10',
        '01/10/2027',
        '',
      ]) {
        assert.equal(isValidIsoCalendarDate(invalid), false, `Expected ${invalid} to be invalid`);
      }
    });

    it('computes UTC-12 server today accurately across UTC midnight', () => {
      assert.equal(getUtcMinus12hToday(new Date('2026-12-28T05:30:00.000Z')), '2026-12-27');
      assert.equal(getUtcMinus12hToday(new Date('2026-12-28T11:59:59.000Z')), '2026-12-27');
      assert.equal(getUtcMinus12hToday(new Date('2026-12-28T12:00:00.000Z')), '2026-12-28');
    });

    it('adds and diffs ISO calendar days across month and year boundaries without DST drift', () => {
      assert.equal(addDaysToIsoDate('2026-12-27', 7), '2027-01-03');
      assert.equal(addDaysToIsoDate('2026-12-27', 35), '2027-01-31');
      assert.equal(diffIsoDateDays('2027-01-31', '2026-12-27'), 35);
      assert.equal(diffIsoDateDays('2026-12-27', '2027-01-03'), -7);
    });

    it('enforces inclusive [minDate, maxDate] bounds and formats check-out error clearly', () => {
      const onMin = validateFlightInfoInput(
        { ...baseValidInput, arrivalDate: '2027-01-03' },
        defaultBounds
      );
      assert.equal(onMin.valid, true);

      const onMax = validateFlightInfoInput(
        { ...baseValidInput, arrivalDate: '2027-01-14' },
        defaultBounds
      );
      assert.equal(onMax.valid, true);

      const beforeMin = validateFlightInfoInput(
        { ...baseValidInput, arrivalDate: '2027-01-02' },
        defaultBounds
      );
      assert.equal(beforeMin.valid, false);
      if (!beforeMin.valid) {
        assert.match(beforeMin.fieldErrors.arrivalDate ?? '', /Jan 3, 2027/);
      }

      const afterMax = validateFlightInfoInput(
        { ...baseValidInput, arrivalDate: '2027-01-15' },
        defaultBounds
      );
      assert.equal(afterMax.valid, false);
      if (!afterMax.valid) {
        assert.equal(
          afterMax.fieldErrors.arrivalDate,
          'Arrival date must be on or before your resort check-out date (Jan 14, 2027).'
        );
      }
    });
  });

  describe('arrivalTime & numOfGuests validation', () => {
    it('accepts strict 24-hour HH:mm times and rejects 12-hour or out-of-range values', () => {
      for (const arrivalTime of ['00:00', '09:05', '14:35', '23:59']) {
        const res = validateFlightInfoInput({ ...baseValidInput, arrivalTime }, defaultBounds);
        assert.equal(res.valid, true);
      }

      for (const arrivalTime of ['24:00', '9:05', '14:60', '2:30 PM', '14:5', '']) {
        const res = validateFlightInfoInput({ ...baseValidInput, arrivalTime }, defaultBounds);
        assert.equal(res.valid, false);
        if (!res.valid) {
          assert.equal(typeof res.fieldErrors.arrivalTime, 'string');
        }
      }
    });

    it('requires numOfGuests to be a strict integer number in 1..20 (rejecting numeric strings)', () => {
      for (const numOfGuests of [1, 4, 20]) {
        const res = validateFlightInfoInput({ ...baseValidInput, numOfGuests }, defaultBounds);
        assert.equal(res.valid, true);
        if (res.valid) {
          assert.equal(typeof res.payload.numOfGuests, 'number');
          assert.equal(res.payload.numOfGuests, numOfGuests);
        }
      }

      for (const badGuests of ['3', '1', 0, -2, 21, 2.5, Number.NaN, Number.POSITIVE_INFINITY, null, true]) {
        const res = validateFlightInfoInput(
          { ...baseValidInput, numOfGuests: badGuests },
          defaultBounds
        );
        assert.equal(res.valid, false, `Expected numOfGuests=${String(badGuests)} to fail`);
        if (!res.valid) {
          assert.equal(typeof res.fieldErrors.numOfGuests, 'string');
        }
      }
    });
  });

  describe('room capacity', () => {
    it('reads the limit from the CRM room type', () => {
      assert.equal(getRoomCapacity('Standard - Sleeps (4)'), 4);
      assert.equal(getRoomCapacity('Standard - Sleeps (2a/2c)'), 4);
      assert.equal(getRoomCapacity('Villa - sleeps (10a/2c)'), 12);
      assert.equal(getRoomCapacity('Ocean View Studio'), null);
      assert.equal(getRoomCapacity('Suite - Sleeps (many)'), null);
    });

    it('rejects more guests than maxGuests and keeps the overall limit when it is unknown', () => {
      const check = (numOfGuests: number, maxGuests: number | null) =>
        validateFlightInfoInput({ ...baseValidInput, numOfGuests }, { ...defaultBounds, maxGuests });

      assert.equal(check(4, 4).valid, true);
      const over = check(5, 4);
      assert.equal(over.valid, false);
      if (!over.valid) {
        assert.equal(over.fieldErrors.numOfGuests, 'Your room sleeps up to 4 guests.');
      }
      assert.equal(check(20, null).valid, true);
      assert.equal(check(21, null).valid, false);
    });
  });

  describe('comments omission & strict 5/6-key payload hygiene', () => {
    it('omits comments key completely when undefined, null (httpsCallable wire encoding), empty, or whitespace-only and strips extra keys', () => {
      for (const comments of [undefined, null, '', '   ', '\n\t  ']) {
        const res = validateFlightInfoInput(
          {
            ...baseValidInput,
            flightNumber: 'aa 100',
            comments,
            legID: '904218',
            resID: 551056,
            uid: 'user-123',
          },
          defaultBounds
        );
        assert.equal(res.valid, true);
        if (res.valid) {
          assert.equal(Object.prototype.hasOwnProperty.call(res.payload, 'comments'), false);
          assert.deepEqual(Object.keys(res.payload).sort(), [
            'airline',
            'arrivalDate',
            'arrivalTime',
            'flightNumber',
            'numOfGuests',
          ]);
          assert.equal(res.payload.flightNumber, 'AA100');
        }
      }
    });

    it('includes trimmed comments when non-empty and rejects >500 chars or invalid types/control chars', () => {
      const withComments = validateFlightInfoInput(
        {
          ...baseValidInput,
          comments: '  Two suitcases\r\nOne collapsible stroller  ',
        },
        defaultBounds
      );
      assert.equal(withComments.valid, true);
      if (withComments.valid) {
        assert.equal(withComments.payload.comments, 'Two suitcases\nOne collapsible stroller');
        assert.equal(Object.keys(withComments.payload).length, 6);
      }

      const maxLen = validateFlightInfoInput(
        { ...baseValidInput, comments: 'x'.repeat(COMMENTS_MAX_LENGTH) },
        defaultBounds
      );
      assert.equal(maxLen.valid, true);

      const tooLong = validateFlightInfoInput(
        { ...baseValidInput, comments: 'x'.repeat(COMMENTS_MAX_LENGTH + 1) },
        defaultBounds
      );
      assert.equal(tooLong.valid, false);

      const nulChar = validateFlightInfoInput(
        { ...baseValidInput, comments: 'Hello\u0000World' },
        defaultBounds
      );
      assert.equal(nulChar.valid, false);

      const withEmoji = (comments: string) =>
        validateFlightInfoInput({ ...baseValidInput, comments }, defaultBounds);
      assert.equal(withEmoji('Two car seats \ud83d').valid, false); // Half an emoji
      assert.equal(withEmoji('Two car seats \u{1f697} \u{1f468}\u200d\u{1f467}').valid, true);

      for (const nonString of [123, false, {}, []]) {
        const badType = validateFlightInfoInput(
          { ...baseValidInput, comments: nonString },
          defaultBounds
        );
        assert.equal(badType.valid, false);
      }
    });
  });

  describe('HTTP header safety & reviewer seed local-date window', () => {
    it('validates Fetch ByteString HTTP header values and rejects smart quotes or interior newlines', () => {
      assert.equal(isValidHttpHeaderValue('test candidate'), true);
      assert.equal(isValidHttpHeaderValue("Rene O'Connor"), true);
      assert.equal(isValidHttpHeaderValue('René Álvarez'), true);

      assert.equal(isValidHttpHeaderValue(''), false);
      assert.equal(isValidHttpHeaderValue('Sean O\u2019Connor'), false);
      assert.equal(isValidHttpHeaderValue('token-part1\ntoken-part2'), false);
      assert.equal(isValidHttpHeaderValue('token-part1\rtoken-part2'), false);
      assert.equal(isValidHttpHeaderValue('null\u0000byte'), false);
    });

    it('writes out a date for people to read', () => {
      assert.equal(formatDisplayDate('2027-01-04'), 'Jan 4, 2027');
      assert.equal(formatDisplayDate('2026-12-31'), 'Dec 31, 2026');
    });

    it('knows the date in another time zone, daylight saving time included', () => {
      const at = (utc: string) => (zone: string) => formatIsoDateInTimeZone(zone, new Date(utc));
      const evening = at('2026-12-28T20:30:00.000Z');
      assert.equal(evening('Asia/Dubai'), '2026-12-29');
      assert.equal(evening('Asia/Makassar'), '2026-12-29');
      assert.equal(evening('America/Mazatlan'), '2026-12-28');
      assert.equal(at('2027-01-05T06:59:00.000Z')('America/Mazatlan'), '2027-01-04');
      assert.equal(at('2027-07-01T22:30:00.000Z')('Europe/Madrid'), '2027-07-02');
      assert.equal(at('2027-01-01T22:30:00.000Z')('Europe/Madrid'), '2027-01-01');
    });

    it('accepts browser clientLocalDate within [-1, +1] days of UTC and falls back outside that window', () => {
      const lateNightEasternUtc = new Date('2026-12-28T04:12:00.000Z'); // 11:12 PM EST on 2026-12-27
      assert.equal(
        resolveClientLocalDate('2026-12-27', lateNightEasternUtc),
        '2026-12-27'
      );
      assert.equal(
        resolveClientLocalDate('2026-12-28', lateNightEasternUtc),
        '2026-12-28'
      );
      assert.equal(
        resolveClientLocalDate('2026-12-29', lateNightEasternUtc),
        '2026-12-29'
      );

      // Spoofed or malformed client dates fall back to UTC-12 server date ('2026-12-27')
      assert.equal(
        resolveClientLocalDate('2027-03-01', lateNightEasternUtc),
        '2026-12-27'
      );
      assert.equal(
        resolveClientLocalDate('2026-12-20', lateNightEasternUtc),
        '2026-12-27'
      );
      assert.equal(
        resolveClientLocalDate('not-a-date', lateNightEasternUtc),
        '2026-12-27'
      );
      assert.equal(resolveClientLocalDate(undefined, lateNightEasternUtc), '2026-12-27');
    });
  });

  describe('legID, magicLinkCode, seed fixtures & dashboard sorting', () => {
    it('validates path-safe legIDs and 32..64-char base64url magic-link codes', () => {
      assert.deepEqual(validateLegId('904218'), { valid: true, legID: '904218' });
      assert.equal(validateLegId('').valid, false);
      assert.equal(validateLegId('../904218').valid, false);
      assert.equal(validateLegId('904218/extra').valid, false);
      assert.equal(validateLegId('a'.repeat(65)).valid, false);

      assert.equal(isValidMagicLinkCode('A'.repeat(43)), true);
      assert.equal(isValidMagicLinkCode('abc_DEF-0123456789abc_DEF-0123456789'), true);
      assert.equal(isValidMagicLinkCode('short'), false);
      assert.equal(isValidMagicLinkCode('A'.repeat(42) + '/'), false);
    });

    it('builds the exact 6 relative-dated seed trips and sorts unconfirmed trips above confirmed trips', () => {
      const trips = buildSeedTrips('2026-12-27');
      assert.equal(trips.length, 6);
      assert.deepEqual(
        trips.map((t) => ({
          legID: t.legID,
          resID: t.resID,
          arrivalDate: t.arrivalDate,
          departureDate: t.departureDate,
          arrivalConfirmed: t.arrivalConfirmed,
          submissionStatus: t.submissionStatus,
        })),
        [
          {
            legID: '904218',
            resID: 551056,
            arrivalDate: '2027-01-03',
            departureDate: '2027-01-07',
            arrivalConfirmed: false,
            submissionStatus: 'not_submitted',
          },
          {
            legID: '904295',
            resID: 551056,
            arrivalDate: '2027-01-17',
            departureDate: '2027-01-22',
            arrivalConfirmed: false,
            submissionStatus: 'not_submitted',
          },
          {
            legID: '905104',
            resID: 612840,
            arrivalDate: '2027-01-31',
            departureDate: '2027-02-04',
            arrivalConfirmed: true,
            submissionStatus: 'submitted',
          },
          {
            legID: '906317',
            resID: 648205,
            arrivalDate: '2027-02-14',
            departureDate: '2027-02-21',
            arrivalConfirmed: false,
            submissionStatus: 'not_submitted',
          },
          {
            legID: '906482',
            resID: 655471,
            arrivalDate: '2027-02-28',
            departureDate: '2027-03-04',
            arrivalConfirmed: false,
            submissionStatus: 'not_submitted',
          },
          {
            legID: '907026',
            resID: 661938,
            arrivalDate: '2027-03-14',
            departureDate: '2027-03-20',
            arrivalConfirmed: false,
            submissionStatus: 'not_submitted',
          },
        ]
      );

      // Seeded Trip 3 flightDetails must pass our own strict validator
      const trip3Check = validateFlightInfoInput(trips[2].flightDetails, {
        minDate: '2026-12-27',
        maxDate: trips[2].departureDate,
      });
      assert.equal(trip3Check.valid, true);

      // Even if a confirmed trip has an EARLIER arrivalDate than unsubmitted trips, Group 1 stays first
      const earlyConfirmed = {
        ...trips[2],
        legID: '900001',
        arrivalDate: '2026-12-29',
        arrivalConfirmed: true,
      };
      const sorted = sortInternationalTrips([earlyConfirmed, trips[1], trips[0]]);
      assert.deepEqual(
        sorted.map((t) => t.legID),
        ['904218', '904295', '900001']
      );

      // Trips that need no pickup come last, confirmed or not
      const noPickup = { ...trips[0], legID: '900002', pickupDeclined: true };
      const noPickupConfirmed = { ...earlyConfirmed, legID: '900003', pickupDeclined: true };
      assert.deepEqual(
        sortInternationalTrips([noPickup, noPickupConfirmed, earlyConfirmed, trips[1]]).map(
          (t) => t.legID
        ),
        ['904295', '900001', '900003', '900002']
      );
    });
  });
});
