import { LocalTimePipe } from './local-time-pipe';

describe('LocalTimePipe', () => {
  const pipe = new LocalTimePipe();
  // Browsers put a narrow no-break space before AM/PM
  const show = (time: string, locale: string) => pipe.transform(time, locale).replace(/\s/g, ' ');

  it("follows the visitor's 12-hour or 24-hour convention", () => {
    expect(show('14:35', 'en-US')).toBe('2:35 PM');
    expect(show('00:05', 'en-US')).toBe('12:05 AM');
    expect(show('14:35', 'en-GB')).toBe('14:35');
    expect(show('09:05', 'es-ES')).toBe('9:05');
  });

  it('returns anything that is not a time unchanged', () => {
    expect(pipe.transform('')).toBe('');
    expect(pipe.transform('later')).toBe('later');
  });
});
