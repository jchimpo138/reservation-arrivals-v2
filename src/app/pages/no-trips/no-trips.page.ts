import { Component, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { TripsService } from '../../core/trips.service';

@Component({
  selector: 'app-no-trips-page',
  imports: [RouterLink],
  template: `
    <section class="card status-card" aria-labelledby="no-trips-heading">
      @switch (tripsService.status()) {
        @case ('loading') {
          <p role="status">Checking your upcoming reservations…</p>
        }
        @case ('idle') {
          <p role="status">Checking your upcoming reservations…</p>
        }
        @case ('error') {
          <h2 id="no-trips-heading">Unable to load reservations</h2>
          <div class="banner banner-danger" role="alert">
            {{ tripsService.errorMessage() }}
          </div>
          <div class="actions">
            <button type="button" class="btn btn-primary" (click)="tripsService.retry()">
              Try Again
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              [disabled]="switching()"
              (click)="onSwitchAccount()"
            >
              Sign Out / Switch Account
            </button>
          </div>
        }
        @case ('empty') {
          <h2 id="no-trips-heading">No Upcoming Trips</h2>
          <p class="empty-copy">Sorry, you have no upcoming trips.</p>
          <p class="helper-copy">
            If your reservation is under a different email address, sign out and switch accounts.
          </p>
          <button
            type="button"
            class="btn btn-primary"
            [disabled]="switching()"
            (click)="onSwitchAccount()"
          >
            {{ switching() ? 'Signing out…' : 'Sign Out / Switch Account' }}
          </button>
          <p class="helper-copy">
            Work at a resort? <a routerLink="/resort">See your resort's arrivals</a>
          </p>
        }
        @default {
          <p role="status">Redirecting to your upcoming trips…</p>
        }
      }
    </section>
  `,
  styles: `
    .status-card {
      max-width: 560px;
      margin: 2rem auto;
    }
    .status-card h2 {
      margin-top: 0;
    }
    .empty-copy {
      font-size: 1.05rem;
      font-weight: 600;
    }
    .helper-copy {
      color: #4b5563;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
  `,
})
export class NoTripsPage {
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  protected readonly tripsService = inject(TripsService);
  protected readonly switching = signal(false);

  constructor() {
    effect(() => {
      if (this.tripsService.status() === 'ready') {
        void this.router.navigate(['/trips'], { replaceUrl: true });
      }
    });
  }

  protected async onSwitchAccount(): Promise<void> {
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
