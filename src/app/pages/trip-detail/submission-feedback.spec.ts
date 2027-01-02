import type { SubmitFlightInfoOutcome } from '../../../../shared/flight-info.schema';
import type { FlightSubmissionCallResult } from '../../core/flight-submission-service';
import { describeSubmission } from './submission-feedback';

describe('describeSubmission', () => {
  it('passes on the reason when the request itself was refused', () => {
    const message = 'Reason';
    const headings = (['unauthenticated', 'permission_denied'] as const).map((kind) =>
      describeSubmission({ kind, message }, false),
    );
    expect(headings).toEqual([
      { tone: 'danger', heading: 'Sign-in required', message },
      { tone: 'danger', heading: 'Reservation unavailable', message },
    ]);
  });

  it('never leaves it to the guest to find out whether they have to send again', () => {
    const outcomes: SubmitFlightInfoOutcome[] = [
      'submitted_not_recorded',
      'upstream_auth_error',
      'upstream_error',
      'uncertain_timeout',
      'already_in_progress',
      'too_many_sends',
      'superseded',
    ];
    const results: FlightSubmissionCallResult[] = [
      { kind: 'transport_error' },
      { kind: 'offline' },
      ...outcomes.map((outcome) => ({ kind: 'outcome' as const, outcome })),
    ];
    const described = results.map((result) => describeSubmission(result, false));
    for (const { message, offersSendAgain } of described) {
      expect(message).not.toMatch(/if needed|may or may not/i);
      // "Saved" sounds as if the resort had the details
      expect(message).not.toMatch(/saved|draft/i);
      // The button is only called "Send Again" when the message says so, and the other way around
      expect(message.includes('Send Again')).toBe(offersSendAgain === true);
    }
    expect(described.filter(({ offersSendAgain }) => offersSendAgain)).toHaveLength(7);
  });

  it('says that the details arrived when only our own record of it is missing', () => {
    const { heading, message } = describeSubmission(
      { kind: 'outcome', outcome: 'submitted_not_recorded' },
      true,
    );
    expect(heading).toBe('Received, but not confirmed yet');
    expect(message).toContain('The resort received your flight details');
    expect(message).toContain('wait a minute, then choose Send Again');
    expect(message).not.toMatch(/connection/i);
  });

  it('says that nothing was sent when the guest is offline', () => {
    const { heading, message } = describeSubmission({ kind: 'offline' }, false);
    expect(heading).toBe("You're offline");
    expect(message).toContain('Nothing was sent to the resort');
    expect(message).toContain('still filled in below');
  });

  it('says when a trip that reached the limit can send again, and never a minute too early', () => {
    const messageFor = (retryAt: Date) =>
      describeSubmission(
        { kind: 'outcome', outcome: 'too_many_sends', retryAtMs: retryAt.getTime() },
        false,
      ).message;
    const timeOf = (date: Date) => date.toLocaleTimeString(undefined, { timeStyle: 'short' });
    const [at1540, at1541] = [40, 41].map((minute) => new Date(2026, 11, 30, 15, minute));

    expect(messageFor(at1540)).toContain(`wait until ${timeOf(at1540)}, then choose Send Again`);
    expect(messageFor(new Date(2026, 11, 30, 15, 40, 1))).toContain(
      `wait until ${timeOf(at1541)},`,
    );
    expect(messageFor(at1540)).toContain('nothing was sent this time');
  });
});
