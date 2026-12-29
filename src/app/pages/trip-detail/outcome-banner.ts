import { DatePipe } from '@angular/common';
import { Component, ElementRef, inject, input } from '@angular/core';
import type { InternationalTripDoc } from '../../../../shared/flight-info.schema';
import { LocalTimePipe } from '../../core/local-time-pipe';
import type { SubmissionFeedback } from './submission-feedback';

/** Says how a submission went, with a receipt once the resort has the details. */
@Component({
  selector: 'app-outcome-banner',
  imports: [DatePipe, LocalTimePipe],
  host: {
    '[class]': "'banner banner-' + feedback().tone",
    '[attr.role]': "feedback().tone === 'success' ? 'status' : 'alert'",
    tabindex: '-1',
    'data-testid': 'outcome-banner',
  },
  templateUrl: './outcome-banner.html',
  styleUrl: './outcome-banner.css',
})
export class OutcomeBanner {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly feedback = input.required<SubmissionFeedback>();
  readonly trip = input.required<InternationalTripDoc>();

  focus(): void {
    this.host.nativeElement.focus();
  }
}
