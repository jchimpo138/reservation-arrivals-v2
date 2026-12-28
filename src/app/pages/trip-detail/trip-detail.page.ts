import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import {
  AIRLINE_MAX_LENGTH,
  COMMENTS_MAX_LENGTH,
  getRoomCapacity,
  isValidIsoCalendarDate,
  MAX_GUESTS,
  MIN_GUESTS,
  normalizeFlightNumber,
  validateFlightInfoInput,
  type FlightInfoFieldErrors,
  type FlightInfoPayload,
  type InternationalTripDoc,
  type SubmissionMode,
  type SubmitFlightInfoOutcome,
} from '../../../../shared/flight-info.schema';
import { AuthService } from '../../core/auth.service';
import { FlightSubmissionService } from '../../core/flight-submission.service';
import { LocalTimePipe } from '../../core/local-time.pipe';
import {
  getTripCardStatusView,
  PERSISTENT_UNCERTAINTY_MESSAGE,
} from '../../core/trip-status';
import { TripsService } from '../../core/trips.service';
import {
  AIRLINES,
  applyAirlineCode,
  COMMON_COMMENTS,
  findAirlineCode,
  toggleComment,
} from './flight-form-options';

type OutcomeBannerTone = 'success' | 'warning' | 'danger' | 'info';

interface OutcomeFeedbackBanner {
  readonly tone: OutcomeBannerTone;
  readonly heading: string;
  readonly message: string;
  readonly outcome?: SubmitFlightInfoOutcome;
  readonly mode?: SubmissionMode;
  readonly submittedPayload?: FlightInfoPayload;
}

