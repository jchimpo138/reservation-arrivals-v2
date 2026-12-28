import { Component, computed, model } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { RESORTS } from '../../../../shared/resorts';
import { NO_FILTERS, STATUS_LABELS, type ReservationFilters } from './reservation-list';

/** The search box and drop-down lists above the reservations. They apply while typing. */
@Component({
  selector: 'app-reservation-filter-bar',
  imports: [FormField],
  templateUrl: './reservation-filter-bar.html',
  styleUrl: './reservation-filter-bar.css',
})
export class ReservationFilterBar {
  readonly filters = model.required<ReservationFilters>();

  protected readonly filterForm = form(this.filters);
  protected readonly resorts = RESORTS;
  protected readonly statuses = [
    ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
    { value: 'unconfirmed', label: 'Newest Details Not Confirmed' },
  ];
  protected readonly isFiltering = computed(() => Object.values(this.filters()).some(Boolean));

  protected clear(): void {
    this.filters.set(NO_FILTERS);
  }
}
