import { Component, input, signal } from '@angular/core';
import { FormField, type FieldTree } from '@angular/forms/signals';
import {
  normalizeFlightNumber,
  type FlightInfoFieldErrors,
} from '../../../../shared/flight-info.schema';
import { AIRLINES, applyAirlineCode, findAirlineCode } from './airline-codes';

/** Airline and flight number. Choosing a listed airline fills in the start of the flight number. */
@Component({
  selector: 'app-airline-fields',
  imports: [FormField],
  templateUrl: './airline-fields.html',
  styleUrl: './airline-fields.css',
})
export class AirlineFields {
  readonly airline = input.required<FieldTree<string>>();
  readonly flightNumber = input.required<FieldTree<string>>();
  readonly errors = input.required<FlightInfoFieldErrors>();

  protected readonly airlines = AIRLINES;
  /** The code last filled in for the guest, so it can follow a change of airline. */
  private readonly suggestedCode = signal('');

  /** Tidies the flight number and adds the chosen airline's code if the guest hasn't typed one. */
  protected completeFlightNumber(): void {
    const flightNumber = this.flightNumber()().value;
    const typed = normalizeFlightNumber(flightNumber());
    const code = findAirlineCode(this.airline()().value());
    const completed = applyAirlineCode(typed, this.suggestedCode(), code);
    if (completed !== typed) {
      this.suggestedCode.set(code);
    }
    flightNumber.set(completed);
  }

  /** Tabbing in selects the whole value, so typing the number would replace the suggested code. */
  protected placeCaretAfterCode(input: HTMLInputElement): void {
    if (input.value !== '' && input.value === this.suggestedCode()) {
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }
}
