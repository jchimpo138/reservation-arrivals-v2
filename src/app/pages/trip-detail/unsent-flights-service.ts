import { DestroyRef, DOCUMENT, inject, Service } from '@angular/core';
import { AuthService } from '../../core/auth-service';
import { TripsService } from '../../core/trips-service';
import type { FlightFormValue } from './flight-form-value';

/** The account and trip that a flight form belongs to. */
export function toFormKey(uid: string | undefined, legID: string): string {
  return `${uid ?? ''}/${legID}`;
}

/**
 * What guests entered in the flight form but haven't sent, by account and trip, so that visiting
 * another page doesn't lose it. Held in memory only: reloading or closing the site clears it, so the
 * browser asks first.
 */
@Service()
export class UnsentFlightsService {
  private readonly authService = inject(AuthService);
  private readonly tripsService = inject(TripsService);
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly values = new Map<string, FlightFormValue>();

  private readonly askBeforeClosing = (event: BeforeUnloadEvent): void => {
    const uid = this.authService.user()?.uid;
    const hasUnsent = this.tripsService
      .trips()
      .some(
        ({ legID, pickupDeclined }) => !pickupDeclined && this.values.has(toFormKey(uid, legID)),
      );
    if (hasUnsent) {
      event.preventDefault();
    }
  };

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopAsking());
  }

  get(formKey: string): FlightFormValue | undefined {
    return this.values.get(formKey);
  }

  keep(formKey: string, value: FlightFormValue): void {
    this.values.set(formKey, value);
    this.window?.addEventListener('beforeunload', this.askBeforeClosing);
  }

  forget(formKey: string): void {
    this.values.delete(formKey);
    if (this.values.size === 0) {
      this.stopAsking();
    }
  }

  /** Browsers can't bring a closed page back as quickly while it listens for this. */
  private stopAsking(): void {
    this.window?.removeEventListener('beforeunload', this.askBeforeClosing);
  }
}
