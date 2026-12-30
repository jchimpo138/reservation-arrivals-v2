import { Component, input } from '@angular/core';
import type { ActivityEntry } from '../../../../shared/flight-info.schema';
import { LocalDateTimePipe } from '../../core/local-date-time-pipe';
import { ACTIVITY_LOOKS, describeEntry } from './activity-list';

/** One row for each thing that happened. */
@Component({
  selector: 'app-activity-table',
  imports: [LocalDateTimePipe],
  templateUrl: './activity-table.html',
  styleUrls: ['./admin-table.css', './activity-table.css'],
})
export class ActivityTable {
  /** Newest first. */
  readonly entries = input.required<readonly ActivityEntry[]>();

  protected readonly looks = ACTIVITY_LOOKS;
  protected readonly describe = describeEntry;
}
