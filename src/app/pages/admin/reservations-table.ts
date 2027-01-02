import { DatePipe } from '@angular/common';
import { Component, ElementRef, input, model, output, viewChild } from '@angular/core';
import type { Reservation } from '../../../../shared/flight-info.schema';
import { LocalDateTimePipe } from '../../core/local-date-time-pipe';
import { LocalTimePipe } from '../../core/local-time-pipe';
import { STATUS_LABELS, type ReservationSort, type SortColumn } from './reservation-list';

/** One row per leg. The column headers sort the list. */
@Component({
  selector: 'app-reservations-table',
  imports: [DatePipe, LocalDateTimePipe, LocalTimePipe],
  templateUrl: './reservations-table.html',
  styleUrls: ['./admin-table.css', './reservations-table.css'],
})
export class ReservationsTable {
  /** Already filtered and sorted. */
  readonly reservations = input.required<readonly Reservation[]>();
  readonly sort = model.required<ReservationSort>();
  readonly linkRequested = output<Reservation>();
  readonly cancelRequested = output<Reservation>();
  /** To disable the guest's account, or enable it again. */
  readonly accountRequested = output<Reservation>();

  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');

  protected readonly statusLabels = STATUS_LABELS;
  protected readonly columns: ReadonlyArray<{ readonly id: SortColumn; readonly label: string }> = [
    { id: 'name', label: 'Name' },
    { id: 'resID', label: 'Reservation' },
    { id: 'legID', label: 'Leg' },
    { id: 'resortName', label: 'Resort' },
    { id: 'checkInDate', label: 'Check-in' },
    { id: 'numOfGuests', label: 'Guests' },
    { id: 'status', label: 'Status' },
    { id: 'flight', label: 'Flight' },
  ];

  focus(): void {
    this.scroller().nativeElement.focus();
  }

  protected directionOf(column: SortColumn): 'ascending' | 'descending' | null {
    const sort = this.sort();
    if (sort.column !== column) {
      return null;
    }
    return sort.descending ? 'descending' : 'ascending';
  }

  /** Brings a column header out from behind the pinned column when it gets keyboard focus. */
  protected reveal({ target }: FocusEvent): void {
    const button = target as HTMLElement;
    // Not during a click, which would miss a button that moves
    if (button.matches(':focus-visible')) {
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  /** Choosing the column that the list is already sorted by turns the order around. */
  protected sortBy(column: SortColumn): void {
    this.sort.update((sort) => ({
      column,
      descending: sort.column === column && !sort.descending,
    }));
  }
}
