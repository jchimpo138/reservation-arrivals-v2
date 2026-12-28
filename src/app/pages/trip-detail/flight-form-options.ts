/**
 * Suggested airlines and their flight number prefixes (IATA codes): the main carriers to the demo
 * trips' destinations. Guests can type any other name.
 */
export const AIRLINES: ReadonlyArray<{ readonly name: string; readonly code: string }> = [
  { name: 'Aer Lingus', code: 'EI' },
  { name: 'Aerolineas Argentinas', code: 'AR' },
  { name: 'Aeromexico', code: 'AM' },
  { name: 'Air Canada', code: 'AC' },
  { name: 'Air Caraibes', code: 'TX' },
  { name: 'Air Europa', code: 'UX' },
  { name: 'Air France', code: 'AF' },
  { name: 'Air India', code: 'AI' },
  { name: 'Air New Zealand', code: 'NZ' },
  { name: 'Air Transat', code: 'TS' },
  { name: 'AirAsia', code: 'AK' },
  { name: 'Alaska Airlines', code: 'AS' },
  { name: 'All Nippon Airways', code: 'NH' },
  { name: 'American Airlines', code: 'AA' },
  { name: 'Arajet', code: 'DM' },
  { name: 'Austrian Airlines', code: 'OS' },
  { name: 'Avianca', code: 'AV' },
  { name: 'Azul', code: 'AD' },
  { name: 'Breeze Airways', code: 'MX' },
  { name: 'British Airways', code: 'BA' },
  { name: 'Brussels Airlines', code: 'SN' },
  { name: 'Caribbean Airlines', code: 'BW' },
  { name: 'Cathay Pacific', code: 'CX' },
  { name: 'Cayman Airways', code: 'KX' },
  { name: 'China Airlines', code: 'CI' },
  { name: 'China Southern Airlines', code: 'CZ' },
  { name: 'Condor', code: 'DE' },
  { name: 'Copa Airlines', code: 'CM' },
  { name: 'Delta Air Lines', code: 'DL' },
  { name: 'Discover Airlines', code: '4Y' },
  { name: 'easyJet', code: 'U2' },
  { name: 'Edelweiss Air', code: 'WK' },
  { name: 'Emirates', code: 'EK' },
  { name: 'Etihad Airways', code: 'EY' },
  { name: 'Eurowings', code: 'EW' },
  { name: 'EVA Air', code: 'BR' },
  { name: 'Finnair', code: 'AY' },
  { name: 'Flair Airlines', code: 'F8' },
  { name: 'flydubai', code: 'FZ' },
  { name: 'Frontier Airlines', code: 'F9' },
  { name: 'Garuda Indonesia', code: 'GA' },
  { name: 'GOL', code: 'G3' },
  { name: 'Hawaiian Airlines', code: 'AS' }, // Flies under Alaska's code since April 2026
  { name: 'Iberia', code: 'IB' },
  { name: 'Iberojet', code: 'E9' },
  { name: 'IndiGo', code: '6E' },
  { name: 'interCaribbean Airways', code: 'JY' },
  { name: 'Japan Airlines', code: 'JL' },
  { name: 'Jet2', code: 'LS' },
  { name: 'JetBlue', code: 'B6' },
  { name: 'JetSMART', code: 'JA' },
  { name: 'Jetstar', code: 'JQ' },
  { name: 'KLM', code: 'KL' },
  { name: 'Korean Air', code: 'KE' },
  { name: 'LATAM Airlines', code: 'LA' },
  { name: 'LOT Polish Airlines', code: 'LO' },
  { name: 'Lufthansa', code: 'LH' },
  { name: 'Malaysia Airlines', code: 'MH' },
  { name: 'Neos', code: 'NO' },
  { name: 'Norwegian', code: 'DY' },
  { name: 'Philippine Airlines', code: 'PR' },
  { name: 'Porter Airlines', code: 'PD' },
  { name: 'Qantas', code: 'QF' },
  { name: 'Qatar Airways', code: 'QR' },
  { name: 'Royal Air Maroc', code: 'AT' },
  { name: 'Ryanair', code: 'FR' },
  { name: 'Saudia', code: 'SV' },
  { name: 'Scandinavian Airlines', code: 'SK' },
  { name: 'Scoot', code: 'TR' },
  { name: 'Singapore Airlines', code: 'SQ' },
  { name: 'SKY Airline', code: 'H2' },
  { name: 'Southwest Airlines', code: 'WN' },
  { name: 'Sun Country Airlines', code: 'SY' },
  { name: 'SWISS', code: 'LX' },
  { name: 'TAP Air Portugal', code: 'TP' },
  { name: 'Thai Airways', code: 'TG' },
  { name: 'Transavia', code: 'HV' },
  { name: 'TUI Airways', code: 'BY' },
  { name: 'Turkish Airlines', code: 'TK' },
  { name: 'United Airlines', code: 'UA' },
  { name: 'Vietnam Airlines', code: 'VN' },
  { name: 'Virgin Atlantic', code: 'VS' },
  { name: 'Virgin Australia', code: 'VA' },
  { name: 'Viva', code: 'VB' },
  { name: 'Volaris', code: 'Y4' },
  { name: 'Vueling', code: 'VY' },
  { name: 'WestJet', code: 'WS' },
  { name: 'Wingo', code: 'P5' },
  { name: 'Wizz Air', code: 'W6' },
  { name: 'World2Fly', code: '2W' },
];

export const COMMON_COMMENTS: readonly string[] = [
  'Child car seat needed',
  'Traveling with a stroller',
  'Wheelchair assistance needed',
  'Extra or oversized luggage',
];

/** Ignores case, accents and extra spaces, so "aeroméxico" finds "Aeromexico". */
function toComparableName(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** The flight number prefix of a listed airline, or `''` for any other name. */
export function findAirlineCode(airlineName: string): string {
  const wanted = toComparableName(airlineName);
  return AIRLINES.find(({ name }) => toComparableName(name) === wanted)?.code ?? '';
}

/**
 * Puts the airline's code in front of the flight number. Replaces `previousCode`, the code this
 * function added earlier, but never a code the guest typed, such as a codeshare partner's.
 */
export function applyAirlineCode(flightNumber: string, previousCode: string, code: string): string {
  const hasPrevious = previousCode !== '' && flightNumber.startsWith(previousCode);
  const number = hasPrevious ? flightNumber.slice(previousCode.length) : flightNumber;
  const isNumberOnly = hasPrevious ? /^(\d+[A-Z]?)?$/.test(number) : /^\d*$/.test(number);
  if (!isNumberOnly) {
    return flightNumber;
  }
  // For an unlisted airline, remove only a code that is standing on its own
  return code || number === '' ? code + number : flightNumber;
}

/** Adds the phrase as a sentence at the end, or takes it out if it is already there. */
export function toggleComment(comments: string, phrase: string): string {
  const start = comments.indexOf(phrase);
  if (start !== -1) {
    const before = comments.slice(0, start).trimEnd();
    const after = comments
      .slice(start + phrase.length)
      .replace(/^\./, '')
      .trimStart();
    return before && after ? `${before} ${after}` : before + after;
  }

  const existing = comments.trimEnd();
  if (!existing) {
    return `${phrase}.`;
  }
  return `${existing}${/[.!?]$/.test(existing) ? '' : '.'} ${phrase}.`;
}
