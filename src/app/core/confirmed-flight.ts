import { Component, input } from '@angular/core';
import type { FlightInfoPayload } from '../../../shared/flight-info.schema';
import { LocalTimePipe } from './local-time-pipe';

/** The flight the resort has on file. The parent supplies the heading, at the level it needs. */
@Component({
  selector: 'app-confirmed-flight',
  imports: [LocalTimePipe],
  template: `
    <ng-content />
    <p>
      <strong>{{ flight().airline }}</strong> · Flight
      <strong>{{ flight().flightNumber }}</strong> · Arriving
      <strong>{{ flight().arrivalDate }}</strong> at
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
      padding: 0.75rem 0.9rem;
      border: 1px solid #bbf7d0;
      border-radius: 5px;
      background: #f0fdf4;
    }
    p {
      margin: 0.2rem 0;
    }
    .comments {
      color: #374151;
      font-size: 0.9rem;
    }
  `,
})
export class ConfirmedFlight {
  readonly flight = input.required<FlightInfoPayload>();
}
