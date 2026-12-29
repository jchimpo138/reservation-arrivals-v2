import { DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import type { FlightInfoPayload } from '../../../shared/flight-info.schema';
import { LocalTimePipe } from './local-time-pipe';

/** The flight the resort has on file. The parent supplies the heading, at the level it needs. */
@Component({
  selector: 'app-confirmed-flight',
  imports: [DatePipe, LocalTimePipe],
  template: `
    <ng-content />
    <p>
      <strong>{{ flight().airline }}</strong> · Flight
      <strong>{{ flight().flightNumber }}</strong> · Arriving
      <strong>{{ flight().arrivalDate | date: 'MMM d, y' }}</strong> at
      <strong>{{ flight().arrivalTime | localTime }}</strong> (Destination Local Time) ·
      <strong>{{ flight().numOfGuests }}</strong> guest(s)
    </p>
    @if (flight().comments; as comments) {
      <p class="comments">Notes: {{ comments }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
      padding: 0.85rem 1.05rem;
      border: 1px solid var(--status-confirmed-border);
      border-left: 4px solid var(--brand);
      border-radius: var(--radius-md);
      background: var(--status-confirmed-bg);
    }
    p {
      margin: 0.2rem 0;
      font-variant-numeric: tabular-nums;
      color: var(--ink-strong);
    }
    .comments {
      color: var(--ink-muted);
      font-size: 0.9rem;
    }
  `,
})
export class ConfirmedFlight {
  readonly flight = input.required<FlightInfoPayload>();
}
