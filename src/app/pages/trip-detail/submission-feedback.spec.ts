import type { SubmitFlightInfoOutcome } from '../../../../shared/flight-info.schema';
import type { FlightSubmissionCallResult } from '../../core/flight-submission-service';
import { describeSubmission } from './submission-feedback';

describe('describeSubmission', () => {
  const payload = {
    airline: 'Delta Air Lines',
    flightNumber: 'DL1482',
    arrivalDate: '2027-01-03',
    arrivalTime: '14:35',
    numOfGuests: 2,
  };

  it('gives a receipt only for details the resort has confirmed', () => {
    const submitted = describeSubmission(
      { kind: 'outcome', outcome: 'submitted', mode: 'live' },
      payload,
      false,
    );
    expect(submitted).toMatchObject({ tone: 'success', receipt: payload, isDryRun: false });

    const uncertain = describeSubmission(
      { kind: 'outcome', outcome: 'uncertain_timeout', mode: 'dry_run' },
      payload,
      false,
    );
    expect(uncertain.receipt).toBeUndefined();
  });

  it('passes on the reason when the request itself was refused', () => {
    const message = 'Reason';
    const headings = (['unauthenticated', 'permission_denied'] as const).map(
      (kind) => describeSubmission({ kind, message }, payload, false),
    );
    expect(headings).toEqual([
      { tone: 'danger', heading: 'Sign-in required', message },
      { tone: 'danger', heading: 'Reservation unavailable', message },
    ]);
  });

  it('never leaves it to the guest to find out whether they have to send again', () => {
    const outcomes: SubmitFlightInfoOutcome[] = [
      'upstream_auth_error',
      'upstream_error',
      'uncertain_timeout',
      'already_in_progress',
      'superseded',
    ];
    const results: FlightSubmissionCallResult[] = [
      { kind: 'transport_error' },
      ...outcomes.map((outcome) => ({ kind: 'outcome' as const, outcome })),
    ];
    const described = results.map((result) => describeSubmission(result, payload, false));
    for (const { message, offersSendAgain } of described) {
      expect(message).not.toMatch(/if needed|may or may not/i);
      // "Saved" sounds as if the resort had the details
      expect(message).not.toMatch(/saved|draft/i);
      // The button is only called "Send Again" when the message says so, and the other way around
      expect(message.includes('Send Again')).toBe(offersSendAgain === true);
    }
    expect(described.filter(({ offersSendAgain }) => offersSendAgain)).toHaveLength(4);
  });
});
