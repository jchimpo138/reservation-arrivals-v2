import {
  filterReservations,
  NO_FILTERS,
  type ReservationFilters,
} from '../../../../shared/admin-filters';
import type { Reservation } from '../../../../shared/flight-info.schema';
import { DEFAULT_SORT, sortReservations, type ReservationSort } from './reservation-list';

describe('reservation list', () => {
  function reservation(legID: string, overrides: Partial<Reservation> = {}): Reservation {
    return {
      name: 'Ana Test',
      resID: 551056,
      legID,
      confirmationNumber: 'INTL-829-8841',
      resortName: 'Beach Resort',
      checkInDate: '2027-01-10',
      checkOutDate: '2027-01-15',
      numOfGuests: 2,
      status: 'needs-info',
      hasUnconfirmedDetails: false,
      canCreateMagicLink: false,
      hasMagicLink: false,
      account: 'active',
      flight: null,
      ...overrides,
    };
  }
  const flight = (arrivalDate: string, arrivalTime: string) => ({
    status: 'confirmed' as const,
    flight: { flightNumber: 'TA1', arrivalDate, arrivalTime, createdAtMs: null, updatedAtMs: null },
  });
  const legs = (list: readonly Reservation[]) => list.map(({ legID }) => legID);

  describe('filters', () => {
    const list = [
      reservation('904218'),
      reservation('904295', { name: 'Joaquín Barragán', resID: 691305, status: 'no-pickup' }),
      reservation('905104', {
        name: 'Ben Test',
        resID: 700001,
        confirmationNumber: 'INTL-237-4688',
        resortName: 'City Resort',
        status: 'confirmed',
        hasUnconfirmedDetails: true,
      }),
      reservation('905200', { status: 'past', resID: 700002, resortName: 'City Resort' }),
    ];
    const find = (filters: Partial<ReservationFilters>) =>
      legs(filterReservations(list, { ...NO_FILTERS, ...filters }));

    it('shows everything without filters', () => {
      expect(find({})).toHaveLength(4);
      expect(find({ search: '   ' })).toHaveLength(4);
    });

    it('searches names and every number, whatever the case, accents and word order', () => {
      expect(find({ search: 'joaquin' })).toEqual(['904295']);
      expect(find({ search: ' TEST  ben ' })).toEqual(['905104']);
      expect(find({ search: '551056' })).toEqual(['904218']);
      expect(find({ search: '9042' })).toEqual(['904218', '904295']);
      expect(find({ search: 'intl-237' })).toEqual(['905104']);
      expect(find({ search: 'ana 905104' })).toEqual([]);
      expect(find({ search: 'city' })).toEqual([]); // Has its own filter
    });

    it('filters by resort and status, alone and together', () => {
      expect(find({ resortName: 'City Resort' })).toEqual(['905104', '905200']);
      expect(find({ kind: 'needs-info' })).toEqual(['904218']);
      expect(find({ kind: 'confirmed' })).toEqual(['905104']);
      expect(find({ kind: 'no-pickup' })).toEqual(['904295']);
      expect(find({ kind: 'past' })).toEqual(['905200']);
      expect(find({ kind: 'unconfirmed' })).toEqual(['905104']);
      expect(find({ resortName: 'City Resort', kind: 'past', search: 'ana' })).toEqual(['905200']);
      expect(find({ resortName: 'Beach Resort', kind: 'past' })).toEqual([]);
    });
  });

  describe('sorting', () => {
    const list = [
      reservation('1', { status: 'past', checkInDate: '2026-01-01', name: 'Zoe Test' }),
      reservation('2', { ...flight('2027-01-12', '09:00'), numOfGuests: 10 }),
      reservation('3', { checkInDate: '2027-02-01', name: 'Émile Test' }),
      reservation('4', { ...flight('2027-01-12', '21:00'), resortName: 'Alpine Resort' }),
      reservation('5', { resID: 551055 }),
      reservation('6', { status: 'no-pickup', name: 'Fay Test', numOfGuests: 1 }),
    ];
    const order = (column: ReservationSort['column'], descending = false) =>
      legs(sortReservations(list, { column, descending })).join('');

    it('starts with those who need to do something, soonest check-in first', () => {
      expect(legs(sortReservations(list, DEFAULT_SORT)).join('')).toBe('532461');
    });

    it('sorts by any column, both ways', () => {
      expect(order('name')).toBe('245361'); // É goes with E
      expect(order('name', true)[0]).toBe('1');
      expect(order('resID')[0]).toBe('5');
      expect(order('legID')).toBe('123456');
      expect(order('legID', true)).toBe('654321');
      expect(order('resortName')[0]).toBe('4');
      expect(order('checkInDate')[0]).toBe('1');
      expect(order('checkInDate', true)[0]).toBe('3');
      expect(order('numOfGuests')[0]).toBe('6');
      expect(order('numOfGuests', true)[0]).toBe('2'); // As numbers: 10 is more than 2
      expect(order('status', true)[0]).toBe('1');
    });

    it('sorts flights by landing time and keeps those without one at the end', () => {
      expect(order('flight').slice(0, 2)).toBe('24');
      expect(order('flight', true).slice(0, 2)).toBe('42');
    });

    it('leaves the list it was given alone', () => {
      order('name', true);
      expect(legs(list).join('')).toBe('123456');
    });
  });
});
