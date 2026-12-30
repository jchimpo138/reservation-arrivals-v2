import { LocalDateTimePipe } from './local-date-time-pipe';

describe('LocalDateTimePipe', () => {
  it("shows the viewer's own date and time, on a 12- or 24-hour clock", () => {
    const pipe = new LocalDateTimePipe();
    const atMs = new Date(2026, 11, 29, 21, 14, 50).getTime();
    expect(pipe.transform(atMs, 'en-US').replace(/\s/g, ' ')).toBe('Dec 29, 9:14 PM');
    expect(pipe.transform(atMs, 'de-DE')).toBe('Dec 29, 21:14');
  });
});
