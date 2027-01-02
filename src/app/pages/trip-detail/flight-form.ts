import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  model,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  disabled,
  form,
  FormField,
  FormRoot,
  MAX_LENGTH,
  metadata,
  REQUIRED,
  submit,
  validateTree,
  type FieldTree,
  type TreeValidationResult,
  type ValidationError,
} from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import {
  AIRLINE_MAX_LENGTH,
  COMMENTS_MAX_LENGTH,
  formatDisplayDate,
  getRoomCapacity,
  MAX_GUESTS,
  normalizeFlightNumber,
  validateFlightInfoInput,
  type FlightInfoFieldErrors,
  type FlightInfoPayload,
  type InternationalTripDoc,
} from '../../../../shared/flight-info.schema';
import {
  FlightSubmissionService,
  type FlightSubmissionCallResult,
} from '../../core/flight-submission-service';
import { isFocusLost } from '../../core/focus';
import { getResortToday } from '../../core/resort-today';
import { isSubmissionRunning } from '../../core/trip-status';
import { TripsService } from '../../core/trips-service';
import { WakeUpService } from '../../core/wake-up-service';
import { applyAirlineCode, findAirlineCode } from './airline-codes';
import { AirlineFields } from './airline-fields';
import { CommentsField } from './comments-field';
import { fromPayload, isConfirmed, matchesTrip, type FlightFormValue } from './flight-form-value';
import { FlightReviewDialog } from './flight-review-dialog';
import { GuestStepper } from './guest-stepper';
import { OutcomeBanner } from './outcome-banner';
import { describeSubmission } from './submission-feedback';

const FIELD_NAMES = [
  'airline',
  'flightNumber',
  'arrivalDate',
  'arrivalTime',
  'numOfGuests',
  'comments',
] as const satisfies ReadonlyArray<keyof FlightFormValue>;

const FIELD_LABELS: Readonly<Record<(typeof FIELD_NAMES)[number], string>> = {
  airline: 'Airline',
  flightNumber: 'Flight Number',
  arrivalDate: 'Arrival Date',
  arrivalTime: 'Arrival Time',
  numOfGuests: 'Number of Guests',
  comments: 'Comments',
};

/** Browsers don't say what is missing from a half-typed date or time, so these have no message. */
const INCOMPLETE_MESSAGES: FlightInfoFieldErrors = {
  arrivalDate: 'Arrival date is required.',
  arrivalTime: 'Arrival time is required.',
};

/** Flights that land before this often leave the evening before, so their date is easy to mix up. */
const EARLY_MORNING_END = '05:00';

interface AnsweredSubmission {
  readonly result: FlightSubmissionCallResult;
  readonly payload: FlightInfoPayload;
}

/** Whether the trip can still show that the details arrived after all. */
function isUnsettled(result: FlightSubmissionCallResult): boolean {
  return (
    result.kind === 'transport_error' ||
    (result.kind === 'outcome' &&
      ['submitted_not_recorded', 'uncertain_timeout', 'already_in_progress', 'superseded'].includes(
        result.outcome,
      ))
  );
}

function joinIds(...ids: Array<string | false>): string | null {
  return ids.filter(Boolean).join(' ') || null;
}

