import { Component, computed, inject, signal } from '@angular/core';
import { NO_FILTERS } from '../../../../shared/admin-filters';
import { ACTIVITY_DAYS } from '../../../../shared/flight-info.schema';
import { AdminService } from '../../core/admin-service';
import { ACTIVITY_CHOICES, filterActivity, type ActivityFilters } from './activity-list';
import { ActivityTable } from './activity-table';
import { AdminFilterBar } from './admin-filter-bar';
import { AdminFrame } from './admin-frame';
import { createAdminList } from './admin-list';

/** What happened lately to every guest's trips. */
@Component({
  selector: 'app-activity-page',
  imports: [ActivityTable, AdminFilterBar, AdminFrame],
  templateUrl: './activity-page.html',
})
export class ActivityPage {
  private readonly service = inject(AdminService);

  protected readonly list = createAdminList(() => this.service.loadActivity());
  protected readonly days = ACTIVITY_DAYS;
  protected readonly types = ACTIVITY_CHOICES;
  protected readonly filters = signal<ActivityFilters>(NO_FILTERS);
  protected readonly shown = computed(() =>
    filterActivity(this.list.loaded()?.items ?? [], this.filters()),
  );
}
