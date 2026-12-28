import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import type { ResortArrivals } from '../../../../shared/flight-info.schema';
import { LocalTimePipe } from '../../core/local-time-pipe';
import { groupByDay } from './pickup-days';

/** Confirmed pickups by day, then bookings missing flight details, then those without a pickup. */
@Component({
  selector: 'app-arrivals-board',
  imports: [DatePipe, LocalTimePipe],
  templateUrl: './arrivals-board.html',
  styleUrl: './arrivals-board.css',
})
export class ArrivalsBoard {
  readonly arrivals = input.required<ResortArrivals>();
  /** The day the list was loaded, as `YYYY-MM-DD`. */
  readonly today = input.required<string>();

  protected readonly days = computed(() => groupByDay(this.arrivals().pickups, this.today()));
}
