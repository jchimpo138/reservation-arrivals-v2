import { Component, computed, input, model, type WritableSignal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { isFiltering, NO_FILTERS, type AdminFilters } from '../../../../shared/admin-filters';
import { RESORTS } from '../../../../shared/resorts';

/** The search box and drop-down lists above an Admin page's list. They apply while typing. */
@Component({
  selector: 'app-admin-filter-bar',
  imports: [FormField],
  templateUrl: './admin-filter-bar.html',
  styleUrl: './admin-filter-bar.css',
})
export class AdminFilterBar<Kind extends string> {
  readonly filters = model.required<AdminFilters<Kind>>();
  readonly searchHint = input.required<string>();
  readonly kindLabel = input.required<string>();
  /** The first choice of the last drop-down list, which leaves nothing out. */
  readonly allKinds = input.required<string>();
  readonly kinds =
    input.required<ReadonlyArray<{ readonly value: Kind; readonly label: string }>>();

  // The drop-down list only has the values of `kinds`
  protected readonly filterForm = form(this.filters as WritableSignal<AdminFilters<string>>);
  protected readonly resorts = RESORTS;
  protected readonly isFiltering = computed(() => isFiltering(this.filters()));

  protected clear(): void {
    this.filters.set(NO_FILTERS);
  }
}
