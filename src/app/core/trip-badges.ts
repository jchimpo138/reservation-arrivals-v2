import { Component, input } from '@angular/core';
import type { TripCardStatusView } from './trip-status';

/** The status chips in the corner of a trip. */
@Component({
  selector: 'app-trip-badges',
  template: `
    <span [class]="'badge badge-' + status().primaryBadge.tone">
      {{ status().primaryBadge.label }}
    </span>
    @if (status().showUrgencyChip) {
      <span class="badge badge-urgency">Check-in within 7 days</span>
    }
    @if (status().secondaryChip; as secondary) {
      <span [class]="'badge badge-' + secondary.tone">{{ secondary.label }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
  `,
})
export class TripBadges {
  readonly status = input.required<TripCardStatusView>();
}
