import { buildSeedTrips } from '../../../shared/trip-fixtures';
import { getTripCardStatusView, isPendingLockStale } from './trip-status';

describe('trip-status badge & staleness derivation', () => {
  const localToday = '2026-12-27';
  const baseNowMs = Date.parse('2026-12-27T18:00:00.000Z');
  const [trip1, trip2, trip3] = buildSeedTrips(localToday, '2026-12-27T12:00:00.000Z');

  it('shows Action Needed + 7-day urgency chip on Trip 1 (+7d) and omits urgency chip on Trip 2 (+21d)', () => {
    const view1 = getTripCardStatusView(trip1, baseNowMs, localToday);
    expect(view1.primaryBadge).toEqual({
      label: 'Action Needed — Flight Info Required',
      tone: 'action',
    });
    expect(view1.showUrgencyChip).toBe(true);
    expect(view1.showPersistentUncertaintyPill).toBe(false);

    const view2 = getTripCardStatusView(trip2, baseNowMs, localToday);
    expect(view2.showUrgencyChip).toBe(false);
  });

  it('shows the urgency chip from seven days before check-in up to the day itself', () => {
    const showsChip = (arrivalDate: string) =>
      getTripCardStatusView({ ...trip1, arrivalDate }, baseNowMs, localToday).showUrgencyChip;
    expect(showsChip('2027-01-04')).toBe(false);
    expect(showsChip('2027-01-03')).toBe(true);
    expect(showsChip(localToday)).toBe(true);
    expect(showsChip('2026-12-26')).toBe(false); // Check-in has passed
  });

  it('automatically flips pending badge from Submitting… (<45s) to amber Sent but Not Confirmed (>=45s)', () => {
    const startedIso = new Date(baseNowMs).toISOString();
    const pendingTrip = {
      ...trip1,
      submissionStatus: 'pending' as const,
      pendingStartedAt: startedIso,
    };

    const freshView = getTripCardStatusView(pendingTrip, baseNowMs + 44_999, localToday);
    expect(freshView.primaryBadge).toEqual({ label: 'Submitting…', tone: 'pending' });
    expect(isPendingLockStale(pendingTrip, baseNowMs + 44_999)).toBe(false);

    const staleView = getTripCardStatusView(pendingTrip, baseNowMs + 45_000, localToday);
    expect(staleView.primaryBadge).toEqual({
      label: 'Sent but Not Confirmed',
      tone: 'warning',
    });
    expect(staleView.isStalePending).toBe(true);
  });

  it('keeps persistent uncertainty pill visible on failed retries after a prior timeout', () => {
    const failedAfterTimeout = {
      ...trip2,
      submissionStatus: 'failed' as const,
      hasUncertainPriorAttempt: true,
    };
    const view = getTripCardStatusView(failedAfterTimeout, baseNowMs, localToday);
    expect(view.primaryBadge).toEqual({
      label: 'Submission Failed — Action Needed',
      tone: 'danger',
    });
    expect(view.showPersistentUncertaintyPill).toBe(true);
  });

  it('asks to send again only when that is what the guest should do', () => {
    const asks = (changes: Partial<typeof trip2>) =>
      getTripCardStatusView({ ...trip2, ...changes }, baseNowMs, localToday)
        .showPersistentUncertaintyPill;
    const sentAt = (ago: number) => ({
      submissionStatus: 'pending' as const,
      pendingStartedAt: new Date(baseNowMs - ago).toISOString(),
    });
    const uncertain = { hasUncertainPriorAttempt: true, submissionStatus: 'uncertain_timeout' as const };
    expect(asks(uncertain)).toBe(true);
    expect(asks({ ...uncertain, ...sentAt(5_000) })).toBe(false); // Being sent again right now
    expect(asks(sentAt(50_000))).toBe(true); // Never got an answer at all
    expect(asks({ ...uncertain, pickupDeclined: true })).toBe(false);
  });

  it('asks nothing of a guest who needs no pickup, whether or not a flight was confirmed', () => {
    for (const trip of [trip1, trip3]) {
      const view = getTripCardStatusView({ ...trip, pickupDeclined: true }, baseNowMs, localToday);
      expect(view.primaryBadge).toEqual({ label: 'No Pickup Needed', tone: 'confirmed' });
      expect(view.showUrgencyChip).toBe(false);
      expect(view.secondaryChip).toBeNull();
    }
  });

  it('keeps Group 2 Flight Confirmed green badge while showing secondary edit chips', () => {
    const confirmedClean = getTripCardStatusView(trip3, baseNowMs, localToday);
    expect(confirmedClean.primaryBadge).toEqual({ label: 'Flight Confirmed', tone: 'confirmed' });
    expect(confirmedClean.secondaryChip).toBeNull();

    const confirmedWithFailedEditDraft = {
      ...trip3,
      submissionStatus: 'submitted' as const,
      lastAttemptedFlightDetails: {
        airline: 'United',
        flightNumber: 'ZZ422',
        arrivalDate: trip3.arrivalDate,
        arrivalTime: '18:00',
        numOfGuests: 4,
      },
    };
    const draftView = getTripCardStatusView(confirmedWithFailedEditDraft, baseNowMs, localToday);
    expect(draftView.primaryBadge).toEqual({ label: 'Flight Confirmed', tone: 'confirmed' });
    expect(draftView.secondaryChip).toEqual({
      label: 'Change Not Confirmed',
      tone: 'warning',
    });

    const confirmedWithActiveEdit = {
      ...trip3,
      submissionStatus: 'pending' as const,
      pendingStartedAt: new Date(baseNowMs - 10_000).toISOString(),
    };
    const activeEditView = getTripCardStatusView(confirmedWithActiveEdit, baseNowMs, localToday);
    expect(activeEditView.primaryBadge.label).toBe('Flight Confirmed');
    expect(activeEditView.secondaryChip).toEqual({
      label: 'Sending Change…',
      tone: 'pending',
    });
  });
});