@Component({
  selector: 'app-trip-detail-page',
  imports: [LocalTimePipe, ReactiveFormsModule, RouterLink],
  template: `
    <p class="back-nav">
      <a routerLink="/trips">← Back to All Trips</a>
    </p>

    @switch (tripsService.status()) {
      @case ('loading') {
        <section class="card" aria-live="polite">
          <p role="status">Loading reservation details…</p>
        </section>
      }
      @case ('idle') {
        <section class="card" aria-live="polite">
          <p role="status">Loading reservation details…</p>
        </section>
      }
      @case ('error') {
        <section class="card" aria-labelledby="detail-error-heading">
          <h2 id="detail-error-heading">Unable to load reservation</h2>
          <div class="banner banner-danger" role="alert">
            {{ tripsService.errorMessage() }}
          </div>
          <button type="button" class="btn btn-primary" (click)="tripsService.retry()">
            Try Again
          </button>
        </section>
      }
      @case ('ready') {
        @if (trip(); as currentTrip) {
          @let statusView = statusViewForTrip();
          <div class="detail-stack">
            <article class="card trip-context" aria-labelledby="resort-heading">
              <div class="header-row">
                <div>
                  <h2 id="resort-heading">{{ currentTrip.resortName }}</h2>
                  <p class="sub">
                    {{ currentTrip.destination }} · {{ currentTrip.developer }} · Confirmation
                    {{ currentTrip.confirmationNumber }}
                  </p>
                </div>
                @if (statusView) {
                  <div class="badge-row">
                    <span [class]="'badge badge-' + statusView.primaryBadge.tone">
                      {{ statusView.primaryBadge.label }}
                    </span>
                    @if (statusView.showUrgencyChip) {
                      <span class="badge badge-urgency">Check-in within 7 days</span>
                    }
                    @if (statusView.secondaryChip; as secondary) {
                      <span [class]="'badge badge-' + secondary.tone">
                        {{ secondary.label }}
                      </span>
                    }
                  </div>
                }
              </div>

              @if (statusView?.showPersistentUncertaintyPill) {
                <div class="banner banner-warning" role="status" data-testid="uncertainty-pill">
                  {{ uncertaintyMessage }}
                </div>
              }

              <dl class="trip-meta">
                <div>
                  <dt>Scheduled Check-In / Check-Out</dt>
                  <dd>
                    {{ currentTrip.arrivalDate }} to {{ currentTrip.departureDate }} ({{
                      currentTrip.numOfNights
                    }}
                    nights)
                  </dd>
                </div>
                <div>
                  <dt>Reservation Party &amp; Room</dt>
                  <dd>
                    {{ currentTrip.numInParty }} guests ({{ currentTrip.numOfAdults }} adults,
                    {{ currentTrip.numOfChildren }} children) · {{ currentTrip.roomType }}
                  </dd>
                </div>
                <div>
                  <dt>Resort Address</dt>
                  <dd>{{ currentTrip.resortAddress }}</dd>
                </div>
                <div>
                  <dt>Arrival Airport</dt>
                  <dd>{{ currentTrip.arrivalAirport }}</dd>
                </div>
              </dl>

              @if (currentTrip.flightDetails; as confirmed) {
                <section class="confirmed-summary" aria-label="Currently confirmed flight details">
                  <h3>Currently Confirmed Flight Details</h3>
                  <p>
                    <strong>{{ confirmed.airline }}</strong> · Flight
                    <strong>{{ confirmed.flightNumber }}</strong> · Arriving
                    <strong>{{ confirmed.arrivalDate }}</strong> at
                    <strong>{{ confirmed.arrivalTime | localTime }}</strong> (Destination Local Time) ·
                    <strong>{{ confirmed.numOfGuests }}</strong> guest(s)
                  </p>
                  @if (confirmed.comments) {
                    <p class="confirmed-comments">Notes: {{ confirmed.comments }}</p>
                  }
                </section>
              }
            </article>

            <section class="card form-card" aria-labelledby="flight-form-heading">
              <div class="form-header-row">
                <h3 id="flight-form-heading">
                  {{
                    currentTrip.flightDetails ? 'Edit Flight Arrival Details' : 'Submit Flight Arrival Details'
                  }}
                </h3>
                @if (canResetToConfirmed()) {
                  <button
                    type="button"
                    class="btn btn-secondary"
                    [disabled]="submitting()"
                    (click)="onResetToConfirmed()"
                  >
                    Reset to confirmed details
                  </button>
                }
              </div>

              @if (resetNotice()) {
                <div class="banner banner-info" role="status">
                  {{ resetNotice() }}
                </div>
              }

              @if (feedbackBanner(); as banner) {
                <div
                  [class]="'banner banner-' + banner.tone"
                  [attr.role]="banner.tone === 'success' ? 'status' : 'alert'"
                  tabindex="-1"
                  data-testid="outcome-banner"
                >
                  <p class="banner-heading"><strong>{{ banner.heading }}</strong></p>
                  <p class="banner-body">{{ banner.message }}</p>

                  @if (banner.outcome === 'submitted' && banner.submittedPayload; as receipt) {
                    <div class="receipt-summary">
                      <p>
                        <strong>Receipt:</strong> {{ receipt.airline }} · Flight
                        {{ receipt.flightNumber }} · {{ receipt.arrivalDate }} at
                        {{ receipt.arrivalTime | localTime }} (Destination Local Time) ·
                        {{ receipt.numOfGuests }} guest(s)
                      </p>
                      @if (receipt.comments) {
                        <p><strong>Comments:</strong> {{ receipt.comments }}</p>
                      }
                      <p>
                        <strong>Airport Pickup:</strong> {{ currentTrip.arrivalAirport }} to
                        {{ currentTrip.resortName }}, {{ currentTrip.resortAddress }}
                      </p>
                      @if (banner.mode === 'dry_run') {
                        <p class="dry-run-note">
                          (Local emulator dry-run mode — no live external request was sent.)
                        </p>
                      }
                    </div>
                  }
                </div>
              }

              <form class="flight-form" novalidate (submit)="onSubmit($event)">
                @if (fieldErrors().legID; as legError) {
                  <div class="banner banner-danger" role="alert">{{ legError }}</div>
                }

                <div class="form-field">
                  <label for="field-airline">Airline <span aria-hidden="true">*</span></label>
                  <input
                    id="field-airline"
                    name="airline"
                    type="text"
                    required
                    list="airline-options"
                    [attr.maxlength]="airlineMaxLength"
                    [value]="airline()"
                    [disabled]="submitting()"
                    [attr.aria-invalid]="fieldErrors().airline ? 'true' : null"
                    [attr.aria-describedby]="
                      fieldErrors().airline ? 'err-airline hint-airline' : 'hint-airline'
                    "
                    (input)="onAirlineInput($event)"
                  />
                  <datalist id="airline-options">
                    @for (option of airlines; track option.name) {
                      <option [value]="option.name">{{ option.code }}</option>
                    }
                  </datalist>
                  <p id="hint-airline" class="field-hint">
                    Choose your airline, or type its name if it isn't listed.
                  </p>
                  @if (fieldErrors().airline; as err) {
                    <p id="err-airline" class="field-error" role="alert">{{ err }}</p>
                  }
                </div>

                <div class="form-field">
                  <label for="field-flight-number">
                    Flight Number <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="field-flight-number"
                    name="flightNumber"
                    type="text"
                    required
                    placeholder="e.g., AA100 or DL1482"
                    [value]="flightNumber()"
                    [disabled]="submitting()"
                    [attr.aria-invalid]="fieldErrors().flightNumber ? 'true' : null"
                    [attr.aria-describedby]="
                      fieldErrors().flightNumber ? 'err-flight-number hint-flight-number' : 'hint-flight-number'
                    "
                    (focus)="onFlightNumberFocus($event)"
                    (input)="onFlightNumberInput($event)"
                    (blur)="completeFlightNumber()"
                  />
                  <p id="hint-flight-number" class="field-hint">
                    Enter the flight that lands at your destination. Change the airline code if your
                    ticket shows a different one, such as for a codeshare or connecting flight.
                  </p>
                  @if (fieldErrors().flightNumber; as err) {
                    <p id="err-flight-number" class="field-error" role="alert">{{ err }}</p>
                  }
                </div>

                <div class="form-row">
                  <div class="form-field">
                    <label for="field-arrival-date">
                      Arrival Date <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id="field-arrival-date"
                      name="arrivalDate"
                      type="date"
                      required
                      [min]="tripsService.localToday()"
                      [max]="currentTrip.departureDate"
                      [formControl]="arrivalDateControl"
                      [attr.aria-invalid]="fieldErrors().arrivalDate ? 'true' : null"
                      [attr.aria-describedby]="arrivalDateDescribedBy()"
                      (input)="clearFieldError('arrivalDate')"
                    />
                    @if (fieldErrors().arrivalDate; as err) {
                      <p id="err-arrival-date" class="field-error" role="alert">{{ err }}</p>
                    }
                    @if (arrivalDateSoftWarning(); as warning) {
                      <p id="warn-arrival-date" class="field-warning" role="status">{{ warning }}</p>
                    }
                  </div>

                  <div class="form-field">
                    <label for="field-arrival-time">
                      Arrival Time (Destination Local Time) <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id="field-arrival-time"
                      name="arrivalTime"
                      type="time"
                      required
                      [formControl]="arrivalTimeControl"
                      [attr.aria-invalid]="fieldErrors().arrivalTime ? 'true' : null"
                      [attr.aria-describedby]="
                        fieldErrors().arrivalTime ? 'err-arrival-time hint-arrival-time' : 'hint-arrival-time'
                      "
                      (input)="clearFieldError('arrivalTime')"
                    />
                    <p id="hint-arrival-time" class="field-hint">
                      The local time at your destination airport, as shown on your ticket.
                    </p>
                    @if (fieldErrors().arrivalTime; as err) {
                      <p id="err-arrival-time" class="field-error" role="alert">{{ err }}</p>
                    }
                  </div>
                </div>

                <div class="form-field">
                  <label id="label-num-guests" for="field-num-guests">
                    Number of Guests <span aria-hidden="true">*</span>
                  </label>
                  <!-- aria-disabled, not disabled, at the limits: a disabled button drops keyboard focus -->
                  <div
                    class="stepper"
                    role="group"
                    aria-labelledby="label-num-guests"
                    [attr.aria-describedby]="numGuestsDescribedBy()"
                  >
                    <button
                      id="guests-decrease"
                      type="button"
                      class="btn"
                      aria-label="Remove one guest"
                      [disabled]="submitting()"
                      [attr.aria-disabled]="numOfGuests() <= minGuests"
                      (click)="changeGuests(-1)"
                    >
                      −
                    </button>
                    <output id="field-num-guests">{{ numOfGuests() }}</output>
                    <button
                      id="guests-increase"
                      type="button"
                      class="btn"
                      aria-label="Add one guest"
                      [disabled]="submitting()"
                      [attr.aria-disabled]="numOfGuests() >= maxGuests()"
                      (click)="changeGuests(1)"
                    >
                      +
                    </button>
                  </div>
                  @if (roomCapacity(); as capacity) {
                    <p id="hint-num-guests" class="field-hint">
                      Your room sleeps up to {{ capacity }}.
                    </p>
                  }
                  @if (fieldErrors().numOfGuests; as err) {
                    <p id="err-num-guests" class="field-error" role="alert">{{ err }}</p>
                  }
                  @if (numOfGuestsSoftWarning(); as warning) {
                    <p id="warn-num-guests" class="field-warning" role="status">{{ warning }}</p>
                  }
                </div>

                <div class="form-field">
                  <label for="field-comments">Comments (Optional)</label>
                  <div class="comment-chips" role="group" aria-label="Common comments">
                    @for (phrase of commonComments; track phrase) {
                      <button
                        type="button"
                        class="chip"
                        [attr.aria-pressed]="comments().includes(phrase)"
                        [disabled]="submitting() || !canToggleComment(phrase)"
                        (click)="onCommentChipClick(phrase)"
                      >
                        {{ phrase }}
                      </button>
                    }
                  </div>
                  <textarea
                    id="field-comments"
                    name="comments"
                    rows="3"
                    [attr.maxlength]="commentsMaxLength"
                    placeholder="Luggage details, child seats, or special pickup instructions"
                    [value]="comments()"
                    [disabled]="submitting()"
                    [attr.aria-invalid]="fieldErrors().comments ? 'true' : null"
                    [attr.aria-describedby]="
                      fieldErrors().comments ? 'err-comments hint-comments' : 'hint-comments'
                    "
                    (input)="onCommentsInput($event)"
                  ></textarea>
                  <p id="hint-comments" class="field-hint">
                    {{ comments().length }} / {{ commentsMaxLength }} characters. Leave blank if none.
                  </p>
                  @if (fieldErrors().comments; as err) {
                    <p id="err-comments" class="field-error" role="alert">{{ err }}</p>
                  }
                </div>

                <div class="form-actions">
                  <button type="submit" class="btn btn-primary" [disabled]="submitting()">
                    {{
                      submitting()
                        ? 'Submitting flight details… this may take up to 30 seconds'
                        : currentTrip.flightDetails
                          ? 'Update Flight Details'
                          : 'Submit Flight Details'
                    }}
                  </button>
                  <a routerLink="/trips" class="btn btn-secondary">Back to Trips</a>
                </div>
              </form>
            </section>
          </div>
        }
      }
      @default {
        <p role="status">Redirecting…</p>
      }
    }
  `,
  styles: `
    .back-nav {
      margin: 0 0 1rem;
    }
    .detail-stack {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }
    .header-row,
    .form-header-row {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.75rem;
    }
    .header-row h2,
    .form-header-row h3 {
      margin: 0;
    }
    .form-header-row {
      margin-bottom: 1rem;
      align-items: center;
    }
    .sub {
      margin: 0.25rem 0 1rem;
      color: #4b5563;
    }
    .badge-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .trip-meta {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 0.65rem 1.25rem;
      margin: 0 0 1rem;
    }
    .trip-meta dt {
      font-size: 0.8rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: #4b5563;
    }
    .trip-meta dd {
      margin: 0.15rem 0 0;
      font-size: 0.95rem;
    }
    .confirmed-summary {
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      border-radius: 5px;
      padding: 0.75rem 0.9rem;
    }
    .confirmed-summary h3 {
      margin: 0 0 0.3rem;
      font-size: 0.95rem;
      color: #166534;
    }
    .confirmed-summary p {
      margin: 0.2rem 0;
    }
    .confirmed-comments {
      color: #374151;
      font-size: 0.9rem;
    }
    .banner-heading {
      margin: 0 0 0.25rem;
    }
    .banner-body {
      margin: 0;
    }
    .receipt-summary {
      margin-top: 0.65rem;
      padding-top: 0.65rem;
      border-top: 1px solid #86efac;
      font-size: 0.92rem;
    }
    .receipt-summary p {
      margin: 0.25rem 0;
    }
    .dry-run-note {
      color: #166534;
      font-style: italic;
      font-size: 0.85rem;
    }
    .flight-form {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .form-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 1rem;
    }
    .form-field {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
    }
    .form-field label {
      font-weight: 600;
      font-size: 0.95rem;
    }
    .form-field input,
    .form-field textarea {
      padding: 0.5rem 0.65rem;
      border: 1px solid #9ca3af;
      border-radius: 5px;
      background: #ffffff;
      color: #111827;
    }
    .form-field input[aria-invalid='true'],
    .form-field textarea[aria-invalid='true'] {
      border-color: #dc2626;
      background: #fef2f2;
    }
    .stepper {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .stepper .btn {
      width: 2.75rem;
      height: 2.75rem;
      padding: 0;
      font-size: 1.35rem;
      line-height: 1;
    }
    .stepper .btn:hover:not(:disabled) {
      background: #f3f4f6;
    }
    .stepper .btn[aria-disabled='true'] {
      cursor: not-allowed;
      opacity: 0.45;
    }
    .stepper output {
      min-width: 2.5rem;
      text-align: center;
      font-size: 1.15rem;
      font-weight: 600;
    }
    .comment-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      margin-bottom: 0.2rem;
    }
    .chip {
      padding: 0.3rem 0.7rem;
      border: 1px solid #6b7280;
      border-radius: 999px;
      background: #ffffff;
      color: #111827;
      font-size: 0.88rem;
    }
    .chip:hover:not(:disabled) {
      background: #f3f4f6;
    }
    .chip[aria-pressed='true'] {
      border-color: #1d4ed8;
      background: #dbeafe;
      color: #1e3a8a;
      font-weight: 600;
    }
    .chip[aria-pressed='true']::before {
      content: '✓ ';
      content: '✓ ' / '';
    }
    .field-hint {
      margin: 0;
      font-size: 0.85rem;
      color: #4b5563;
    }
    .field-error {
      margin: 0;
      font-size: 0.88rem;
      font-weight: 600;
      color: #991b1b;
    }
    .field-warning {
      margin: 0;
      font-size: 0.88rem;
      font-weight: 500;
      color: #92400e;
      background: #fffbeb;
      border: 1px solid #f59e0b;
      border-radius: 4px;
      padding: 0.35rem 0.55rem;
    }
    .form-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-top: 0.25rem;
    }
  `,
})
export class TripDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly authService = inject(AuthService);
  private readonly submissionService = inject(FlightSubmissionService);
  protected readonly tripsService = inject(TripsService);

  protected readonly uncertaintyMessage = PERSISTENT_UNCERTAINTY_MESSAGE;
  protected readonly airlineMaxLength = AIRLINE_MAX_LENGTH;
  protected readonly commentsMaxLength = COMMENTS_MAX_LENGTH;
  protected readonly airlines = AIRLINES;
  protected readonly commonComments = COMMON_COMMENTS;
  protected readonly minGuests = MIN_GUESTS;

  private readonly legId = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('legID') ?? '')),
    { initialValue: this.route.snapshot.paramMap.get('legID') ?? '' }
  );

  protected readonly trip = computed(() => {
    const id = this.legId();
    return id ? this.tripsService.findTrip(id) : undefined;
  });

  protected readonly statusViewForTrip = computed(() => {
    const current = this.trip();
    if (!current) {
      return null;
    }
    return getTripCardStatusView(
      current,
      this.tripsService.nowMs(),
      this.tripsService.localToday()
    );
  });

  // Form field signals
  protected readonly airline = signal('');
  protected readonly flightNumber = signal('');
  protected readonly numOfGuests = signal(MIN_GUESTS);
  protected readonly comments = signal('');

  // Date and time use form controls instead of [value] bindings. While one segment is being edited,
  // the browser reports an incomplete value as '', and writing that '' back would erase the others.
  protected readonly arrivalDateControl = new FormControl('', { nonNullable: true });
  protected readonly arrivalTimeControl = new FormControl('', { nonNullable: true });
  private readonly arrivalDate = toSignal(this.arrivalDateControl.valueChanges, {
    initialValue: '',
  });
  private readonly arrivalTime = toSignal(this.arrivalTimeControl.valueChanges, {
    initialValue: '',
  });

  protected readonly roomCapacity = computed(() => {
    const current = this.trip();
    return current ? getRoomCapacity(current.roomType) : null;
  });
  protected readonly maxGuests = computed(() =>
    Math.min(this.roomCapacity() ?? MAX_GUESTS, MAX_GUESTS)
  );

  protected readonly fieldErrors = signal<FlightInfoFieldErrors>({});
  protected readonly submitting = signal(false);
  protected readonly feedbackBanner = signal<OutcomeFeedbackBanner | null>(null);
  protected readonly resetNotice = signal<string | null>(null);

  protected readonly canResetToConfirmed = computed(() => {
    const current = this.trip();
    return Boolean(current?.flightDetails && current?.lastAttemptedFlightDetails);
  });

  protected readonly arrivalDateSoftWarning = computed(() => {
    const current = this.trip();
    const entered = this.arrivalDate().trim();
    if (!current || !isValidIsoCalendarDate(entered)) {
      return null;
    }
    if (entered < this.tripsService.localToday() || entered > current.departureDate) {
      return null;
    }
    if (entered !== current.arrivalDate) {
      return `Note: This arrival date (${entered}) differs from your scheduled resort check-in date (${current.arrivalDate}).`;
    }
    return null;
  });

  protected readonly numOfGuestsSoftWarning = computed(() => {
    const current = this.trip();
    const count = this.numOfGuests();
    if (!current || count === current.numInParty) {
      return null;
    }
    return `Note: Guest count (${count}) differs from the ${current.numInParty} guest(s) on your reservation.`;
  });

  protected readonly arrivalDateDescribedBy = computed(() => {
    const ids: string[] = [];
    if (this.fieldErrors().arrivalDate) {
      ids.push('err-arrival-date');
    }
    if (this.arrivalDateSoftWarning()) {
      ids.push('warn-arrival-date');
    }
    return ids.length > 0 ? ids.join(' ') : null;
  });

  protected readonly numGuestsDescribedBy = computed(() => {
    const ids: string[] = [];
    if (this.fieldErrors().numOfGuests) {
      ids.push('err-num-guests');
    }
    if (this.roomCapacity()) {
      ids.push('hint-num-guests');
    }
    if (this.numOfGuestsSoftWarning()) {
      ids.push('warn-num-guests');
    }
    return ids.length > 0 ? ids.join(' ') : null;
  });

  // The account and trip the form belongs to. Trip numbers alone are not unique across accounts.
  private formOwnerKey: string | null = null;
  private formPopulated = false;
  private latestRequestSeq = 0;
  // The airline code last filled in for the guest, so it can follow a change of airline
  private suggestedCode = '';

  constructor() {
    inject(DestroyRef).onDestroy(() => this.discardPendingResponse());

    effect(() => {
      const locked = this.submitting();
      for (const control of [this.arrivalDateControl, this.arrivalTimeControl]) {
        if (locked) {
          control.disable({ emitEvent: false });
        } else {
          control.enable({ emitEvent: false });
        }
      }
    });

    effect(() => {
      // Switching account in another tab, or moving straight to another trip, reuses this component.
      // TripsService has already dropped the previous account's trips by now: its effect is a root
      // effect, and those run before component effects.
      const ownerKey = `${this.authService.user()?.uid ?? ''}/${this.legId()}`;
      if (ownerKey !== this.formOwnerKey) {
        this.formOwnerKey = ownerKey;
        this.formPopulated = false;
        this.discardPendingResponse();
        this.submitting.set(false);
      }

      const status = this.tripsService.status();
      if (status === 'empty') {
        void this.router.navigate(['/no-trips'], { replaceUrl: true });
        return;
      }
      if (status === 'ready') {
        const current = this.trip();
        if (!current) {
          void this.router.navigate(['/trips'], { replaceUrl: true });
          return;
        }
        if (!this.formPopulated) {
          this.formPopulated = true;
          untracked(() => {
            this.populateFormFromTrip(current);
            this.fieldErrors.set({});
            this.feedbackBanner.set(null);
            this.resetNotice.set(null);
          });
        }
      }
    });
  }

  protected onAirlineInput(event: Event): void {
    this.airline.set((event.target as HTMLInputElement).value);
    this.clearFieldError('airline');
    this.completeFlightNumber();
  }

  protected onFlightNumberFocus(event: Event): void {
    // Tabbing in selects the whole value, so typing the number would replace the suggested code
    const input = event.target as HTMLInputElement;
    if (input.value !== '' && input.value === this.suggestedCode) {
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  protected onFlightNumberInput(event: Event): void {
    this.flightNumber.set((event.target as HTMLInputElement).value);
    this.clearFieldError('flightNumber');
  }

  /** Tidies the flight number and adds the chosen airline's code if the guest hasn't typed one. */
  protected completeFlightNumber(): void {
    const typed = normalizeFlightNumber(this.flightNumber());
    const code = findAirlineCode(this.airline());
    const completed = applyAirlineCode(typed, this.suggestedCode, code);
    if (completed !== typed) {
      this.suggestedCode = code;
      this.clearFieldError('flightNumber');
    }
    this.flightNumber.set(completed);
  }

  /** Stays between 1 and the room's limit. Saved details above the limit drop straight to it. */
  protected changeGuests(step: 1 | -1): void {
    const count = this.numOfGuests();
    if (step === 1 && count >= this.maxGuests()) {
      return;
    }
    this.numOfGuests.set(Math.min(Math.max(count + step, MIN_GUESTS), this.maxGuests()));
    this.clearFieldError('numOfGuests');
  }

  protected canToggleComment(phrase: string): boolean {
    const comments = this.comments();
    return (
      comments.includes(phrase) || toggleComment(comments, phrase).length <= COMMENTS_MAX_LENGTH
    );
  }

  protected onCommentChipClick(phrase: string): void {
    this.comments.set(toggleComment(this.comments(), phrase));
    this.clearFieldError('comments');
  }

  protected onCommentsInput(event: Event): void {
    this.comments.set((event.target as HTMLTextAreaElement).value);
    this.clearFieldError('comments');
  }

  protected onResetToConfirmed(): void {
    const current = this.trip();
    if (!current?.flightDetails || this.submitting()) {
      return;
    }
    this.applyPayloadToForm(current.flightDetails);
    this.fieldErrors.set({});
    this.feedbackBanner.set(null);
    this.resetNotice.set('Form reset to your currently confirmed flight details.');
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    const current = this.trip();
    if (!current || this.submitting()) {
      return;
    }

    this.resetNotice.set(null);
    this.completeFlightNumber();
    const localToday = this.tripsService.localToday();

    const validation = validateFlightInfoInput(
      {
        airline: this.airline(),
        flightNumber: this.flightNumber(),
        arrivalDate: this.arrivalDate(),
        arrivalTime: this.arrivalTime(),
        numOfGuests: this.numOfGuests(),
        comments: this.comments(),
      },
      {
        minDate: localToday,
        maxDate: current.departureDate,
        maxGuests: this.roomCapacity(),
      }
    );

    if (!validation.valid) {
      this.fieldErrors.set(validation.fieldErrors);
      this.feedbackBanner.set(null);
      this.focusFirstInvalidField(validation.fieldErrors);
      return;
    }

    // Sync canonical normalized values (e.g. "aa 100" -> "AA100") immediately
    const cleanPayload = validation.payload;
    this.applyPayloadToForm(cleanPayload);
    this.fieldErrors.set({});
    this.feedbackBanner.set(null);

    const focusedAtSubmit = document.activeElement;
    const requestSeq = ++this.latestRequestSeq;
    this.submitting.set(true);

    try {
      const result = await this.submissionService.submitFlightInfo(
        current.legID,
        cleanPayload
      );

      // Ignore responses that no longer belong to the form on screen (newer submission, other
      // account or trip, or the page was left)
      if (requestSeq !== this.latestRequestSeq) {
        return;
      }

      switch (result.kind) {
        case 'validation_error':
          this.fieldErrors.set(result.fieldErrors);
          break;

        case 'unauthenticated':
          this.feedbackBanner.set({
            tone: 'danger',
            heading: 'Sign-in required',
            message: result.message,
          });
          break;

        case 'permission_denied':
          this.feedbackBanner.set({
            tone: 'danger',
            heading: 'Reservation unavailable',
            message: result.message,
          });
          break;

        case 'transport_error':
          this.feedbackBanner.set({
            tone: 'warning',
            heading: 'Connection interrupted',
            message: result.message,
          });
          break;

        case 'outcome':
          this.applyOutcomeBanner(result.outcome, result.mode, cleanPayload);
          break;
      }
    } finally {
      if (requestSeq === this.latestRequestSeq) {
        this.submitting.set(false);
        this.restoreFocusAfterSubmit(focusedAtSubmit);
      }
    }
  }

  private applyOutcomeBanner(
    outcome: SubmitFlightInfoOutcome,
    mode: SubmissionMode | undefined,
    submittedPayload: FlightInfoPayload
  ): void {
    switch (outcome) {
      case 'submitted':
        this.feedbackBanner.set({
          tone: 'success',
          heading: 'Flight details confirmed',
          message:
            'Your arrival flight information has been submitted so the resort can coordinate your airport pickup.',
          outcome,
          mode,
          submittedPayload,
        });
        break;

      case 'upstream_auth_error':
        this.feedbackBanner.set({
          tone: 'danger',
          heading: 'Submission could not be authenticated',
          message:
            'Server configuration error authenticating with the reservation service. Your draft is saved—please contact support.',
          outcome,
          mode,
        });
        break;

      case 'upstream_error':
        this.feedbackBanner.set({
          tone: 'danger',
          heading: 'Submission failed',
          message:
            "We couldn't complete your submission. Your draft is saved—please review and try again.",
          outcome,
          mode,
        });
        break;

      case 'uncertain_timeout':
        this.feedbackBanner.set({
          tone: 'warning',
          heading: 'Delivery uncertain',
          message:
            "We didn't receive confirmation within 30 seconds (or the upstream service had an interruption), so your flight details may or may not have been received. Your draft is saved—you may resubmit below if needed.",
          outcome,
          mode,
        });
        break;

      case 'already_in_progress':
        this.feedbackBanner.set({
          tone: 'info',
          heading: 'Submission already in progress',
          message: 'A submission for this trip is already in progress—please wait.',
          outcome,
          mode,
        });
        break;

      case 'superseded':
        this.feedbackBanner.set({
          tone: 'info',
          heading: 'Submission replaced',
          message: 'This attempt was replaced by a newer submission.',
          outcome,
          mode,
        });
        break;
    }
  }

  private populateFormFromTrip(trip: InternationalTripDoc): void {
    // Edit mode: prefer lastAttemptedFlightDetails over confirmed flightDetails.
    // Create mode: prefer lastAttemptedFlightDetails if present, else pre-fill arrivalDate & numInParty.
    const source = trip.lastAttemptedFlightDetails ?? trip.flightDetails;
    if (source) {
      this.applyPayloadToForm(source);
      return;
    }

    const localToday = this.tripsService.localToday();
    const defaultArrivalDate = trip.arrivalDate >= localToday ? trip.arrivalDate : localToday;
    this.airline.set('');
    this.flightNumber.set('');
    this.arrivalDateControl.setValue(defaultArrivalDate);
    this.arrivalTimeControl.setValue('');
    this.numOfGuests.set(trip.numInParty);
    this.comments.set('');
    this.suggestedCode = '';
  }

  private applyPayloadToForm(payload: FlightInfoPayload): void {
    this.airline.set(payload.airline);
    this.flightNumber.set(payload.flightNumber);
    this.arrivalDateControl.setValue(payload.arrivalDate);
    this.arrivalTimeControl.setValue(payload.arrivalTime);
    this.numOfGuests.set(payload.numOfGuests);
    this.comments.set(payload.comments ?? '');
    this.suggestedCode = '';
  }

  protected clearFieldError(field: keyof FlightInfoFieldErrors): void {
    const current = this.fieldErrors();
    if (!current[field]) {
      return;
    }
    const next = { ...current };
    delete next[field];
    this.fieldErrors.set(next);
  }

  private discardPendingResponse(): void {
    this.latestRequestSeq += 1;
  }

  /**
   * Locking the form while it submits drops keyboard focus. Once the unlocked form has rendered,
   * move focus to the first rejected field, or to the outcome banner.
   */
  private restoreFocusAfterSubmit(focusedAtSubmit: Element | null): void {
    afterNextRender(
      () => {
        const active = document.activeElement;
        const focusWasLost = !active || active === document.body || active.matches(':disabled');
        if (!focusWasLost && active !== focusedAtSubmit) {
          return; // The user moved to something else while waiting, such as a link.
        }
        if (this.focusFirstInvalidField(this.fieldErrors())) {
          return;
        }
        const host = this.hostRef.nativeElement;
        const target =
          host.querySelector<HTMLElement>('[data-testid="outcome-banner"]') ??
          host.querySelector<HTMLElement>('button[type="submit"]');
        target?.focus();
      },
      { injector: this.injector }
    );
  }

  private focusFirstInvalidField(errors: FlightInfoFieldErrors): boolean {
    const fieldOrder: Array<[keyof FlightInfoFieldErrors, string]> = [
      ['airline', '#field-airline'],
      ['flightNumber', '#field-flight-number'],
      ['arrivalDate', '#field-arrival-date'],
      ['arrivalTime', '#field-arrival-time'],
      ['numOfGuests', '#guests-decrease'],
      ['comments', '#field-comments'],
    ];
    for (const [key, selector] of fieldOrder) {
      if (errors[key]) {
        const el = this.hostRef.nativeElement.querySelector<HTMLElement>(selector);
        el?.focus();
        return true;
      }
    }
    return false;
  }
}
