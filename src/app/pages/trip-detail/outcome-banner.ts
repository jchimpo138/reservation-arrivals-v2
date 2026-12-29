import { Component, ElementRef, inject, input } from '@angular/core';
import type { SubmissionFeedback } from './submission-feedback';

/** Says why the form is still open after submitting, and what to do next. */
@Component({
  selector: 'app-outcome-banner',
  host: {
    '[class]': "'banner banner-' + feedback().tone",
    role: 'alert',
    tabindex: '-1',
    'data-testid': 'outcome-banner',
  },
  templateUrl: './outcome-banner.html',
  styleUrl: './outcome-banner.css',
})
export class OutcomeBanner {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly feedback = input.required<SubmissionFeedback>();

  focus(): void {
    this.host.nativeElement.focus();
  }
}
