import { FLIGHT_NUMBER_REGEX } from '../../../../shared/flight-info.schema';
import {
  AIRLINES,
  applyAirlineCode,
  COMMON_COMMENTS,
  findAirlineCode,
  toggleComment,
} from './flight-form-options';

describe('flight form options', () => {
  it('lists each airline once, alphabetically, with a code that makes a valid flight number', () => {
    const names = AIRLINES.map((airline) => airline.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(
      [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })),
    );
    for (const { name, code } of AIRLINES) {
      expect(FLIGHT_NUMBER_REGEX.test(`${code}123`), name).toBe(true);
    }
  });

  it('finds the code whatever the case, accents or spacing, and only for listed airlines', () => {
    expect(findAirlineCode('Delta Air Lines')).toBe('DL');
    expect(findAirlineCode('  delta  air lines ')).toBe('DL');
    expect(findAirlineCode('Aeroméxico')).toBe('AM');
    expect(findAirlineCode('Delta')).toBe('');
    expect(findAirlineCode('My Charter Co')).toBe('');
    expect(findAirlineCode('')).toBe('');
  });

  it('adds or swaps its own airline code but keeps a code the guest typed', () => {
    const cases: Array<[string, string, string, string]> = [
      // typed, previously added, chosen airline, result
      ['', '', 'DL', 'DL'],
      ['1482', '', 'DL', 'DL1482'],
      ['DL', 'DL', 'UA', 'UA'],
      ['DL1482', 'DL', 'UA', 'UA1482'],
      ['DL42A', 'DL', 'UA', 'UA42A'],
      ['AF1482', 'DL', 'UA', 'AF1482'], // codeshare number typed over the suggestion
      ['DLH400', 'DL', 'LH', 'DLH400'], // three-letter ICAO code
      ['DL1482', '', 'UA', 'DL1482'], // loaded from saved details
      ['4Y', '', 'DL', '4Y'],
      ['DL', 'DL', '', ''], // airline no longer a listed one
      ['DL1482', 'DL', '', 'DL1482'],
      ['1482', '', '', '1482'],
    ];
    for (const [typed, previous, code, expected] of cases) {
      expect(applyAirlineCode(typed, previous, code), `${typed}|${previous}|${code}`).toBe(
        expected,
      );
    }
  });

  it('adds common comments as sentences and removes them without touching other text', () => {
    const [seat, stroller] = COMMON_COMMENTS;
    expect(toggleComment('', seat)).toBe('Child car seat needed.');

    const both = toggleComment(toggleComment('Gate code is 4412', seat), stroller);
    expect(both).toBe('Gate code is 4412. Child car seat needed. Traveling with a stroller.');
    expect(toggleComment(both, seat)).toBe('Gate code is 4412. Traveling with a stroller.');
    expect(toggleComment('Child car seat needed', seat)).toBe('');
  });
});
