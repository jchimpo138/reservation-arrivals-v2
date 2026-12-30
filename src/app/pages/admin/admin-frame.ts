import { Component, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { LocalTimePipe } from '../../core/local-time-pipe';
import type { AdminList } from './admin-list';

/** What the Admin pages have in common: the tabs, the heading with Refresh, and any loading problem. */
@Component({
  selector: 'app-admin-frame',
  imports: [LocalTimePipe, RouterLink, RouterLinkActive],
  templateUrl: './admin-frame.html',
  styleUrl: './admin-frame.css',
})
export class AdminFrame {
  readonly heading = input.required<string>();
  readonly description = input.required<string>();
  /** What the page lists, for its messages: "reservations". */
  readonly noun = input.required<string>();
  readonly list = input.required<AdminList<unknown>>();

  protected readonly tabs = [
    { path: '/admin', label: 'Reservations' },
    { path: '/admin/activity', label: 'Activity Log' },
  ];
}
