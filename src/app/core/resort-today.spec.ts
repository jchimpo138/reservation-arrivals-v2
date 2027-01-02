import { RESORTS } from '../../../shared/resorts';
import { getResortToday } from './resort-today';

describe('getResortToday', () => {
  const at = (iso: string) => Date.parse(iso);

  it('is the date at the resort, which can differ from one resort to the next', () => {
    const nowMs = at('2027-01-08T18:00:00.000Z');
    expect(getResortToday('Villa Del Palmar Cabo', nowMs)).toBe('2027-01-08');
    expect(getResortToday('Anantara Vacation Club at Avani Seminyak Bali', nowMs)).toBe(
      '2027-01-09',
    );
  });

  it('changes at midnight there', () => {
    const cancun = 'Wyndham Grand Cancun';
    expect(getResortToday(cancun, at('2027-01-09T04:59:59.000Z'))).toBe('2027-01-08');
    expect(getResortToday(cancun, at('2027-01-09T05:00:00.000Z'))).toBe('2027-01-09');
  });

  it('is never before the earliest date the server accepts, and the same for an unknown resort', () => {
    for (const hour of ['00', '06', '11', '12', '18', '23']) {
      const nowMs = at(`2027-01-09T${hour}:30:00.000Z`);
      const earliest = getResortToday('Some Other Resort', nowMs);
      expect(earliest).toBe(Number(hour) < 12 ? '2027-01-08' : '2027-01-09');
      for (const { name } of RESORTS) {
        expect(getResortToday(name, nowMs) >= earliest, `${name} at ${hour}:30`).toBe(true);
      }
    }
    expect(getResortToday(undefined, at('2027-01-09T00:30:00.000Z'))).toBe('2027-01-08');
  });
});
