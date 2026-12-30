import { Component, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth-service';
import { TripsService } from '../../core/trips-service';

@Component({
  selector: 'app-no-trips-page',
  templateUrl: './no-trips-page.html',
  styleUrl: './no-trips-page.css',
})
export class NoTripsPage {
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  protected readonly tripsService = inject(TripsService);
  protected readonly switching = signal(false);
  /** The other states only show a line of text. */
  protected readonly hasHeading = computed(() => {
    const status = this.tripsService.status();
    return status === 'empty' || status === 'error';
  });

  constructor() {
    effect(() => {
      if (this.tripsService.status() === 'ready') {
        void this.router.navigate(['/trips'], { replaceUrl: true });
      }
    });
  }

  protected async switchAccount(): Promise<void> {
    if (this.switching()) {
      return;
    }
    this.switching.set(true);
    try {
      await this.authService.signOut();
      await this.router.navigate(['/login']);
    } finally {
      this.switching.set(false);
    }
  }
}
