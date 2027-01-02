import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { User } from 'firebase/auth';
import { formatLocalIsoDate, type InternationalTripDoc } from '../../../shared/flight-info.schema';
import { buildSeedTrips } from '../../../shared/trip-fixtures';
import { AuthService } from './auth-service';
import {
  TRIPS_DATA_SOURCE,
  type TripsDataSource,
  type TripsSnapshotPayload,
} from './trips-data-source';
import { TRIPS_LOAD_ERROR_MESSAGE, TripsService } from './trips-service';

describe('TripsService (real state machine)', () => {
  const localToday = formatLocalIsoDate();
  const sampleTrips = buildSeedTrips(localToday);

  function setup() {
    const userSignal = signal<User | null>(null);
    let snapshotNext: ((payload: TripsSnapshotPayload) => void) | null = null;
    let snapshotError: ((err: unknown) => void) | null = null;
    const unsubscribeSpy = vi.fn();
    let pauseForSignOut: () => () => void = () => () => undefined;
    const signOut = vi.fn<AuthService['signOut']>().mockResolvedValue(undefined);

    const dataSource: {
      subscribeActiveTrips: ReturnType<typeof vi.fn>;
      fetchActiveTripsFromServer: ReturnType<typeof vi.fn>;
      ensureReviewerTrips: ReturnType<typeof vi.fn>;
    } = {
      subscribeActiveTrips: vi.fn(
        (
          _uid: string,
          _today: string,
          onNext: (p: TripsSnapshotPayload) => void,
          onError: (e: unknown) => void,
        ) => {
          snapshotNext = onNext;
          snapshotError = onError;
          return unsubscribeSpy;
        },
      ),
      fetchActiveTripsFromServer: vi.fn<() => Promise<InternationalTripDoc[]>>(),
      ensureReviewerTrips: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        TripsService,
        {
          provide: AuthService,
          useValue: {
            user: userSignal.asReadonly(),
            signOut,
            registerBeforeSignOut: (pause: () => () => void) => {
              pauseForSignOut = pause;
              return () => undefined;
            },
          },
        },
        {
          provide: TRIPS_DATA_SOURCE,
          useValue: dataSource as TripsDataSource,
        },
      ],
    });

    const service = TestBed.inject(TripsService);
    return {
      service,
      userSignal,
      dataSource,
      unsubscribeSpy,
      signOut,
      emitSnapshot: (payload: TripsSnapshotPayload) => snapshotNext?.(payload),
      emitError: (err: unknown) => snapshotError?.(err),
      pauseForSignOut: () => pauseForSignOut(),
    };
  }

  it('shows retryable error (NEVER empty/no-trips) when Firestore is offline/blocked and recovers on retry', async () => {
    const { service, userSignal, dataSource, emitSnapshot } = setup();
    dataSource.fetchActiveTripsFromServer.mockRejectedValueOnce(new Error('client is offline'));

    userSignal.set({ uid: 'u-3trips' } as User);
    TestBed.tick();
    expect(service.status()).toBe('loading');

    // Simulate Firestore offline cached empty snapshot
    emitSnapshot({ trips: [], fromCache: true });
    await Promise.resolve();
    await Promise.resolve();

    expect(service.status()).toBe('error');
    expect(service.errorMessage()).toBe(TRIPS_LOAD_ERROR_MESSAGE);
    expect(dataSource.ensureReviewerTrips).not.toHaveBeenCalled();

    // Network recovers -> user clicks Try Again
    dataSource.fetchActiveTripsFromServer.mockResolvedValueOnce(sampleTrips);
    service.retry();
    emitSnapshot({ trips: sampleTrips, fromCache: false });
    expect(service.status()).toBe('ready');
    expect(service.trips().length).toBe(6);
  });

  it('signs out once the server no longer accepts the login, but not for any other failure', async () => {
    const { service, userSignal, dataSource, signOut, pauseForSignOut, ...emit } = setup();
    userSignal.set({ uid: 'u-cancelled-link' } as User);
    TestBed.tick();
    emit.emitError({ code: 'unavailable' });
    expect(service.status()).toBe('error');
    expect(signOut).not.toHaveBeenCalled();

    // The browser can't clear the saved login, which must not start the same thing over and over
    signOut.mockImplementation(async () => {
      pauseForSignOut()();
      throw new Error('storage is blocked');
    });
    service.retry();
    expect(dataSource.subscribeActiveTrips).toHaveBeenCalledTimes(2);
    emit.emitError({ code: 'permission-denied' });
    await Promise.resolve();
    expect(signOut).toHaveBeenCalledOnce();
    expect(service.status()).toBe('error');
    expect(dataSource.subscribeActiveTrips).toHaveBeenCalledTimes(2);

    // Someone without trips only finds out when asking for some
    signOut.mockResolvedValue(undefined);
    dataSource.ensureReviewerTrips.mockRejectedValueOnce({ code: 'functions/unauthenticated' });
    service.retry();
    emit.emitSnapshot({ trips: [], fromCache: false });
    await vi.waitFor(() => expect(signOut).toHaveBeenCalledTimes(2));
  });

  it('puts every trip in exactly one group', () => {
    const { service, userSignal, emitSnapshot } = setup();
    userSignal.set({ uid: 'u-groups' } as User);
    TestBed.tick();

    const declined = ['904295', '905104']; // One without a flight, and the confirmed one
    const trips = sampleTrips.map((trip) => ({
      ...trip,
      pickupDeclined: declined.includes(trip.legID),
    }));
    trips[3] = { ...trips[3], arrivalConfirmed: true };
    emitSnapshot({ trips, fromCache: false });

    const ids = (group: InternationalTripDoc[]) => group.map((trip) => trip.legID);
    expect(ids(service.actionNeededTrips())).toEqual(['904218', '906482', '907026']);
    expect(ids(service.confirmedTrips())).toEqual(['906317']);
    expect(ids(service.noPickupTrips())).toEqual(declined);
  });

  it('tears down pre-provisioning listener, re-reads from server on multi-tab race (provisioned:false), and restarts live listener', async () => {
    const { service, userSignal, dataSource, unsubscribeSpy, emitSnapshot } = setup();
    const callOrder: string[] = [];
    unsubscribeSpy.mockImplementation(() => callOrder.push('unsubscribe'));
    dataSource.ensureReviewerTrips.mockImplementation(async () => {
      callOrder.push('ensureReviewerTrips');
      return { provisioned: false };
    });
    dataSource.fetchActiveTripsFromServer.mockImplementation(async () => {
      callOrder.push('fetchFromServer');
      return sampleTrips;
    });

    userSignal.set({ uid: 'u-reviewer' } as User);
    TestBed.tick();

    emitSnapshot({ trips: [], fromCache: false });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(callOrder).toEqual(['unsubscribe', 'ensureReviewerTrips', 'fetchFromServer']);
    expect(dataSource.ensureReviewerTrips).toHaveBeenCalledWith(localToday);
    expect(dataSource.fetchActiveTripsFromServer).toHaveBeenCalledWith('u-reviewer', localToday);
    expect(dataSource.subscribeActiveTrips).toHaveBeenCalledTimes(2);
    expect(service.status()).toBe('ready');
    // Unconfirmed trips by date, then the confirmed one
    expect(service.trips().map((t) => t.legID)).toEqual([
      '904218',
      '904295',
      '906317',
      '906482',
      '907026',
      '905104',
    ]);
  });

  it('shows retryable error if server re-check after ensureReviewerTrips fails offline', async () => {
    const { service, userSignal, dataSource, emitSnapshot } = setup();
    dataSource.ensureReviewerTrips.mockResolvedValueOnce({ provisioned: false });
    dataSource.fetchActiveTripsFromServer.mockRejectedValueOnce(new Error('unavailable'));

    userSignal.set({ uid: 'u-offline-post' } as User);
    TestBed.tick();

    emitSnapshot({ trips: [], fromCache: false });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(service.status()).toBe('error');
    expect(service.errorMessage()).toBe(TRIPS_LOAD_ERROR_MESSAGE);
  });

  it('transitions to empty without looping when restarted listener emits cached empty snapshots, and still reacts to newly added trips', async () => {
    const { service, userSignal, dataSource, emitSnapshot } = setup();
    dataSource.ensureReviewerTrips.mockResolvedValueOnce({ provisioned: false });
    dataSource.fetchActiveTripsFromServer.mockResolvedValueOnce([]);

    userSignal.set({ uid: 'u-notrips' } as User);
    TestBed.tick();

    emitSnapshot({ trips: [], fromCache: false });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(service.status()).toBe('empty');
    expect(service.trips()).toEqual([]);
    expect(dataSource.fetchActiveTripsFromServer).toHaveBeenCalledTimes(1);
    expect(dataSource.subscribeActiveTrips).toHaveBeenCalledTimes(2);

    // Simulate restarted live listener emitting cached empty snapshots — MUST NOT re-query or restart
    emitSnapshot({ trips: [], fromCache: true });
    emitSnapshot({ trips: [], fromCache: true });
    await Promise.resolve();
    await Promise.resolve();

    expect(service.status()).toBe('empty');
    expect(dataSource.fetchActiveTripsFromServer).toHaveBeenCalledTimes(1);
    expect(dataSource.subscribeActiveTrips).toHaveBeenCalledTimes(2);

    // If a trip is later added on the server, the live listener still transitions to 'ready'
    emitSnapshot({ trips: [sampleTrips[0]], fromCache: false });
    expect(service.status()).toBe('ready');
    expect(service.trips().length).toBe(1);
  });

  it("drops one account's trips the moment another signs in, and ignores its late updates", () => {
    const { service, userSignal, emitSnapshot } = setup();
    userSignal.set({ uid: 'u-first' } as User);
    TestBed.tick();
    emitSnapshot({ trips: sampleTrips, fromCache: false });
    expect(service.trips().length).toBe(6);

    // Before any effect has had the chance to run
    userSignal.set({ uid: 'u-second' } as User);
    expect(service.trips()).toEqual([]);
    expect(service.status()).toBe('loading');
    emitSnapshot({ trips: sampleTrips, fromCache: false });
    expect(service.trips()).toEqual([]);
  });

  it('starts over when the same guest opens a link to another of their trips', () => {
    const { service, userSignal, dataSource, unsubscribeSpy, emitSnapshot } = setup();
    userSignal.set({ uid: 'u-two-links' } as User);
    TestBed.tick();
    emitSnapshot({ trips: [sampleTrips[0]], fromCache: false });
    expect(service.status()).toBe('ready');

    userSignal.set({ uid: 'u-two-links' } as User);
    expect(service.status()).toBe('loading'); // Or the page of the new trip would find it missing
    TestBed.tick();
    expect(unsubscribeSpy).toHaveBeenCalledOnce();
    expect(dataSource.subscribeActiveTrips).toHaveBeenCalledTimes(2);
    emitSnapshot({ trips: [sampleTrips[1]], fromCache: false });
    expect(service.trips().map(({ legID }) => legID)).toEqual([sampleTrips[1].legID]);
  });

  it('carries on with live updates when signing out fails', () => {
    const { service, userSignal, dataSource, unsubscribeSpy, emitSnapshot, pauseForSignOut } =
      setup();
    userSignal.set({ uid: 'u-1' } as User);
    TestBed.tick();
    emitSnapshot({ trips: sampleTrips, fromCache: false });

    const resume = pauseForSignOut();
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
    expect(service.trips().length).toBe(6);

    resume();
    expect(dataSource.subscribeActiveTrips).toHaveBeenCalledTimes(2);
    emitSnapshot({ trips: [sampleTrips[0]], fromCache: false });
    expect(service.trips().length).toBe(1);
  });

  it('stays stopped if the account is gone by then, or if there were no live updates', async () => {
    const { userSignal, dataSource, emitSnapshot, pauseForSignOut } = setup();
    userSignal.set({ uid: 'u-1' } as User);
    TestBed.tick();
    const resumeFirst = pauseForSignOut();
    userSignal.set({ uid: 'u-2' } as User);
    resumeFirst();
    expect(dataSource.subscribeActiveTrips).toHaveBeenCalledTimes(1);

    // Checking with the server stops the listener, and starts it again itself when done
    TestBed.tick();
    dataSource.fetchActiveTripsFromServer.mockResolvedValueOnce(sampleTrips);
    emitSnapshot({ trips: [], fromCache: true });
    pauseForSignOut()();
    expect(dataSource.subscribeActiveTrips).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    await Promise.resolve();
    expect(dataSource.subscribeActiveTrips).toHaveBeenCalledTimes(3);
  });

  it('does not retry-loop on ensureReviewerTrips failure and unsubscribes cleanly on sign-out', async () => {
    const { service, userSignal, dataSource, unsubscribeSpy, emitSnapshot } = setup();
    dataSource.ensureReviewerTrips.mockRejectedValueOnce(new Error('network error'));

    userSignal.set({ uid: 'u-err' } as User);
    TestBed.tick();

    emitSnapshot({ trips: [], fromCache: false });
    await Promise.resolve();
    await Promise.resolve();

    expect(service.status()).toBe('error');
    expect(dataSource.ensureReviewerTrips).toHaveBeenCalledTimes(1);

    // Subsequent empty snapshot while in error state must NOT trigger another RPC
    emitSnapshot({ trips: [], fromCache: false });
    await Promise.resolve();
    expect(dataSource.ensureReviewerTrips).toHaveBeenCalledTimes(1);

    // Sign out tears down subscription and resets state
    userSignal.set(null);
    TestBed.tick();
    expect(unsubscribeSpy).toHaveBeenCalled();
    expect(service.status()).toBe('idle');
    expect(service.trips()).toEqual([]);
  });
});
