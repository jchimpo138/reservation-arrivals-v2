import { ApplicationRef, computed, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  convertToParamMap,
  type Navigation,
  provideRouter,
  Router,
} from '@angular/router';
import type { User } from 'firebase/auth';
import { of } from 'rxjs';
import {
  addDaysToIsoDate,
  type FlightInfoPayload,
  type InternationalTripDoc,
} from '../../../../shared/flight-info.schema';
import { buildSeedTrips } from '../../../../shared/trip-fixtures';
import { AuthService } from '../../core/auth-service';
import {
  FlightSubmissionService,
  type FlightSubmissionCallResult,
} from '../../core/flight-submission-service';
import { PickupService } from '../../core/pickup-service';
import { OPEN_FLIGHT_FORM } from '../../core/open-flight-form';
import { PERSISTENT_UNCERTAINTY_MESSAGE } from '../../core/trip-status';
import {
  TRIPS_LOAD_ERROR_MESSAGE,
  type TripsLoadStatus,
  TripsService,
} from '../../core/trips-service';
import { WakeUpService } from '../../core/wake-up-service';
import { TripDetailPage } from './trip-detail-page';

describe('TripDetailPage', () => {
  const localToday = '2026-12-27';
  const seedTrips = buildSeedTrips(localToday);

  beforeEach(() => {
    // Neither exists in the test browser
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });

  function setup(options: {
    legID: string;
    status: TripsLoadStatus;
    trips?: InternationalTripDoc[];
    submitImpl?: (legID: string, payload: FlightInfoPayload) => Promise<FlightSubmissionCallResult>;
    /** Follows the "Edit Flight Info" link on My Flights. */
    fromEditLink?: boolean;
    now?: string;
    /** The date on the guest's device, which can differ from the one at the resort. */
    deviceToday?: string;
  }) {
    const status = signal<TripsLoadStatus>(options.status);
    const trips = signal<InternationalTripDoc[]>(options.trips ?? seedTrips);
    const errorMessage = signal<string | null>(
      options.status === 'error' ? TRIPS_LOAD_ERROR_MESSAGE : null,
    );
    const nowMs = signal<number>(Date.parse(options.now ?? '2026-12-27T18:00:00.000Z'));
    const user = signal<User | null>({ uid: 'account-a' } as User);
    const retry = vi.fn();
    const wake = vi.fn<WakeUpService['wake']>();
    const submitFlightInfo = vi.fn(
      options.submitImpl ??
        (async (): Promise<FlightSubmissionCallResult> => ({
          kind: 'outcome',
          outcome: 'submitted',
          mode: 'dry_run',
          flightConfirmationNumber: 'FLT-7K3M-9QXC',
        })),
    );

    TestBed.configureTestingModule({
      imports: [TripDetailPage],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ legID: options.legID })),
            snapshot: {
              paramMap: convertToParamMap({ legID: options.legID }),
            },
          },
        },
        {
          provide: TripsService,
          useValue: {
            status: status.asReadonly(),
            trips: trips.asReadonly(),
            errorMessage: errorMessage.asReadonly(),
            nowMs: nowMs.asReadonly(),
            localToday: computed(() => options.deviceToday ?? localToday),
            findTrip: (id: string) => trips().find((t) => t.legID === id),
            retry,
          },
        },
        {
          provide: AuthService,
          useValue: { user: user.asReadonly() },
        },
        {
          provide: FlightSubmissionService,
          useValue: { submitFlightInfo },
        },
        { provide: PickupService, useValue: { setDeclined: async () => 'saved' } },
        { provide: WakeUpService, useValue: { wake } },
      ],
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    if (options.fromEditLink) {
      const navigation = { extras: { info: OPEN_FLIGHT_FORM } } as unknown as Navigation;
      vi.spyOn(router, 'currentNavigation').mockReturnValue(navigation);
    }
    const fixture = TestBed.createComponent(TripDetailPage);
    /** Leaves the page, as the menu does, and opens the trip again. */
    const reopen = async () => {
      fixture.destroy();
      const reopened = TestBed.createComponent(TripDetailPage);
      await reopened.whenStable();
      return reopened.nativeElement as HTMLElement;
    };
    return {
      fixture,
      retry,
      navigateSpy,
      submitFlightInfo,
      trips,
      status,
      user,
      nowMs,
      reopen,
      wake,
    };
  }

  function findButton(el: HTMLElement, label: string): HTMLButtonElement | undefined {
    return [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
  }

  /** What the page says the resort has, or null when it shows no such box. */
  function shownFlight(el: HTMLElement): string | null {
    const box = el.querySelector('.flight-details');
    return box && (box.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  async function clickEdit(fixture: ComponentFixture<TripDetailPage>): Promise<void> {
    findButton(fixture.nativeElement, 'Edit Flight Details')!.click();
    await fixture.whenStable();
  }

  /** As the button does, or Enter in a field. */
  async function submitForm(fixture: ComponentFixture<TripDetailPage>): Promise<void> {
    fixture.nativeElement.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  /** Also confirms the review, which only opens when nothing is wrong with the form. */
  async function submitFlight(fixture: ComponentFixture<TripDetailPage>): Promise<void> {
    await submitForm(fixture);
    findButton(fixture.nativeElement, 'Confirm and Submit')?.click();
    await fixture.whenStable();
  }

  /** Each label and value in the review, or null while it is closed. */
  function shownReview(el: HTMLElement): string[][] | null {
    const dialog = el.querySelector('app-flight-review-dialog dialog[open]');
    const text = (part: Element | null) => part?.textContent?.trim() ?? '';
    return (
      dialog &&
      [...dialog.querySelectorAll('dl > div')].map((row) => [
        text(row.querySelector('dt')),
        text(row.querySelector('dd')),
      ])
    );
  }

  function setInput(el: HTMLElement, selector: string, value: string): void {
    const input = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
    expect(input).not.toBeNull();
    if (input) {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
  }

  it('pre-fills Create mode with scheduled arrivalDate (or today if delayed) and numInParty', async () => {
    const { fixture } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector<HTMLInputElement>('#field-arrival-date')?.value).toBe('2027-01-03');
    expect(el.querySelector('#field-num-guests')?.textContent).toBe('3');
    expect(el.querySelector<HTMLInputElement>('#field-airline')?.value).toBe('');

    // Delayed trip where the scheduled arrivalDate has passed starts at today instead
    TestBed.resetTestingModule();
    const delayedTrip: InternationalTripDoc = {
      ...seedTrips[0],
      arrivalDate: '2026-12-25',
      departureDate: '2026-12-29',
    };
    const delayed = setup({ legID: '904218', status: 'ready', trips: [delayedTrip] });
    await delayed.fixture.whenStable();
    expect(
      (delayed.fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        '#field-arrival-date',
      )?.value,
    ).toBe(localToday);
  });

  it('takes a flight that lands today at the resort from a device that is a day ahead', async () => {
    const { fixture, submitFlightInfo } = setup({
      legID: '904218',
      status: 'ready',
      now: '2027-01-03T16:00:00.000Z', // 9 in the morning in Cabo, and already January 4 in Tokyo
      deviceToday: '2027-01-04',
    });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const date = el.querySelector<HTMLInputElement>('#field-arrival-date')!;
    expect(date.value).toBe('2027-01-03'); // Check-in day, not the day after
    expect(date.min).toBe('2027-01-03');

    setInput(el, '#field-airline', 'All Nippon Airways');
    setInput(el, '#field-flight-number', 'NH180');
    setInput(el, '#field-arrival-time', '21:30');
    await fixture.whenStable();
    await submitFlight(fixture);
    expect(submitFlightInfo).toHaveBeenCalledTimes(1);
    expect(submitFlightInfo.mock.calls[0][1]).toMatchObject({ arrivalDate: '2027-01-03' });
  });

  it('refuses a day that is over at the resort from a device that is still on it', async () => {
    const { fixture, submitFlightInfo } = setup({
      legID: '904218',
      status: 'ready',
      now: '2027-01-04T08:00:00.000Z', // 1 in the morning in Cabo, and still January 3 in Honolulu
      deviceToday: '2027-01-03',
    });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const date = el.querySelector<HTMLInputElement>('#field-arrival-date')!;
    expect([date.value, date.min]).toEqual(['2027-01-04', '2027-01-04']);

    setInput(el, '#field-arrival-date', '2027-01-03');
    await submitFlight(fixture);
    expect(el.querySelector('#err-arrival-date')?.textContent?.trim()).toBe(
      'Arrival date cannot be earlier than Jan 4, 2027.',
    );
    expect(submitFlightInfo).not.toHaveBeenCalled();
  });

  it('pre-fills Edit mode from lastAttemptedFlightDetails and resets cleanly to confirmed details', async () => {
    const trip3WithDraft: InternationalTripDoc = {
      ...seedTrips[2],
      hasUncertainPriorAttempt: true,
      lastAttemptedFlightDetails: {
        airline: 'United Airlines',
        flightNumber: 'ZZ422',
        arrivalDate: seedTrips[2].arrivalDate,
        arrivalTime: '19:45',
        numOfGuests: 3,
        comments: 'Unsent draft note',
      },
    };
    const { fixture } = setup({
      legID: '905104',
      status: 'ready',
      trips: [seedTrips[0], seedTrips[1], trip3WithDraft],
    });
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain(PERSISTENT_UNCERTAINTY_MESSAGE);
    expect(el.querySelector<HTMLInputElement>('#field-airline')?.value).toBe('United Airlines');
    expect(el.querySelector<HTMLInputElement>('#field-flight-number')?.value).toBe('ZZ422');

    const resetBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reset to confirmed details'),
    );
    expect(resetBtn).toBeTruthy();
    resetBtn?.click();
    await fixture.whenStable();

    expect(el.querySelector<HTMLInputElement>('#field-airline')?.value).toBe('Delta Air Lines');
    expect(el.querySelector<HTMLInputElement>('#field-flight-number')?.value).toBe('DL1482');
    expect(el.querySelector('#field-num-guests')?.textContent).toBe('4');
  });

  it('validates client-side with aria-invalid, normalizes flightNumber, omits blank comments, and shows non-blocking soft warnings', async () => {
    const { fixture, submitFlightInfo } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;

    // Submit empty required fields -> blocked client-side with aria-invalid
    await submitFlight(fixture);
    expect(submitFlightInfo).not.toHaveBeenCalled();
    expect(el.querySelector<HTMLInputElement>('#field-airline')?.getAttribute('aria-invalid')).toBe(
      'true',
    );

    // Fill valid values that differ from scheduled arrivalDate and numInParty -> soft warnings shown, submit allowed!
    setInput(el, '#field-airline', '  Aeroméxico  ');
    setInput(el, '#field-flight-number', 'aa 100');
    setInput(el, '#field-arrival-date', '2027-01-04'); // scheduled is 2027-01-03
    setInput(el, '#field-arrival-time', '15:30');
    el.querySelector<HTMLButtonElement>('#guests-decrease')?.click(); // reservation party is 3
    setInput(el, '#field-comments', '   ');
    await fixture.whenStable();

    expect(el.querySelector('#warn-arrival-date')?.textContent).toContain(
      '(Jan 4, 2027) differs from your scheduled resort check-in date (Jan 3, 2027)',
    );
    expect(el.querySelector('#warn-num-guests')?.textContent).toContain('3 guest(s)');

    await submitFlight(fixture);

    expect(submitFlightInfo).toHaveBeenCalledTimes(1);
    const [calledLeg, calledPayload] = submitFlightInfo.mock.calls[0];
    expect(calledLeg).toBe('904218');
    expect(calledPayload).toEqual({
      airline: 'Aeroméxico',
      flightNumber: 'AA100',
      arrivalDate: '2027-01-04',
      arrivalTime: '15:30',
      numOfGuests: 2,
    });
    expect(Object.prototype.hasOwnProperty.call(calledPayload, 'comments')).toBe(false);
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('[data-testid="flight-confirmation"]')?.textContent).toContain(
      'Flight details confirmed',
    );
    expect(shownFlight(el)).toContain('Your Flight Details');
    expect(shownFlight(el)).toContain('Jan 4, 2027 at');
    expect(shownFlight(el)).toContain(
      `Los Cabos International Airport (SJD) to ${seedTrips[0].resortName}`,
    );
    expect(el.querySelector('.stay-dates')?.textContent).toContain('Jan 3, 2027 – Jan 7, 2027');
    expect(el.querySelector('.trip-meta')?.textContent).toContain(
      'Los Cabos International Airport (SJD)',
    );
    expect(el.querySelector('.summary-banner')?.textContent).toContain(seedTrips[0].name);
    expect(JSON.stringify(calledPayload)).not.toContain(seedTrips[0].name);
  });

  it('shows what the guest entered, and only that, before sending exactly the same', async () => {
    const { fixture, submitFlightInfo } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    await submitForm(fixture);
    expect(shownReview(el)).toBeNull(); // Nothing to check while fields are missing

    setInput(el, '#field-airline', 'Delta Air Lines');
    setInput(el, '#field-flight-number', 'dl 1482');
    setInput(el, '#field-arrival-time', '14:35');
    await submitForm(fixture);
    const entered = [
      ['Airline', 'Delta Air Lines'],
      ['Flight Number', 'DL1482'],
      ['Arrival Date', 'Jan 3, 2027'],
      ['Arrival Time', expect.stringMatching(/^2:35\sPM$/)],
      ['Number of Guests', '3'],
    ];
    expect(shownReview(el)).toEqual(entered); // No comments, as there are none
    expect(submitFlightInfo).not.toHaveBeenCalled();

    findButton(el, 'Go Back and Edit')!.click();
    await fixture.whenStable();
    expect(shownReview(el)).toBeNull();
    expect(submitFlightInfo).not.toHaveBeenCalled();
    expect(el.querySelector<HTMLInputElement>('#field-airline')?.value).toBe('Delta Air Lines');

    setInput(el, '#field-comments', 'Child car seat');
    await submitForm(fixture);
    expect(shownReview(el)).toEqual([...entered, ['Comments', 'Child car seat']]);

    // The second click of a double-click on the form's button
    const confirm = findButton(el, 'Confirm and Submit')!;
    confirm.dispatchEvent(new MouseEvent('click', { detail: 2, bubbles: true }));
    await fixture.whenStable();
    expect(submitFlightInfo).not.toHaveBeenCalled();

    confirm.click();
    await fixture.whenStable();
    expect(submitFlightInfo).toHaveBeenCalledExactlyOnceWith('904218', {
      airline: 'Delta Air Lines',
      flightNumber: 'DL1482',
      arrivalDate: '2027-01-03',
      arrivalTime: '14:35',
      numOfGuests: 3,
      comments: 'Child car seat',
    });
    expect(shownReview(el)).toBeNull();
  });

  it('sends nothing if the arrival date is over by the time the guest confirms it', async () => {
    const { fixture, submitFlightInfo, nowMs } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    setInput(el, '#field-airline', 'Delta Air Lines');
    setInput(el, '#field-flight-number', 'DL1482');
    setInput(el, '#field-arrival-time', '14:35');
    await submitForm(fixture);
    expect(shownReview(el)).not.toBeNull();

    nowMs.set(Date.parse('2027-01-04T18:00:00.000Z'));
    findButton(el, 'Confirm and Submit')!.click();
    await fixture.whenStable();
    expect(submitFlightInfo).not.toHaveBeenCalled();
    expect(shownReview(el)).toBeNull();
    expect(el.querySelector('#err-arrival-date')?.textContent).toContain('cannot be earlier');
    expect(document.activeElement?.id).toBe('field-arrival-date');
  });

  it('asks guests who land early in the morning to check the date, without blocking them', async () => {
    const { fixture, submitFlightInfo } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const note = () => el.querySelector('#warn-arrival-time')?.textContent;
    const enter = async (date: string, time: string) => {
      setInput(el, '#field-arrival-date', date);
      setInput(el, '#field-arrival-time', time);
      await fixture.whenStable();
    };
    expect(note()).toBeUndefined();

    await enter('2027-01-03', '00:00');
    expect(note()).toContain('early in the morning of Jan 3, 2027');
    expect(note()).toContain('the day your flight lands, not the day it leaves');
    expect(el.querySelector('#field-arrival-time')?.getAttribute('aria-describedby')).toBe(
      'warn-arrival-time hint-arrival-time',
    );
    await enter('2027-01-04', '04:59');
    expect(note()).toContain('Jan 4, 2027');
    for (const [date, time] of [
      ['2027-01-04', '05:00'],
      ['2027-01-04', '16:59'],
      ['', '01:15'], // Has an error of its own
    ]) {
      await enter(date, time);
      expect(note()).toBeUndefined();
    }

    await enter('2027-01-03', '01:15');
    setInput(el, '#field-airline', 'Delta Air Lines');
    setInput(el, '#field-flight-number', 'DL1482');
    await submitFlight(fixture);
    expect(submitFlightInfo.mock.calls[0][1]).toMatchObject({ arrivalTime: '01:15' });
  });

  it('locks submit button with 30s copy while in flight and maps all 7 outcomes + server fieldErrors', async () => {
    let resolveRpc!: (value: FlightSubmissionCallResult) => void;
    // Another tab's submission is running, which is what "already in progress" is about
    const pendingTrip: InternationalTripDoc = {
      ...seedTrips[0],
      submissionStatus: 'pending',
      pendingStartedAt: '2026-12-27T17:59:50.000Z',
    };
    const { fixture, submitFlightInfo } = setup({
      legID: '904218',
      status: 'ready',
      trips: [pendingTrip],
      submitImpl: () =>
        new Promise<FlightSubmissionCallResult>((resolve) => {
          resolveRpc = resolve;
        }),
    });
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    setInput(el, '#field-airline', 'Delta Air Lines');
    setInput(el, '#field-flight-number', 'DL1482');
    setInput(el, '#field-arrival-time', '14:35');

    await submitFlight(fixture);

    const submitBtn = el.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(submitBtn?.disabled).toBe(true);
    expect(submitBtn?.textContent?.trim()).toBe('Submitting flight details…');

    resolveRpc({ kind: 'outcome', outcome: 'uncertain_timeout', mode: 'dry_run' });
    await Promise.resolve();
    await fixture.whenStable();
    expect(submitBtn?.disabled).toBe(false);
    expect(el.querySelector('[data-testid="outcome-banner"]')?.textContent).toContain(
      "We tried twice, but couldn't confirm that the resort received your flight details.",
    );

    // Remaining outcomes + server fieldErrors
    const cases: Array<[FlightSubmissionCallResult, string]> = [
      [
        { kind: 'outcome', outcome: 'upstream_auth_error', mode: 'dry_run' },
        "There's a problem on our side",
      ],
      [
        { kind: 'outcome', outcome: 'upstream_error', mode: 'dry_run' },
        "Your flight details didn't go through, so the resort doesn't have them yet.",
      ],
      [
        { kind: 'outcome', outcome: 'already_in_progress' },
        'A submission for this trip is already in progress—please wait.',
      ],
      [
        { kind: 'outcome', outcome: 'superseded', mode: 'dry_run' },
        'This attempt was replaced by a newer submission.',
      ],
      [
        { kind: 'outcome', outcome: 'too_many_sends', retryAtMs: Date.UTC(2026, 11, 27, 18, 40) },
        'This trip has reached its limit of 10 submissions an hour, so nothing was sent this time.',
      ],
    ];

    for (const [mockResult, expectedText] of cases) {
      submitFlightInfo.mockResolvedValueOnce(mockResult);
      await submitFlight(fixture);
      expect(el.querySelector('[data-testid="outcome-banner"]')?.textContent).toContain(
        expectedText,
      );
    }

    // Server invalid-argument fieldErrors mapping
    submitFlightInfo.mockResolvedValueOnce({
      kind: 'validation_error',
      fieldErrors: {
        arrivalDate: 'Arrival date must be on or before your resort check-out date (2027-01-07).',
      },
      message: 'Validation failed',
    });
    await submitFlight(fixture);
    expect(el.querySelector('#err-arrival-date')?.textContent).toContain('check-out date');
  });

  it('clears the form and ignores a late response when another account opens the same trip number', async () => {
    let resolveRpc!: (value: FlightSubmissionCallResult) => void;
    const { fixture, status, user } = setup({
      legID: '904218',
      status: 'ready',
      submitImpl: () =>
        new Promise<FlightSubmissionCallResult>((resolve) => {
          resolveRpc = resolve;
        }),
    });
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    setInput(el, '#field-airline', 'Delta Air Lines');
    setInput(el, '#field-flight-number', 'DL1482');
    setInput(el, '#field-arrival-time', '14:35');
    setInput(el, '#field-comments', 'Private note from account A');
    await submitFlight(fixture);

    // Another tab switches account; TripsService reloads and finds the same trip number
    user.set({ uid: 'account-b' } as User);
    status.set('loading');
    await fixture.whenStable();
    status.set('ready');
    await fixture.whenStable();

    const expectFreshForm = () => {
      expect(el.querySelector<HTMLInputElement>('#field-airline')?.value).toBe('');
      expect(el.querySelector<HTMLInputElement>('#field-flight-number')?.value).toBe('');
      expect(el.querySelector<HTMLInputElement>('#field-arrival-date')?.value).toBe('2027-01-03');
      expect(el.querySelector<HTMLInputElement>('#field-arrival-time')?.value).toBe('');
      expect(el.querySelector<HTMLTextAreaElement>('#field-comments')?.value).toBe('');
      expect(
        el.querySelector<HTMLButtonElement>('button[type="submit"]')?.textContent?.trim(),
      ).toBe('Submit Flight Details');
      expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
      expect(el.querySelector('[data-testid="outcome-banner"]')).toBeNull();
    };
    expectFreshForm();

    resolveRpc({ kind: 'outcome', outcome: 'submitted', mode: 'dry_run' });
    await Promise.resolve();
    await fixture.whenStable();
    expectFreshForm();
  });

  it('never writes to a half-typed date or time, and asks for the rest on submit', async () => {
    const { fixture, submitFlightInfo } = setup({ legID: '905104', status: 'ready' });
    await fixture.whenStable();
    await clickEdit(fixture);
    const el = fixture.nativeElement as HTMLElement;

    for (const selector of ['#field-arrival-date', '#field-arrival-time']) {
      const input = el.querySelector(selector) as HTMLInputElement;
      expect(input.value).not.toBe('');

      // With one segment half-typed, browsers report '' and bad input, and still show the other
      // segments. Assigning input.value at that point, even to '', erases them.
      input.value = '';
      Object.defineProperty(input, 'validity', { value: { badInput: true } });
      const valueSetter = vi.spyOn(HTMLInputElement.prototype, 'value', 'set');
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      expect(valueSetter.mock.contexts).not.toContain(input);
      valueSetter.mockRestore();
    }

    await submitFlight(fixture);
    expect(submitFlightInfo).not.toHaveBeenCalled();
    const errorText = (id: string) => el.querySelector(id)?.textContent?.trim();
    expect(errorText('#err-arrival-date')).toBe('Arrival date is required.');
    expect(errorText('#err-arrival-time')).toBe('Arrival time is required.');
    expect(document.activeElement?.id).toBe('field-arrival-date');
  });

  it('shows no problem in a new form until the guest leaves the field', async () => {
    const { fixture } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const messages = () => [...el.querySelectorAll('.field-error')].map((e) => e.id);
    const time = el.querySelector('#field-arrival-time') as HTMLInputElement;

    // Browsers send this as the field appears, and Angular then counts the field as edited
    time.dispatchEvent(Object.assign(new Event('animationstart'), { animationName: 'ng-invalid' }));
    setInput(el, '#field-flight-number', 'A');
    await fixture.whenStable();
    expect(messages()).toEqual([]);
    expect(time.getAttribute('aria-invalid')).toBeNull();

    el.querySelector('#field-flight-number')?.dispatchEvent(new Event('blur'));
    time.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(messages()).toEqual(['err-flight-number', 'err-arrival-time']);
    expect(time.getAttribute('aria-invalid')).toBe('true');
  });

  it('waits with a new problem until the mouse button is up, so that no button moves away', async () => {
    const { fixture } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const messages = () => [...el.querySelectorAll('.field-error')].map((e) => e.id);
    const pressAndLeave = async (field: string) => {
      document.dispatchEvent(new MouseEvent('pointerdown'));
      el.querySelector(field)?.dispatchEvent(new Event('blur'));
      await fixture.whenStable();
    };

    await pressAndLeave('#field-airline');
    expect(messages()).toEqual([]);
    document.dispatchEvent(new MouseEvent('pointerup'));
    await fixture.whenStable();
    expect(messages()).toEqual(['err-airline']);

    // Nor does one that is there already go away. Scrolling by touch ends without 'pointerup'
    await pressAndLeave('#field-flight-number');
    expect(messages()).toEqual(['err-airline']);
    document.dispatchEvent(new MouseEvent('pointercancel'));
    await fixture.whenStable();
    expect(messages()).toEqual(['err-airline', 'err-flight-number']);
  });

  it('shows a problem on leaving a field, and lists missing fields on submit', async () => {
    const { fixture } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const messages = () => [...el.querySelectorAll('.field-error')].map((e) => e.id);
    const submitBtn = () => el.querySelector<HTMLButtonElement>('button[type="submit"]');
    const errorSummary = () => el.querySelector('[data-testid="form-error-summary"]');
    /** What a screen reader reads out by itself. */
    const announced = () =>
      [...el.querySelectorAll('[role="alert"]')].map((e) => e.id || 'summary');

    expect(submitBtn()?.disabled).toBe(false);
    expect(errorSummary()).toBeNull();

    el.querySelector('#field-airline')?.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(messages()).toEqual(['err-airline']);
    expect(announced()).toEqual(['err-airline']);
    expect(errorSummary()).toBeNull();

    await submitFlight(fixture);
    expect(messages()).toEqual(['err-airline', 'err-flight-number', 'err-arrival-time']);
    expect(errorSummary()?.textContent).toContain('Airline, Flight Number and Arrival Time');
    expect(announced()).toEqual(['summary']);
    expect(document.activeElement?.id).toBe('field-airline');

    // The number is enough with a listed airline: its code is added on leaving the field
    setInput(el, '#field-airline', 'Delta Air Lines');
    setInput(el, '#field-flight-number', '1482');
    await fixture.whenStable();
    expect(messages()).toEqual(['err-arrival-time']);
    expect(errorSummary()?.textContent).toContain('Arrival Time');

    setInput(el, '#field-arrival-time', '14:35');
    await fixture.whenStable();
    expect(messages()).toEqual([]);
    expect(errorSummary()).toBeNull();
    expect(submitBtn()?.disabled).toBe(false);
  });

  it('keeps what the guest typed through live updates and a failed connection', async () => {
    const { fixture, trips, status } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const airline = () => el.querySelector<HTMLInputElement>('#field-airline')?.value;
    setInput(el, '#field-airline', 'My Charter Co');

    trips.update((all) => all.map((trip) => ({ ...trip, submissionStatus: 'failed' })));
    await fixture.whenStable();
    expect(airline()).toBe('My Charter Co');

    status.set('error');
    await fixture.whenStable();
    expect(airline()).toBeUndefined();

    // Trying again empties the list until the trips are back
    status.set('loading');
    trips.set([]);
    await fixture.whenStable();
    trips.set(seedTrips);
    status.set('ready');
    await fixture.whenStable();
    expect(airline()).toBe('My Charter Co');
  });

  it('keeps unsent details while the guest looks at another page, and says they are unsent', async () => {
    const { fixture, trips, user, reopen } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    let el = fixture.nativeElement as HTMLElement;
    const airline = () => el.querySelector<HTMLInputElement>('#field-airline')?.value;
    const notice = "hasn't been sent to the resort yet";
    setInput(el, '#field-airline', 'My Charter Co');
    setInput(el, '#field-comments', 'Two car seats');
    el.querySelector<HTMLButtonElement>('#guests-decrease')?.click();
    await fixture.whenStable();
    expect(el.textContent).not.toContain(notice);

    el = await reopen();
    expect(airline()).toBe('My Charter Co');
    expect(el.querySelector<HTMLTextAreaElement>('#field-comments')?.value).toBe('Two car seats');
    expect(el.querySelector('#field-num-guests')?.textContent).toBe('2');
    expect(el.textContent).toContain(notice);

    // The same trip number under another account starts from scratch
    user.set({ uid: 'account-b' } as User);
    el = await reopen();
    expect(airline()).toBe('');
    expect(el.textContent).not.toContain(notice);

    // Once the trip has these details there is nothing left to keep, so later changes show up
    user.set({ uid: 'account-a' } as User);
    el = await reopen();
    const sent = {
      airline: 'My Charter Co',
      flightNumber: '',
      arrivalDate: '2027-01-03',
      arrivalTime: '',
      numOfGuests: 2,
      comments: 'Two car seats',
    };
    const save = (flightDetails: FlightInfoPayload) =>
      trips.update((all) =>
        all.map((trip) => (trip.legID === '904218' ? { ...trip, flightDetails } : trip)),
      );
    save(sent);
    await TestBed.inject(ApplicationRef).whenStable();
    expect(el.textContent).not.toContain(notice);
    save({ ...sent, airline: 'Changed Elsewhere' });
    el = await reopen();
    expect(shownFlight(el)).toContain('Changed Elsewhere');
    expect(el.querySelector('form')).toBeNull();
  });

  it('makes the browser ask before closing the site with unsent details, on any page', async () => {
    const { fixture, trips, user } = setup({ legID: '904218', status: 'ready' });
    const isAskedOnClosing = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const changeTrip = (change: Partial<InternationalTripDoc>) =>
      trips.update((all) =>
        all.map((trip) => (trip.legID === '904218' ? { ...trip, ...change } : trip)),
      );
    await fixture.whenStable();
    expect(isAskedOnClosing()).toBe(false);

    const el = fixture.nativeElement as HTMLElement;
    setInput(el, '#field-airline', 'Delta Air Lines');
    setInput(el, '#field-flight-number', 'DL1482');
    setInput(el, '#field-arrival-time', '14:35');
    await fixture.whenStable();
    expect(isAskedOnClosing()).toBe(true);

    user.set({ uid: 'account-b' } as User); // Someone else's details are not theirs to lose
    expect(isAskedOnClosing()).toBe(false);
    user.set({ uid: 'account-a' } as User);
    changeTrip({ pickupDeclined: true });
    expect(isAskedOnClosing()).toBe(false);
    changeTrip({ pickupDeclined: false });
    await fixture.whenStable();
    expect(isAskedOnClosing()).toBe(true);

    changeTrip({
      arrivalConfirmed: true,
      flightDetails: {
        airline: 'Delta Air Lines',
        flightNumber: 'DL1482',
        arrivalDate: '2027-01-03',
        arrivalTime: '14:35',
        numOfGuests: 3,
      },
    });
    await fixture.whenStable();
    expect(isAskedOnClosing()).toBe(false);
  });

  it('still asks before closing the site after the guest moved on to another page', async () => {
    const { fixture } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    setInput(fixture.nativeElement, '#field-comments', 'Two car seats');
    fixture.destroy();
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('never keeps a form that the guest left untouched', async () => {
    const { fixture, trips, reopen } = setup({ legID: '905104', status: 'ready' });
    await fixture.whenStable();
    await clickEdit(fixture);
    trips.update((all) =>
      all.map((trip) =>
        trip.flightDetails
          ? { ...trip, flightDetails: { ...trip.flightDetails, airline: 'Changed Elsewhere' } }
          : trip,
      ),
    );
    await fixture.whenStable();
    expect(shownFlight(fixture.nativeElement)).toContain('Changed Elsewhere');
    const el = await reopen();
    expect(shownFlight(el)).toContain('Changed Elsewhere');
    expect(el.querySelector('form')).toBeNull();
  });

  it('puts the form away for a guest who needs no pickup, and brings it back as it was', async () => {
    const { fixture, trips } = setup({ legID: '905104', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const setDeclined = async (pickupDeclined: boolean) => {
      trips.update((all) => all.map((trip) => ({ ...trip, pickupDeclined })));
      await fixture.whenStable();
    };
    await clickEdit(fixture);
    setInput(el, '#field-comments', 'Half-written note');
    expect(el.querySelector('.form-header-row')?.textContent).toContain("I don't need a pickup");

    await setDeclined(true);
    expect(el.querySelector('form')).toBeNull();
    expect(el.textContent).toContain('No Pickup Needed');
    expect(shownFlight(el)).toBeNull();

    await setDeclined(false);
    expect(el.querySelector<HTMLTextAreaElement>('#field-comments')?.value).toBe(
      'Half-written note',
    );

    findButton(el, 'Cancel')!.click();
    await setDeclined(true);
    expect(shownFlight(el)).toBeNull();
    await setDeclined(false);
    expect(shownFlight(el)).toContain('DL1482');
    expect(el.querySelector('form')).toBeNull();
  });

  it.each(['904218', '905104'])(
    'moves keyboard focus along when the pickup choice puts its button elsewhere (%s)',
    async (legID) => {
      const { fixture, trips } = setup({ legID, status: 'ready' });
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      const pickupButton = () => el.querySelector('app-pickup-choice button') as HTMLButtonElement;
      const setDeclined = async (pickupDeclined: boolean) => {
        trips.update((all) => all.map((trip) => ({ ...trip, pickupDeclined })));
        await fixture.whenStable();
      };

      for (const pickupDeclined of [true, false]) {
        const used = pickupButton();
        used.focus();
        used.click();
        await setDeclined(pickupDeclined);
        expect(pickupButton()).not.toBe(used);
        expect(document.activeElement).toBe(pickupButton());
      }

      // A change made elsewhere, such as in another tab, doesn't take the focus
      (document.activeElement as HTMLElement).blur();
      await setDeclined(true);
      expect(document.activeElement).toBe(document.body);
    },
  );

  it('opens the airline list on focus, but not over the error message', async () => {
    const { fixture } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const airline = el.querySelector('#field-airline') as HTMLInputElement;
    const isOpen = () => airline.getAttribute('aria-expanded') === 'true';

    airline.focus();
    await fixture.whenStable();
    expect(isOpen()).toBe(true);
    airline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    airline.blur();

    await submitFlight(fixture);
    expect(document.activeElement).toBe(airline);
    expect(el.querySelector('#err-airline')).not.toBeNull();
    expect(isOpen()).toBe(false);

    airline.click();
    await fixture.whenStable();
    expect(isOpen()).toBe(true);
  });

  it('returns keyboard focus to the rejected field or the outcome banner after submitting', async () => {
    const { fixture, submitFlightInfo } = setup({ legID: '905104', status: 'ready' });
    submitFlightInfo.mockResolvedValue({ kind: 'transport_error' });
    await fixture.whenStable();
    await clickEdit(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const airline = el.querySelector('#field-airline') as HTMLInputElement;

    airline.focus();
    submitFlightInfo.mockResolvedValueOnce({
      kind: 'validation_error',
      fieldErrors: { arrivalDate: 'Arrival date is not available.' },
      message: 'Validation failed',
    });
    await submitFlight(fixture);
    expect(document.activeElement?.id).toBe('field-arrival-date');

    // The rejected date has to change before the form can go out again
    setInput(el, '#field-arrival-date', addDaysToIsoDate(seedTrips[2].arrivalDate, 1));
    airline.focus();
    await submitFlight(fixture);
    expect(document.activeElement?.getAttribute('data-testid')).toBe('outcome-banner');

    // Focus stays put when the user moved to a link while waiting
    const backLink = el.querySelector('.back-nav a') as HTMLAnchorElement;
    await submitForm(fixture);
    findButton(el, 'Confirm and Submit')!.click();
    backLink.focus();
    await fixture.whenStable();
    expect(document.activeElement).toBe(backLink);
  });

  it('says so when the server rejects the details without naming a field', async () => {
    const { fixture, submitFlightInfo } = setup({ legID: '905104', status: 'ready' });
    await fixture.whenStable();
    await clickEdit(fixture);
    const el = fixture.nativeElement as HTMLElement;

    // The second names a field this version of the page doesn't have
    const unknownField = Object.fromEntries([['terminal', 'Terminal is required.']]);
    for (const fieldErrors of [{}, unknownField]) {
      submitFlightInfo.mockResolvedValueOnce({
        kind: 'validation_error',
        fieldErrors,
        message: 'Please check each field and try again.',
      });
      await submitFlight(fixture);
      const banner = el.querySelector('[data-testid="outcome-banner"]');
      expect(banner?.textContent).toContain('Details not accepted');
      expect(banner?.textContent).toContain('Please check each field and try again.');
      expect(banner?.getAttribute('role')).toBe('alert');
      expect(document.activeElement).toBe(banner);
    }

    // Nothing is marked as wrong, so the same details can be sent again
    await submitFlight(fixture);
    expect(submitFlightInfo).toHaveBeenCalledTimes(3);
    expect(el.querySelector('[data-testid="flight-confirmation"]')).not.toBeNull();
  });

  it('stops saying "please wait" once the other submission is over', async () => {
    const pending: Partial<InternationalTripDoc> = {
      submissionStatus: 'pending',
      pendingStartedAt: '2026-12-27T17:59:50.000Z', // 10 seconds ago
    };
    const { fixture, submitFlightInfo, trips, nowMs } = setup({
      legID: '905104',
      status: 'ready',
      trips: [{ ...seedTrips[2], ...pending }],
    });
    submitFlightInfo.mockResolvedValue({ kind: 'outcome', outcome: 'already_in_progress' });
    await fixture.whenStable();
    await clickEdit(fixture);
    const el = fixture.nativeElement as HTMLElement;
    setInput(el, '#field-comments', 'Typed in this tab');
    await submitFlight(fixture);

    const banner = el.querySelector('[data-testid="outcome-banner"]');
    expect(banner?.textContent).toContain('already in progress—please wait');
    expect(document.activeElement).toBe(banner);

    trips.set([{ ...seedTrips[2], submissionStatus: 'submitted', pendingStartedAt: null }]);
    await fixture.whenStable();
    expect(banner?.textContent).not.toContain('please wait');
    expect(banner?.textContent).toContain('choose Send Again to send the details below');
    expect(document.activeElement).toBe(banner);
    expect(el.querySelector<HTMLTextAreaElement>('#field-comments')?.value).toBe(
      'Typed in this tab',
    );

    // Without any answer, the server lets a new submission through after 45 seconds
    trips.set([{ ...seedTrips[2], ...pending }]);
    await fixture.whenStable();
    expect(banner?.textContent).toContain('please wait');
    nowMs.update((ms) => ms + 35_000);
    await fixture.whenStable();
    expect(banner?.textContent).toContain('choose Send Again to send the details below');
  });

  it('offers to send unconfirmed details again, now or later, until something else is entered', async () => {
    const { fixture, submitFlightInfo, trips, reopen } = setup({
      legID: '905104',
      status: 'ready',
    });
    submitFlightInfo.mockResolvedValue({ kind: 'outcome', outcome: 'uncertain_timeout' });
    await fixture.whenStable();
    await clickEdit(fixture);
    let el = fixture.nativeElement as HTMLElement;
    const label = () => el.querySelector('button[type="submit"]')?.textContent?.trim();
    expect(label()).toBe('Update Flight Details');

    setInput(el, '#field-comments', 'Two car seats');
    await submitFlight(fixture);
    expect(label()).toBe('Send Again');

    const sent = submitFlightInfo.mock.calls[0][1];
    trips.set([
      {
        ...seedTrips[2],
        submissionStatus: 'uncertain_timeout',
        hasUncertainPriorAttempt: true,
        lastAttemptedFlightDetails: sent,
      },
    ]);
    el = await reopen();
    expect(label()).toBe('Send Again');
    expect(el.textContent).toContain(PERSISTENT_UNCERTAINTY_MESSAGE);
    expect(el.querySelector<HTMLTextAreaElement>('#field-comments')?.value).toBe('Two car seats');

    [...el.querySelectorAll('button')]
      .find((b) => b.textContent?.includes('Reset to confirmed details'))!
      .click();
    await TestBed.inject(ApplicationRef).whenStable();
    expect(label()).toBe('Update Flight Details');
  });

  it('turns a lost reply into the confirmation once the trip shows that the details arrived', async () => {
    const { fixture, submitFlightInfo, trips } = setup({ legID: '905104', status: 'ready' });
    submitFlightInfo.mockResolvedValue({ kind: 'transport_error' });
    await fixture.whenStable();
    await clickEdit(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const banner = () => el.querySelector('[data-testid="outcome-banner"]')?.textContent;
    setInput(el, '#field-comments', 'Two car seats');
    await submitFlight(fixture);
    expect(banner()).toContain('Connection interrupted');

    const sent = submitFlightInfo.mock.calls[0][1];
    trips.set([{ ...seedTrips[2], lastAttemptedFlightDetails: sent }]);
    await fixture.whenStable();
    expect(banner()).toContain('Connection interrupted');

    trips.set([{ ...seedTrips[2], flightDetails: sent }]);
    await fixture.whenStable();
    expect(el.querySelector('form')).toBeNull();
    const confirmation = el.querySelector('[data-testid="flight-confirmation"]');
    expect(confirmation?.textContent).toContain('Flight details confirmed');
    expect(document.activeElement).toBe(confirmation);
    expect(shownFlight(el)).toContain('Two car seats');
  });

  it('shows the confirmation if details that seemed not recorded turn out to be', async () => {
    const { fixture, submitFlightInfo, trips } = setup({ legID: '905104', status: 'ready' });
    submitFlightInfo.mockResolvedValue({ kind: 'outcome', outcome: 'submitted_not_recorded' });
    await fixture.whenStable();
    await clickEdit(fixture);
    const el = fixture.nativeElement as HTMLElement;
    setInput(el, '#field-comments', 'Two car seats');
    await submitFlight(fixture);
    expect(el.querySelector('[data-testid="outcome-banner"]')?.textContent).toContain(
      'Received, but not confirmed yet',
    );
    expect(el.querySelector('button[type="submit"]')?.textContent?.trim()).toBe('Send Again');
    expect(el.querySelector('[data-testid="flight-confirmation"]')).toBeNull();

    trips.set([{ ...seedTrips[2], flightDetails: submitFlightInfo.mock.calls[0][1] }]);
    await fixture.whenStable();
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('[data-testid="flight-confirmation"]')).not.toBeNull();
  });

  it('keeps what the guest typed after a lost reply when the earlier details turn out confirmed', async () => {
    const { fixture, submitFlightInfo, trips } = setup({ legID: '905104', status: 'ready' });
    submitFlightInfo.mockResolvedValue({ kind: 'transport_error' });
    await fixture.whenStable();
    await clickEdit(fixture);
    const el = fixture.nativeElement as HTMLElement;
    setInput(el, '#field-comments', 'Two car seats');
    await submitFlight(fixture);

    setInput(el, '#field-comments', 'Three car seats');
    trips.set([{ ...seedTrips[2], flightDetails: submitFlightInfo.mock.calls[0][1] }]);
    await fixture.whenStable();
    expect(el.querySelector<HTMLTextAreaElement>('#field-comments')?.value).toBe('Three car seats');
    expect(el.querySelector('[data-testid="outcome-banner"]')?.textContent).toContain(
      "What you've changed since then hasn't been sent yet.",
    );
    expect(shownFlight(el)).toContain('Two car seats');
  });

  it('shows a confirmed flight once, with the form only after choosing to edit it', async () => {
    const { fixture } = setup({ legID: '905104', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const flight = seedTrips[2].flightDetails!;

    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('[data-testid="flight-confirmation"]')).toBeNull();
    expect(el.textContent?.split(flight.flightNumber)).toHaveLength(2);
    expect(findButton(el, "I don't need a pickup")).toBeTruthy();

    await clickEdit(fixture);
    expect(shownFlight(el)).toBeNull();
    expect(findButton(el, 'Edit Flight Details')).toBeUndefined();
    expect(el.querySelector<HTMLInputElement>('#field-flight-number')?.value).toBe(
      flight.flightNumber,
    );
    expect(document.activeElement?.id).toBe('flight-form-heading');
  });

  it('opens more details inside the flight card, without repeating the airport', async () => {
    const { fixture } = setup({ legID: '905104', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const card = el.querySelector('.flight-details') as HTMLElement;
    const toggle = card.querySelector('.details-toggle') as HTMLButtonElement;
    const details = card.querySelector('#reservation-details') as HTMLElement;
    expect(details.hasAttribute('inert')).toBe(true);

    toggle.click();
    await fixture.whenStable();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(details.hasAttribute('inert')).toBe(false);
    expect(details.textContent).toContain(seedTrips[2].resortAddress);
    expect(card.textContent?.split(seedTrips[2].arrivalAirport)).toHaveLength(2);

    // Without a flight on the card, the airport is only in the details
    await clickEdit(fixture);
    expect(el.querySelector('#reservation-details')?.textContent).toContain(
      seedTrips[2].arrivalAirport,
    );
  });

  it('drops the changes on Cancel, also for a later visit', async () => {
    const { fixture, submitFlightInfo, reopen } = setup({ legID: '905104', status: 'ready' });
    await fixture.whenStable();
    await clickEdit(fixture);
    let el = fixture.nativeElement as HTMLElement;
    setInput(el, '#field-comments', 'Never mind');
    await fixture.whenStable();

    findButton(el, 'Cancel')!.click();
    await fixture.whenStable();
    expect(el.querySelector('form')).toBeNull();
    expect(shownFlight(el)).not.toContain('Never mind');
    expect(document.activeElement).toBe(findButton(el, 'Edit Flight Details'));

    await clickEdit(fixture);
    expect(el.querySelector<HTMLTextAreaElement>('#field-comments')?.value).not.toBe('Never mind');
    el = await reopen();
    expect(el.querySelector('form')).toBeNull();
    expect(submitFlightInfo).not.toHaveBeenCalled();
  });

  it('comes back to an edit the guest never sent, and offers to cancel it', async () => {
    const { fixture, reopen } = setup({ legID: '905104', status: 'ready' });
    await fixture.whenStable();
    await clickEdit(fixture);
    setInput(fixture.nativeElement, '#field-comments', 'Two car seats');
    await fixture.whenStable();

    const el = await reopen();
    expect(el.querySelector<HTMLTextAreaElement>('#field-comments')?.value).toBe('Two car seats');
    expect(el.textContent).toContain("hasn't been sent to the resort yet");
    expect(findButton(el, 'Cancel')).toBeTruthy();
  });

  it('opens the form at once from an edit link', async () => {
    const { fixture } = setup({ legID: '905104', status: 'ready', fromEditLink: true });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('form')).not.toBeNull();
    expect(shownFlight(el)).toBeNull();

    findButton(el, 'Cancel')!.click();
    await fixture.whenStable();
    expect(el.querySelector('form')).toBeNull();
  });

  it('keeps the form open with the flight the resort still has when a change fails', async () => {
    const { fixture, submitFlightInfo, trips } = setup({ legID: '905104', status: 'ready' });
    submitFlightInfo.mockResolvedValue({ kind: 'outcome', outcome: 'upstream_error' });
    await fixture.whenStable();
    await clickEdit(fixture);
    const el = fixture.nativeElement as HTMLElement;
    setInput(el, '#field-flight-number', 'DL99');
    await submitForm(fixture);
    findButton(el, 'Confirm and Submit')!.click();
    trips.set([
      {
        ...seedTrips[2],
        submissionStatus: 'failed',
        lastAttemptedFlightDetails: { ...seedTrips[2].flightDetails!, flightNumber: 'DL99' },
      },
    ]);
    await fixture.whenStable();

    expect(el.querySelector('button[type="submit"]')?.textContent?.trim()).toBe('Send Again');
    expect(shownFlight(el)).toContain('Currently Confirmed Flight Details');
    expect(shownFlight(el)).toContain('DL1482');
    // The resort may have to be sent the old details again, so this can't be cancelled
    expect(findButton(el, 'Cancel')).toBeUndefined();
    expect(findButton(el, 'Reset to confirmed details')).toBeTruthy();
  });

  it('confirms again after each change, and moves keyboard focus there', async () => {
    const { fixture } = setup({ legID: '905104', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    for (const flightNumber of ['DL10', 'DL20']) {
      await clickEdit(fixture);
      expect(el.querySelector('app-confetti')).toBeNull();
      setInput(el, '#field-flight-number', flightNumber);
      await submitFlight(fixture);
      expect(shownFlight(el)).toContain(flightNumber);
      expect(el.querySelector('app-confetti')).not.toBeNull();
      expect(document.activeElement?.getAttribute('data-testid')).toBe('flight-confirmation');
    }
  });

  it('shows the number of the flight on the page, even before the trip is updated', async () => {
    const answers = ['FLT-BBBB-2222', undefined];
    const { fixture, trips } = setup({
      legID: '905104',
      status: 'ready',
      submitImpl: async () => ({
        kind: 'outcome',
        outcome: 'submitted',
        flightConfirmationNumber: answers.shift(),
      }),
    });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const shownNumber = () => el.querySelector('.confirmation-code')?.textContent ?? null;
    const send = async (flightNumber: string) => {
      await clickEdit(fixture);
      setInput(el, '#field-flight-number', flightNumber);
      await submitFlight(fixture);
      expect(shownFlight(el)).toContain(flightNumber);
    };
    const update = async (changes: Partial<InternationalTripDoc>) => {
      trips.update((all) => all.map((t) => (t.legID === '905104' ? { ...t, ...changes } : t)));
      await fixture.whenStable();
    };
    const { flightConfirmationNumber: before, flightDetails } = seedTrips[2];
    expect(shownNumber()).toBe(before);

    await send('DL10');
    expect(shownNumber()).toBe('FLT-BBBB-2222');
    await update({ submissionStatus: 'pending' }); // Late news about the same submission
    expect(shownNumber()).toBe('FLT-BBBB-2222');
    await update({
      submissionStatus: 'submitted',
      flightDetails: { ...flightDetails!, flightNumber: 'DL10' },
      flightConfirmationNumber: 'FLT-BBBB-2222',
    });
    expect(shownNumber()).toBe('FLT-BBBB-2222');

    // Without a number in the answer, none is better than the one of the flight before
    await send('DL20');
    expect(shownNumber()).toBeNull();
    await update({
      flightDetails: { ...flightDetails!, flightNumber: 'DL20' },
      flightConfirmationNumber: 'FLT-CCCC-3333',
    });
    expect(shownNumber()).toBe('FLT-CCCC-3333');
  });

  it('prints a confirmed flight, but not while the form is open', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const { fixture } = setup({ legID: '905104', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = () =>
      el.querySelector<HTMLButtonElement>('[aria-label="Print your flight details"]');

    button()!.click();
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();

    await clickEdit(fixture);
    expect(button()).toBeNull();
  });

  it('fills in the airline code, but keeps a different code the guest types', async () => {
    const { fixture, submitFlightInfo } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const flight = el.querySelector('#field-flight-number') as HTMLInputElement;
    const chooseAirline = async (name: string) => {
      setInput(el, '#field-airline', name);
      await fixture.whenStable();
      return flight.value;
    };
    const typeFlight = async (value: string) => {
      setInput(el, '#field-flight-number', value);
      await fixture.whenStable();
      flight.dispatchEvent(new Event('blur'));
      await fixture.whenStable();
      return flight.value;
    };

    const options = [...el.querySelectorAll('#airline-options [role="option"]')];
    expect(options.map((o) => o.querySelector('.option-name')?.textContent?.trim())).toContain(
      'Delta Air Lines',
    );
    expect(el.querySelector('#field-airline')?.getAttribute('aria-controls')).toBe(
      'airline-options',
    );

    // Typing an unambiguous prefix or IATA code and pressing Tab autocompletes it and its code
    const airlineInput = el.querySelector('#field-airline') as HTMLInputElement;
    setInput(el, '#field-airline', 'del');
    await fixture.whenStable();
    airlineInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    await fixture.whenStable();
    expect(airlineInput.value).toBe('Delta Air Lines');
    expect(flight.value).toBe('DL');

    // Ambiguous text is preserved on Tab unless the guest arrows into the list
    setInput(el, '#field-airline', 'air');
    await fixture.whenStable();
    airlineInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    await fixture.whenStable();
    expect(airlineInput.value).toBe('air');

    // ArrowDown highlights an option so Tab selects it explicitly
    setInput(el, '#field-airline', 'air');
    await fixture.whenStable();
    airlineInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    airlineInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    await fixture.whenStable();
    expect(airlineInput.value).toBe('Air Canada');
    expect(flight.value).toBe('AC');

    expect(await chooseAirline('Delta Air Lines')).toBe('DL');
    expect(await chooseAirline('United Airlines')).toBe('UA');
    expect(await typeFlight('1482')).toBe('UA1482'); // typed over the selected code
    expect(await chooseAirline('Delta Air Lines')).toBe('DL1482');
    expect(await typeFlight('dl dl1482')).toBe('DL1482'); // typed behind the code
    expect(await typeFlight('af 1482')).toBe('AF1482'); // codeshare
    expect(await chooseAirline('My Charter Co')).toBe('AF1482');

    setInput(el, '#field-arrival-time', '14:35');
    await submitFlight(fixture);
    expect(submitFlightInfo.mock.calls[0][1]).toMatchObject({
      airline: 'My Charter Co',
      flightNumber: 'AF1482',
      arrivalTime: '14:35',
    });
  });

  it('asks guests to check a flight number with the code of another airline, without blocking them', async () => {
    const { fixture, submitFlightInfo } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const note = () => el.querySelector('#warn-flight-number')?.textContent;
    const describedBy = () =>
      el.querySelector('#field-flight-number')?.getAttribute('aria-describedby');
    const enter = async (airline: string, flightNumber: string) => {
      setInput(el, '#field-airline', airline);
      setInput(el, '#field-flight-number', flightNumber);
      await fixture.whenStable();
    };
    expect(note()).toBeUndefined();

    for (const [airline, flightNumber] of [
      ['Delta Air Lines', 'DL1482'],
      ['Delta Air Lines', '1482'],
      ['My Charter Co', 'UA1234'],
      ['Delta Air Lines', 'UA'], // Still typing
    ]) {
      await enter(airline, flightNumber);
      expect(note(), `${airline} ${flightNumber}`).toBeUndefined();
    }
    expect(describedBy()).toBe('hint-flight-number');

    await enter('Delta Air Lines', 'DLUA1234'); // Typed behind the code that was filled in
    expect(note()).toContain('UA is usually United Airlines');
    await enter('Delta Air Lines', 'ua 1234');
    expect(note()).toContain('UA is usually United Airlines');
    expect(note()).toContain('codeshare');
    expect(describedBy()).toBe('warn-flight-number hint-flight-number');

    setInput(el, '#field-arrival-time', '14:35');
    await submitFlight(fixture);
    expect(submitFlightInfo.mock.calls[0][1]).toMatchObject({
      airline: 'Delta Air Lines',
      flightNumber: 'UA1234',
    });
  });

  it('sends a whole flight number typed behind the airline code, straight from the field', async () => {
    const { fixture, submitFlightInfo } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    setInput(el, '#field-arrival-time', '14:35');
    setInput(el, '#field-airline', 'Delta Air Lines');
    await fixture.whenStable();
    setInput(el, '#field-flight-number', 'DLAF-3611');
    await submitFlight(fixture); // Enter
    expect(submitFlightInfo.mock.calls[0][1]).toMatchObject({ flightNumber: 'AF3611' });
  });

  it('steps the guest count between 1 and what the room sleeps', async () => {
    const { fixture, submitFlightInfo } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const minus = el.querySelector('#guests-decrease') as HTMLButtonElement;
    const plus = el.querySelector('#guests-increase') as HTMLButtonElement;
    const press = async (button: HTMLButtonElement, times: number) => {
      for (let i = 0; i < times; i += 1) {
        button.click();
      }
      await fixture.whenStable();
      return el.querySelector('#field-num-guests')?.textContent;
    };

    expect(el.querySelector('#hint-num-guests')?.textContent).toContain('sleeps up to 4');
    plus.focus();
    expect(await press(plus, 5)).toBe('4');
    expect(plus.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(plus);
    expect(el.querySelector('#warn-num-guests')?.textContent).toContain('3 guest(s)');

    expect(await press(minus, 9)).toBe('1');
    expect(minus.getAttribute('aria-disabled')).toBe('true');
    expect(plus.getAttribute('aria-disabled')).toBe('false');

    setInput(el, '#field-airline', 'Delta Air Lines');
    setInput(el, '#field-flight-number', 'DL1482');
    setInput(el, '#field-arrival-time', '14:35');
    await submitFlight(fixture);
    expect(submitFlightInfo.mock.calls[0][1].numOfGuests).toBe(1);
  });

  it('blocks saved details above the room limit until the guest count is lowered', async () => {
    const overbooked: InternationalTripDoc = {
      ...seedTrips[2],
      lastAttemptedFlightDetails: { ...seedTrips[2].flightDetails!, numOfGuests: 7 },
    };
    const { fixture, submitFlightInfo } = setup({
      legID: '905104',
      status: 'ready',
      trips: [overbooked],
    });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#field-num-guests')?.textContent).toBe('7');

    await submitFlight(fixture);
    expect(submitFlightInfo).not.toHaveBeenCalled();
    expect(el.querySelector('#err-num-guests')?.textContent).toContain('sleeps up to 4 guests');
    expect(document.activeElement?.id).toBe('guests-decrease');

    el.querySelector<HTMLButtonElement>('#guests-increase')?.click();
    await fixture.whenStable();
    expect(el.querySelector('#field-num-guests')?.textContent).toBe('7');

    (document.activeElement as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.querySelector('#err-num-guests')).toBeNull();
    await submitFlight(fixture);
    expect(submitFlightInfo.mock.calls[0][1].numOfGuests).toBe(4);
  });

  it('wakes the function that sends the flight as soon as the form opens', async () => {
    const { fixture, wake } = setup({ legID: seedTrips[2].legID, status: 'ready' });
    await fixture.whenStable();
    expect(wake).not.toHaveBeenCalled(); // Shows the confirmed flight
    await clickEdit(fixture);
    expect(wake).toHaveBeenCalledExactlyOnceWith('submitFlightInfo');
  });

  it('adds and removes common comments, and stops at the length limit', async () => {
    const { fixture } = setup({ legID: '904218', status: 'ready' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const comments = el.querySelector('#field-comments') as HTMLTextAreaElement;
    const chip = el.querySelector('.chip') as HTMLButtonElement;

    chip.click();
    await fixture.whenStable();
    expect(comments.value).toBe('Child car seat.');
    expect(chip.getAttribute('aria-pressed')).toBe('true');

    chip.click();
    await fixture.whenStable();
    expect(comments.value).toBe('');
    expect(chip.getAttribute('aria-pressed')).toBe('false');

    setInput(el, '#field-comments', 'x'.repeat(490));
    await fixture.whenStable();
    expect(chip.disabled).toBe(true);
  });

  it('redirects unknown legID to /trips, empty status to /no-trips, and renders retry banner on error', async () => {
    const unknown = setup({ legID: 'nonexistent-leg', status: 'ready' });
    await unknown.fixture.whenStable();
    expect(unknown.navigateSpy).toHaveBeenCalledWith(['/trips'], { replaceUrl: true });

    TestBed.resetTestingModule();
    const emptyCase = setup({ legID: '904218', status: 'empty', trips: [] });
    await emptyCase.fixture.whenStable();
    expect(emptyCase.navigateSpy).toHaveBeenCalledWith(['/no-trips'], { replaceUrl: true });

    TestBed.resetTestingModule();
    const errorCase = setup({ legID: '904218', status: 'error', trips: [] });
    await errorCase.fixture.whenStable();
    const el = errorCase.fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain(TRIPS_LOAD_ERROR_MESSAGE);
    (el.querySelector('button') as HTMLButtonElement).click();
    expect(errorCase.retry).toHaveBeenCalledOnce();
  });
});
