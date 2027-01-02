import { DatePipe } from '@angular/common';
import { afterNextRender, Component, ElementRef, input, output, viewChild } from '@angular/core';
import type { FlightInfoPayload } from '../../../../shared/flight-info.schema';
import { LocalTimePipe } from '../../core/local-time-pipe';

/** Shows what the guest entered, and nothing else, to check before it is sent. */
@Component({
  selector: 'app-flight-review-dialog',
  imports: [DatePipe, LocalTimePipe],
  templateUrl: './flight-review-dialog.html',
  styleUrls: ['../../core/magic-link-dialog.css', './flight-review-dialog.css'],
})
export class FlightReviewDialog {
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  readonly flight = input.required<FlightInfoPayload>();
  readonly confirmed = output();
  readonly closed = output();

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  /** Closes first, which gives keyboard focus back to the form. */
  protected confirm(): void {
    this.close();
    this.confirmed.emit();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }
}
