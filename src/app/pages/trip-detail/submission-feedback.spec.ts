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

  it('passes on the reason when the request itself was refused or lost', () => {
    const message = 'Reason';
    const headings = (['unauthenticated', 'permission_denied', 'transport_error'] as const).map(
      (kind) => describeSubmission({ kind, message }, payload, false),
    );
    expect(headings).toEqual([
      { tone: 'danger', heading: 'Sign-in required', message },
      { tone: 'danger', heading: 'Reservation unavailable', message },
      { tone: 'warning', heading: 'Connection interrupted', message },
    ]);
  });
});
