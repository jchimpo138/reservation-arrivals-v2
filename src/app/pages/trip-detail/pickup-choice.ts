import {
  Component,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { InternationalTripDoc } from '../../../../shared/flight-info.schema';
import { PickupService, type PickupChoiceResult } from '../../core/pickup-service';

const PROBLEMS: Record<PickupChoiceResult, string | null> = {
  saved: null,
  already_in_progress:
    'Your flight details are being sent right now. Please try again in a moment.',
  failed: "We couldn't save your choice. Please try again.",
};

/** Lets a guest who makes their own way to the resort skip the flight details, or change back. */
@Component({
  selector: 'app-pickup-choice',
  templateUrl: './pickup-choice.html',
  styleUrl: './pickup-choice.css',
})
export class PickupChoice {
  private readonly pickupService = inject(PickupService);
  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');

  readonly trip = input.required<InternationalTripDoc>();
  /** The guest used the button. Their choice still has to be saved. */
  readonly chosen = output<void>();

  protected readonly saving = signal(false);
  /** Why the choice wasn't saved. Goes away if the trip changes after all. */
  protected readonly problem = linkedSignal<boolean, string | null>({
    source: () => this.trip().pickupDeclined,
    computation: () => null,
  });

  protected async change(): Promise<void> {
    if (this.saving()) {
      return;
    }
    const { legID, pickupDeclined } = this.trip();
    this.chosen.emit();
    this.saving.set(true);
    this.problem.set(null);
    this.problem.set(PROBLEMS[await this.pickupService.setDeclined(legID, !pickupDeclined)]);
    this.saving.set(false);
  }

  focus(): void {
    this.button().nativeElement.focus();
  }
}
