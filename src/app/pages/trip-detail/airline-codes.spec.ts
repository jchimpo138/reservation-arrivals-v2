import { FLIGHT_NUMBER_REGEX } from '../../../../shared/flight-info.schema';
import { AIRLINES, applyAirlineCode, findAirlineCode, findOtherAirline } from './airline-codes';

describe('airline codes', () => {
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

  it('finds the other listed airline that a flight number belongs to, and nothing it is unsure of', () => {
    const cases: Array<[string, string, string | undefined]> = [
      // chosen airline, flight number, other airline
      ['Delta Air Lines', 'UA1234', 'United Airlines'],
      ['  delta  air lines ', 'AF3611', 'Air France'],
      ['Delta Air Lines', 'B6123', 'JetBlue'],
      ['Delta Air Lines', '4Y42A', 'Discover Airlines'],
      ['Delta Air Lines', 'DL1482', undefined],
      ['Hawaiian Airlines', 'AS204', undefined], // shares its code with Alaska Airlines
      ['Alaska Airlines', 'AS204', undefined],
      ['Delta Air Lines', 'ZZ9999', undefined], // not the code of a listed airline
      ['My Charter Co', 'UA1234', undefined], // could well fly under that code
      ['', 'UA1234', undefined],
      ['Delta Air Lines', 'DAL1482', undefined], // three-letter ICAO codes aren't on the list
      ['Delta Air Lines', 'UAL1234', undefined],
      ['Delta Air Lines', 'UA', undefined], // not a flight number yet
      ['Delta Air Lines', 'UA12345', undefined],
      ['Delta Air Lines', '1482', undefined],
      ['Delta Air Lines', '', undefined],
    ];
    for (const [airline, flightNumber, other] of cases) {
      expect(findOtherAirline(airline, flightNumber)?.name, `${airline}|${flightNumber}`).toBe(
        other,
      );
    }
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
      // A whole flight number typed behind the code
      ['DLDL1482', 'DL', 'DL', 'DL1482'],
      ['DLZZ9999', 'DL', 'DL', 'ZZ9999'],
      ['DLAF3611', 'DL', 'DL', 'AF3611'],
      ['DLDAL1482', 'DL', 'DL', 'DAL1482'],
      ['DLDL1482', '', 'DL', 'DL1482'], // checked before the guest leaves the field
      ['DLDL1482', 'DL', '', 'DL1482'],
      ['9W9W12', '9W', '9W', '9W12'],
      ['DLH430', 'DL', 'DL', 'DLH430'], // valid as it is, although "H430" would be too
      ['DLDL', 'DL', 'DL', 'DLDL'],
      ['DLDL14823', 'DL', 'DL', 'DLDL14823'], // still an error, for the guest to correct
    ];
    for (const [typed, previous, code, expected] of cases) {
      expect(applyAirlineCode(typed, previous, code), `${typed}|${previous}|${code}`).toBe(
        expected,
      );
    }
  });
});
