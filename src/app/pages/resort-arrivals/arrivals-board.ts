import { DatePipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import type { AwaitingBooking, ResortArrivals } from '../../../../shared/flight-info.schema';
import { LocalTimePipe } from '../../core/local-time-pipe';
import type { LinkedTrip } from '../../core/magic-link-dialog';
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
  readonly linkRequested = output<LinkedTrip>();

  protected readonly days = computed(() =>
    groupByDay(this.arrivals().pickups, this.arrivals().today),
  );

  protected requestLink({ name, legID, checkInDate, checkOutDate }: AwaitingBooking): void {
    const { resortName } = this.arrivals();
    this.linkRequested.emit({ name, legID, resortName, checkInDate, checkOutDate });
  }
}
