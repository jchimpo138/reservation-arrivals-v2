interface Resort {
  /** Used in the address of the resort's arrivals page. */
  readonly id: string;
  readonly name: string;
  readonly destination: string;
  readonly developer: string;
  readonly address: string;
  readonly arrivalAirport: string;
  readonly timeZone: string;
}

/** Every resort that guests can stay at, by name. Each has its own arrivals page. */
export const RESORTS = [
  {
    id: 'anantara-seminyak-bali',
    name: 'Anantara Vacation Club at Avani Seminyak Bali',
    destination: 'Bali, Indonesia',
    developer: 'Anantara Vacation Club',
    address: 'Jl. Drupadi No. 28, Seminyak, Kuta, Bali, Indonesia 80361',
    arrivalAirport: 'Ngurah Rai International Airport (DPS)',
    timeZone: 'Asia/Makassar',
  },
  {
    id: 'grand-sirenis-punta-cana',
    name: 'Grand Sirenis Punta Cana Resort',
    destination: 'Punta Cana, DR',
    developer: 'Sirenis Hotels & Resorts',
    address: 'Carretera Uvero Alto, Punta Cana, La Altagracia, Dominican Republic 23000',
    arrivalAirport: 'Punta Cana International Airport (PUJ)',
    timeZone: 'America/Santo_Domingo',
  },
  {
    id: 'ramada-costa-del-sol',
    name: 'Ramada Hotel & Suites by Wyndham Costa del Sol',
    destination: 'Mijas, Spain',
    developer: 'Club La Costa',
    address: 'Carretera de Cádiz, Km 206, Mijas Costa, Málaga, Spain 29649',
    arrivalAirport: 'Málaga-Costa del Sol Airport (AGP)',
    timeZone: 'Europe/Madrid',
  },
  {
    id: 'tryp-dubai',
    name: 'TRYP by Wyndham Dubai',
    destination: 'Dubai, UAE',
    developer: 'The First Group',
    address: 'Al Saef 1 Street, Barsha Heights, Dubai, United Arab Emirates',
    arrivalAirport: 'Dubai International Airport (DXB)',
    timeZone: 'Asia/Dubai',
  },
  {
    id: 'villa-del-palmar-cabo',
    name: 'Villa Del Palmar Cabo',
    destination: 'Cabo San Lucas, MX',
    developer: 'Villa Group',
    address:
      'Camino Viejo a San Jose Km .6, Tourist Corridor, El Medano, Cabo San Lucas, B.C.S., Mexico 23450',
    arrivalAirport: 'Los Cabos International Airport (SJD)',
    timeZone: 'America/Mazatlan',
  },
  {
    id: 'wyndham-grand-cancun',
    name: 'Wyndham Grand Cancun',
    destination: 'Cancún, MX',
    developer: 'Wyndham',
    address: 'Blvd. Kukulcan Km 16.5, Zona Hotelera, Cancún, Q.R., Mexico 77500',
    arrivalAirport: 'Cancún International Airport (CUN)',
    timeZone: 'America/Cancun',
  },
] as const satisfies readonly Resort[];

export type ResortId = (typeof RESORTS)[number]['id'];
