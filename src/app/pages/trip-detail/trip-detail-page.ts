import {
  afterNextRender,
  Component,
  computed,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import type { InternationalTripDoc } from '../../../../shared/flight-info.schema';
import { AuthService } from '../../core/auth-service';
import { isFocusLost } from '../../core/focus';
import { OPEN_FLIGHT_FORM } from '../../core/open-flight-form';
import { getResortToday } from '../../core/resort-today';
import { TripsService } from '../../core/trips-service';
import { FlightForm } from './flight-form';
import {
  EMPTY_FLIGHT_FORM,
  fromTrip,
  hasSettledFlight,
  matchesTrip,
  type FlightFormValue,
} from './flight-form-value';
import { PickupChoice } from './pickup-choice';
import { TripSummary } from './trip-summary';
import { followTrip, openTrip, type TripView, type TripViewMode } from './trip-view';
import { toFormKey, UnsentFlightsService } from './unsent-flights-service';

interface ViewSource {
  readonly key: string;
  readonly trip: InternationalTripDoc | undefined;
}

/** Shows the flight the resort has for a trip, or the form when there is something to send. */
@Component({
  selector: 'app-trip-detail-page',
  imports: [FlightForm, PickupChoice, RouterLink, TripSummary],
  templateUrl: './trip-detail-page.html',
  styleUrl: './trip-detail-page.css',
})
export class TripDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  private readonly unsentFlights = inject(UnsentFlightsService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  protected readonly tripsService = inject(TripsService);

  private readonly legID = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('legID') ?? '')),
    { initialValue: '' },
  );
  protected readonly trip = computed(() => this.tripsService.findTrip(this.legID()));
  private readonly resortToday = computed(() =>
    getResortToday(this.trip()?.resortName, this.tripsService.nowMs()),
  );

  /** The account and trip the form belongs to. */
  protected readonly formKey = computed(() =>
    toFormKey(this.authService.user()?.uid, this.legID()),
  );

  /** The guest followed a link that says "Edit". */
  private readonly startsInForm =
    this.router.currentNavigation()?.extras.info === OPEN_FLIGHT_FORM;
  /** Starts over for another account or trip, and after the trips had to be loaded again. */
  private readonly view = linkedSignal<ViewSource, TripView | null>({
    source: () => ({ key: this.formKey(), trip: this.trip() }),
    computation: ({ key, trip }, previous) => {
      if (!trip) {
        return null;
      }
      const today = untracked(this.resortToday);
      const unsent = this.unsentFlights.get(key);
      const before = previous?.source.key === key ? previous.source.trip : undefined;
      return previous?.value && before
        ? followTrip(previous.value, before, trip, unsent !== undefined, today)
        : openTrip(trip, unsent, today, this.startsInForm);
    },
  });
  private readonly mode = computed<TripViewMode>(() => this.view()?.mode ?? 'details');
  protected readonly formValue = computed(() => this.view()?.form ?? EMPTY_FLIGHT_FORM);
  protected readonly isFormOpen = computed(() => this.mode() === 'edit' || this.mode() === 'form');
  protected readonly wasJustSent = computed(() => this.mode() === 'sent');

  /** Left out when the form already shows the same flight. */
  protected readonly confirmedFlight = computed(() => {
    const trip = this.trip();
    if (!trip || trip.pickupDeclined || this.mode() === 'edit') {
      return null;
    }
    // The answer can arrive before the trip itself is updated
    return this.wasJustSent() ? this.formValue() : trip.flightDetails;
  });
  private readonly storedConfirmationNumber = computed(
    () => this.trip()?.flightConfirmationNumber ?? null,
  );
  /** Also set from the answer, for the same reason. Follows the trip again once that changes. */
  protected readonly flightConfirmationNumber = linkedSignal(this.storedConfirmationNumber);
  protected readonly canCancel = computed(() => {
    const trip = this.trip();
    return this.mode() === 'edit' || (trip !== undefined && hasSettledFlight(trip));
  });

  private readonly flightForm = viewChild(FlightForm);
  private readonly editButton = viewChild<ElementRef<HTMLButtonElement>>('editButton');
  /** With the confirmed flight, in the form, or in a card of its own once no pickup is needed. */
  private readonly pickupChoice = viewChild(PickupChoice);
  private usedPickupChoice: PickupChoice | undefined;

  constructor() {
    effect(() => {
      const status = this.tripsService.status();
      if (status === 'empty') {
        void this.router.navigate(['/no-trips'], { replaceUrl: true });
      } else if (status === 'ready' && !this.trip()) {
        void this.router.navigate(['/trips'], { replaceUrl: true });
      }
    });
    effect(() => {
      const trip = this.trip();
      if (trip && matchesTrip(this.formValue(), trip, this.resortToday())) {
        this.unsentFlights.forget(this.formKey());
      }
    });
    // Choosing replaces the button that was used, so keyboard focus moves on to the new one
    effect(() => {
      const choice = this.pickupChoice();
      if (choice && this.usedPickupChoice && choice !== this.usedPickupChoice) {
        this.usedPickupChoice = undefined;
        if (isFocusLost(this.document)) {
          choice.focus();
        }
      }
    });
  }

  protected rememberPickupChoice(): void {
    this.usedPickupChoice = this.pickupChoice();
  }

  /** Only runs for changes made in the form, so an untouched form never counts as unsent. */
  protected changeForm(form: FlightFormValue): void {
    this.view.update((view) => view && { ...view, form });
    this.unsentFlights.keep(this.formKey(), form);
  }

  protected showConfirmation(flightConfirmationNumber: string | null): void {
    this.flightConfirmationNumber.set(flightConfirmationNumber);
    this.view.update((view) => view && { ...view, mode: 'sent' });
  }

  protected edit(trip: InternationalTripDoc): void {
    this.view.set({ mode: 'edit', form: fromTrip(trip, this.resortToday()) });
    this.afterRender(() => this.flightForm()?.focus());
  }

  protected cancelEdit(trip: InternationalTripDoc): void {
    this.unsentFlights.forget(this.formKey());
    this.view.set({ mode: 'details', form: fromTrip(trip, this.resortToday()) });
    this.afterRender(() => this.editButton()?.nativeElement.focus());
  }

  private afterRender(callback: () => void): void {
    afterNextRender(callback, { injector: this.injector });
  }
}