/** Collects one trip's arrival flight and sends it to the resort. The page puts the pickup choice in. */
@Component({
  selector: 'app-flight-form',
  imports: [
    AirlineFields,
    CommentsField,
    FlightReviewDialog,
    FormField,
    FormRoot,
    GuestStepper,
    OutcomeBanner,
    RouterLink,
  ],
  host: {
    '(document:pointerdown)': 'isPressing.set($event.button === 0)',
    '(document:pointerup)': 'isPressing.set(false)',
    '(document:pointercancel)': 'isPressing.set(false)',
  },
  templateUrl: './flight-form.html',
  styleUrl: './flight-form.css',
})
export class FlightForm implements OnInit {
  private readonly submissionService = inject(FlightSubmissionService);
  private readonly tripsService = inject(TripsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly wakeUpService = inject(WakeUpService);

  readonly trip = input.required<InternationalTripDoc>();
  readonly value = model.required<FlightFormValue>();
  /** There is a confirmed flight to go back to. */
  readonly canCancel = input(false);
  /** The resort has the details as they are in the form. Carries their confirmation number. */
  readonly confirmed = output<string | null>();
  readonly cancelled = output<void>();

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly outcomeBanner = viewChild(OutcomeBanner);
  private readonly submitButton = viewChild.required<ElementRef<HTMLButtonElement>>('submitButton');

  protected readonly resortToday = computed(() =>
    getResortToday(this.trip().resortName, this.tripsService.nowMs()),
  );
  protected readonly roomCapacity = computed(() => getRoomCapacity(this.trip().roomType));
  protected readonly maxGuests = computed(() =>
    Math.min(this.roomCapacity() ?? MAX_GUESTS, MAX_GUESTS),
  );

  /**
   * The same rules the server applies, with the same messages. Only the earliest date can be a day
   * later here, because the server accepts any date that isn't over everywhere yet.
   */
  private readonly validation = computed(() => {
    const value = this.value();
    return validateFlightInfoInput(
      {
        ...value,
        // A bare number is fine with a listed airline: its code is added on leaving the field
        flightNumber: applyAirlineCode(
          normalizeFlightNumber(value.flightNumber),
          '',
          findAirlineCode(value.airline),
        ),
      },
      {
        minDate: this.resortToday(),
        maxDate: this.trip().departureDate,
        maxGuests: this.roomCapacity(),
      },
    );
  });

  protected readonly flightForm: FieldTree<FlightFormValue> = form(
    this.value,
    (path) => {
      disabled(path, { when: ({ state }) => state.submitting() });
      // Only sets the inputs' attributes. The shared rules below do the checking.
      for (const field of [path.airline, path.flightNumber, path.arrivalDate, path.arrivalTime]) {
        metadata(field, REQUIRED, () => true);
      }
      metadata(path.airline, MAX_LENGTH, () => AIRLINE_MAX_LENGTH);
      metadata(path.comments, MAX_LENGTH, () => COMMENTS_MAX_LENGTH);
      validateTree(path, () => {
        const validation = this.validation();
        return validation.valid ? [] : this.toFormErrors(validation.fieldErrors);
      });
    },
    {
      submission: {
        action: async () => this.openReview(),
        onInvalid: () => this.showProblems(),
      },
    },
  );

  /** What the guest is asked to check before it is sent, tidied up, such as "aa 100" to "AA100". */
  protected readonly review = signal<FlightInfoPayload | null>(null);

  protected readonly isPressing = signal(false);
  /**
   * The fields that the guest has left. Waits while the mouse button is down: pressing a button leaves
   * the field before, whose error would push that button away from the pointer, and the click is lost.
   */
  private readonly leftFields = linkedSignal<
    { isPressing: boolean; names: ReadonlyArray<keyof FlightFormValue> },
    ReadonlyArray<keyof FlightFormValue>
  >({
    source: () => ({
      isPressing: this.isPressing(),
      names: FIELD_NAMES.filter((name) => this.flightForm[name]().touched()),
    }),
    computation: ({ isPressing, names }, previous) =>
      isPressing && previous ? previous.value : names,
  });

  /**
   * Fields show their error once the guest leaves them or tries to submit. `dirty()` would be too
   * early: Angular sets it on date and time fields as soon as they appear.
   */
  private readonly showErrors = signal(false);
  protected readonly errors = computed<FlightInfoFieldErrors>(() => {
    const messages: FlightInfoFieldErrors = {};
    const forceAll = this.showErrors();
    const formError = this.flightForm().errors()[0]?.message;
    if (forceAll && formError) {
      messages.legID = formError;
    }
    for (const name of FIELD_NAMES) {
      if (forceAll || this.leftFields().includes(name)) {
        const error = this.flightForm[name]().errors()[0];
        messages[name] = error && (error.message ?? INCOMPLETE_MESSAGES[name]);
      }
    }
    return messages;
  });

  /**
   * A screen reader reads out a problem as the guest leaves the field. After submitting, the summary
   * says what to fix instead, because several alerts would talk over each other.
   */
  protected readonly fieldErrorRole = computed(() => (this.showErrors() ? null : 'alert'));

  /** Missing or invalid field labels shown in the submit error summary after an invalid submit. */
  protected readonly invalidFieldLabels = computed(() => {
    if (!this.showErrors()) {
      return [];
    }
    const messages = this.errors();
    return FIELD_NAMES.filter((name) => Boolean(messages[name])).map((name) => FIELD_LABELS[name]);
  });

  protected readonly missingFieldsMessage = computed(() => {
    const labels = this.invalidFieldLabels();
    if (labels.length === 0) {
      return null;
    }
    if (labels.length === 1) {
      return `Please complete or fix ${labels[0]} before submitting.`;
    }
    const list = `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;
    return `Please complete or fix the following fields before submitting: ${list}.`;
  });

  protected isFieldValid(name: (typeof FIELD_NAMES)[number]): boolean {
    const field = this.flightForm[name]();
    const raw = field.value();
    const hasValue = typeof raw === 'string' ? raw.trim().length > 0 : true;
    return hasValue && field.errors().length === 0;
  }

  private readonly isRunning = computed(() =>
    isSubmissionRunning(this.trip(), this.tripsService.nowMs()),
  );
  private readonly answered = signal<AnsweredSubmission | null>(null);
  /** Follows the trip, so nothing outlasts the submission it is about or the resort's own answer. */
  protected readonly feedback = computed(() => {
    const answered = this.answered();
    if (!answered) {
      return null;
    }
    const { result, payload } = answered;
    return describeSubmission(
      isUnsettled(result) && isConfirmed(payload, this.trip())
        ? { kind: 'outcome', outcome: 'submitted' }
        : result,
      this.isRunning(),
    );
  });
  protected readonly wasReset = signal(false);

  /** Until the next submission, tells returning guests that what they see was never sent. */
  private readonly openedUnsent = signal(false);
  private readonly isSaved = computed(() =>
    matchesTrip(this.value(), this.trip(), this.resortToday()),
  );
  /** Still true when the guest comes back later, until they change something. */
  private readonly holdsUnconfirmedDetails = computed(
    () => this.trip().lastAttemptedFlightDetails !== null && !this.isRunning() && this.isSaved(),
  );
  protected readonly showsKeptDetails = computed(() => this.openedUnsent() && !this.isSaved());

  protected readonly canReset = computed(
    () =>
      !this.canCancel() &&
      Boolean(this.trip().flightDetails && this.trip().lastAttemptedFlightDetails),
  );
  protected readonly submitLabel = computed(() => {
    if (this.flightForm().submitting()) {
      return 'Submitting flight details…';
    }
    if (this.feedback()?.offersSendAgain || this.holdsUnconfirmedDetails()) {
      return 'Send Again';
    }
    return this.trip().flightDetails ? 'Update Flight Details' : 'Submit Flight Details';
  });

  protected readonly arrivalDateWarning = computed(() => {
    const entered = this.value().arrivalDate;
    const checkIn = this.trip().arrivalDate;
    if (entered === checkIn || this.flightForm.arrivalDate().invalid()) {
      return null;
    }
    return `Note: This arrival date (${formatDisplayDate(entered)}) differs from your scheduled resort check-in date (${formatDisplayDate(checkIn)}).`;
  });
  protected readonly arrivalTimeWarning = computed(() => {
    const { arrivalDate, arrivalTime } = this.value();
    if (
      arrivalTime >= EARLY_MORNING_END ||
      this.flightForm.arrivalTime().invalid() ||
      this.flightForm.arrivalDate().invalid()
    ) {
      return null;
    }
    return `Note: That is early in the morning of ${formatDisplayDate(arrivalDate)}. Please check that this is the day your flight lands, not the day it leaves.`;
  });
  protected readonly numOfGuestsWarning = computed(() => {
    const count = this.value().numOfGuests;
    const { numInParty } = this.trip();
    return count === numInParty
      ? null
      : `Note: Guest count (${count}) differs from the ${numInParty} guest(s) on your reservation.`;
  });

  protected readonly arrivalDateDescribedBy = computed(() =>
    joinIds(
      !!this.errors().arrivalDate && 'err-arrival-date',
      !!this.arrivalDateWarning() && 'warn-arrival-date',
    ),
  );
  protected readonly arrivalTimeDescribedBy = computed(() =>
    joinIds(
      !!this.errors().arrivalTime && 'err-arrival-time',
      !!this.arrivalTimeWarning() && 'warn-arrival-time',
      'hint-arrival-time',
    ),
  );
  protected readonly numOfGuestsDescribedBy = computed(() =>
    joinIds(
      !!this.errors().numOfGuests && 'err-num-guests',
      !!this.roomCapacity() && 'hint-num-guests',
      !!this.numOfGuestsWarning() && 'warn-num-guests',
    ),
  );

  ngOnInit(): void {
    this.openedUnsent.set(!this.isSaved());
    this.wakeUpService.wake('submitFlightInfo'); // Ready by the time the form is filled in
  }

  focus(): void {
    this.heading().nativeElement.focus();
  }

  protected resetToConfirmed(): void {
    const confirmed = this.trip().flightDetails;
    if (confirmed) {
      this.clearMessages();
      this.flightForm().reset(fromPayload(confirmed));
      this.wasReset.set(true);
    }
  }

  private openReview(): void {
    const validation = this.validation();
    if (validation.valid) {
      this.review.set(validation.payload);
    }
  }

  /** Checks the form again, because its arrival date can be over by now. */
  protected async sendReviewed(payload: FlightInfoPayload): Promise<void> {
    this.review.set(null);
    await submit(this.flightForm, {
      action: () => this.sendToResort(payload),
      onInvalid: () => this.showProblems(),
    });
  }

  private async sendToResort(payload: FlightInfoPayload): Promise<TreeValidationResult> {
    this.clearMessages();
    this.value.set(fromPayload(payload));

    const focusedAtSubmit = this.document.activeElement;
    const result = await this.submissionService.submitFlightInfo(this.trip().legID, payload);
    if (this.destroyRef.destroyed) {
      return []; // The guest left, or the trip already showed that the details arrived
    }
    if (result.kind === 'outcome' && result.outcome === 'submitted') {
      this.confirmed.emit(result.flightConfirmationNumber ?? null);
      return [];
    }

    this.restoreFocus(focusedAtSubmit);
    const errors = result.kind === 'validation_error' ? this.toFormErrors(result.fieldErrors) : [];
    if (errors.length > 0) {
      this.showErrors.set(true);
    } else {
      this.answered.set({ result, payload });
    }
    return errors;
  }

  /** Attaches each message to its field, and one about the trip itself to the form as a whole. */
  private toFormErrors(messages: FlightInfoFieldErrors): ValidationError.WithOptionalFieldTree[] {
    const errors = FIELD_NAMES.filter((name) => messages[name]).map((name) => ({
      kind: 'flightInfo',
      message: messages[name],
      fieldTree: this.flightForm[name] as FieldTree<unknown>,
    }));
    return messages.legID
      ? [...errors, { kind: 'flightInfo', message: messages.legID, fieldTree: this.flightForm }]
      : errors;
  }

  private showProblems(): void {
    this.clearMessages();
    this.showErrors.set(true);
    this.focusFirstError();
  }

  private clearMessages(): void {
    this.showErrors.set(false);
    this.answered.set(null);
    this.wasReset.set(false);
    this.openedUnsent.set(false);
  }

  private focusFirstError(): boolean {
    const [first] = this.flightForm().errorSummary();
    first?.fieldTree().focusBoundControl();
    return first !== undefined;
  }

  /**
   * Locking the form while it submits drops keyboard focus. Once the unlocked form has rendered,
   * this moves it to the first rejected field, or to the outcome.
   */
  private restoreFocus(focusedAtSubmit: Element | null): void {
    afterNextRender(
      () => {
        if (!isFocusLost(this.document) && this.document.activeElement !== focusedAtSubmit) {
          return; // The guest moved to something else while waiting, such as a link
        }
        if (!this.focusFirstError()) {
          (this.outcomeBanner() ?? this.submitButton().nativeElement).focus();
        }
      },
      { injector: this.injector },
    );
  }
}
