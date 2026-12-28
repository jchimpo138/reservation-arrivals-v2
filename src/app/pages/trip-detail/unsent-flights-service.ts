import { Service } from '@angular/core';
import type { FlightFormValue } from './flight-form-value';

/**
 * What guests entered in the flight form but haven't sent, by account and trip, so that visiting
 * another page doesn't lose it. Held in memory only: reloading or closing the site clears it.
 */
@Service()
export class UnsentFlightsService {
  private readonly values = new Map<string, FlightFormValue>();

  get(formKey: string): FlightFormValue | undefined {
    return this.values.get(formKey);
  }

  keep(formKey: string, value: FlightFormValue): void {
    this.values.set(formKey, value);
  }

  forget(formKey: string): void {
    this.values.delete(formKey);
  }
}
