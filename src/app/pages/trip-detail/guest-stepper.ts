import { Component, ElementRef, input, model, viewChild } from '@angular/core';
import type { FormValueControl } from '@angular/forms/signals';
import { MIN_GUESTS } from '../../../../shared/flight-info.schema';

/** A guest count with − and + buttons, for use with `[formField]`. */
@Component({
  selector: 'app-guest-stepper',
  templateUrl: './guest-stepper.html',
  styleUrl: './guest-stepper.css',
})
export class GuestStepper implements FormValueControl<number> {
  readonly value = model.required<number>();
  readonly disabled = input(false);
  readonly limit = input.required<number>();
  readonly labelledBy = input.required<string>();
  readonly describedBy = input<string | null>(null);

  private readonly removeButton = viewChild.required<ElementRef<HTMLButtonElement>>('removeButton');

  protected readonly minGuests = MIN_GUESTS;

  protected addGuest(): void {
    if (this.value() < this.limit()) {
      this.value.update((count) => count + 1);
    }
  }

  /** Saved details above the room's limit drop straight to it. */
  protected removeGuest(): void {
    this.value.update((count) => Math.max(MIN_GUESTS, Math.min(count - 1, this.limit())));
  }

  focus(): void {
    this.removeButton().nativeElement.focus();
  }
}
