import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { isValidMagicLinkCode } from '../../../../shared/flight-info.schema';
import { AuthService } from '../../core/auth.service';
import { MagicLinkService } from '../../core/magic-link.service';

type MagicLinkViewState =
  | 'initializing'
  | 'ready_to_confirm'
  | 'redeeming'
  | 'confirm_switch'
  | 'invalid_or_used'
  | 'error';

interface PendingRedeemedSession {
  readonly customToken: string;
  readonly legID: string;
}

@Component({
  selector: 'app-magic-link-page',
  imports: [RouterLink],
  template: `
    <section class="card magic-card" aria-labelledby="magic-link-heading">
      @switch (viewState()) {
        @case ('initializing') {
          <h2 id="magic-link-heading">Preparing your reservation link</h2>
          <p role="status">Checking your session…</p>
        }

        @case ('ready_to_confirm') {
          <h2 id="magic-link-heading">Confirm access to your flight details</h2>
          @if (authService.user(); as currentUser) {
            <div class="banner banner-info" role="status">
              Active session detected ({{ currentUser.email ?? currentUser.displayName ?? 'signed-in user' }}).
            </div>
            <p>Click below to open this trip's Flight Details form.</p>
            <button type="button" class="btn btn-primary" (click)="redeem(false)">
              Open this trip's Flight Details form
            </button>
          } @else {
            <p>
              Click below to authenticate with your single-use reservation link and open your
              upcoming trip's Flight Details form.
            </p>
            <button type="button" class="btn btn-primary" (click)="redeem(false)">
              Continue to your upcoming trip Flight Details form
            </button>
          }
        }

        @case ('redeeming') {
          <h2 id="magic-link-heading">Opening your trip…</h2>
          <p role="status">Verifying your single-use reservation link…</p>
        }

        @case ('confirm_switch') {
          <h2 id="magic-link-heading">Switch accounts?</h2>
          <div class="banner banner-warning" role="alert">
            You are currently signed in with a different account. Switch accounts to view this
            trip?
          </div>
          <div class="actions">
            <button type="button" class="btn btn-primary" (click)="redeem(true)">
              Switch Account
            </button>
            <button type="button" class="btn btn-secondary" (click)="cancelSwitch()">
              Cancel
            </button>
          </div>
        }

        @case ('invalid_or_used') {
          <h2 id="magic-link-heading">Link unavailable</h2>
          <div class="banner banner-danger" role="alert">
            This link has expired or has already been used.
          </div>
          <a routerLink="/login" class="btn btn-primary">Sign in with Google</a>
        }

        @case ('error') {
          <h2 id="magic-link-heading">Couldn't complete link sign-in</h2>
          <div class="banner banner-danger" role="alert">
            {{ errorMessage() }}
          </div>
          <div class="actions">
            <button type="button" class="btn btn-primary" (click)="retryAfterError()">
              Try Again
            </button>
            <a routerLink="/login" class="btn btn-secondary">Sign in with Google</a>
          </div>
        }
      }
    </section>
  `,
  styles: `
    .magic-card {
      max-width: 560px;
      margin: 2rem auto;
    }
    .magic-card h2 {
      margin-top: 0;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
  `,
})
export class MagicLinkPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly magicLinkService = inject(MagicLinkService);
  protected readonly authService = inject(AuthService);

  protected readonly viewState = signal<MagicLinkViewState>('initializing');
  protected readonly errorMessage = signal<string | null>(null);

  private rawCode = '';
  private lastConfirmSwitch = false;
  // Retained if redeemMagicLink succeeded (link consumed) but signInWithCustomToken failed
  private pendingSignIn: PendingRedeemedSession | null = null;
  // Retained if signInWithCustomToken succeeded but navigating to /trips/:legID failed
  private pendingNavigationLegId: string | null = null;

  async ngOnInit(): Promise<void> {
    await this.authService.waitUntilReady();
    const codeParam = this.route.snapshot.queryParamMap.get('code') ?? '';
    if (!isValidMagicLinkCode(codeParam)) {
      this.viewState.set('invalid_or_used');
      return;
    }
    this.rawCode = codeParam;
    this.viewState.set('ready_to_confirm');
  }

  protected async retryAfterError(): Promise<void> {
    if (this.pendingNavigationLegId) {
      await this.navigateToTrip(this.pendingNavigationLegId);
      return;
    }
    if (this.pendingSignIn) {
      await this.completeSignIn(this.pendingSignIn);
      return;
    }
    await this.redeem(this.lastConfirmSwitch);
  }

  protected async redeem(confirmSwitch: boolean): Promise<void> {
    if (!this.rawCode || this.viewState() === 'redeeming') {
      return;
    }
    this.lastConfirmSwitch = confirmSwitch;
    this.errorMessage.set(null);
    this.viewState.set('redeeming');

    try {
      const response = await this.magicLinkService.redeemMagicLink(
        this.rawCode,
        confirmSwitch
      );

      switch (response.status) {
        case 'redeemed':
          this.pendingSignIn = {
            customToken: response.customToken,
            legID: response.legID,
          };
          await this.completeSignIn(this.pendingSignIn);
          break;
        case 'requires_switch_confirmation':
          this.viewState.set('confirm_switch');
          break;
        case 'already_used':
        case 'invalid_or_expired':
          this.viewState.set('invalid_or_used');
          break;
      }
    } catch {
      this.errorMessage.set(
        'We encountered a temporary error verifying your link. Please try again.'
      );
      this.viewState.set('error');
    }
  }

  protected async cancelSwitch(): Promise<void> {
    await this.router.navigate(['/trips']);
  }

  private async completeSignIn(session: PendingRedeemedSession): Promise<void> {
    this.errorMessage.set(null);
    this.viewState.set('redeeming');
    try {
      await this.authService.signInWithMagicCustomToken(session.customToken);
      this.pendingSignIn = null;
      this.pendingNavigationLegId = session.legID;
    } catch {
      this.errorMessage.set(
        'Your reservation link was verified, but sign-in could not complete. Click "Try Again" to finish signing in.'
      );
      this.viewState.set('error');
      return;
    }

    await this.navigateToTrip(session.legID);
  }

  private async navigateToTrip(legID: string): Promise<void> {
    this.errorMessage.set(null);
    this.viewState.set('redeeming');
    try {
      const navigated = await this.router.navigate(['/trips', legID], { replaceUrl: true });
      if (!navigated) {
        throw new Error('Navigation to trip page was cancelled or rejected.');
      }
      this.pendingNavigationLegId = null;
    } catch {
      this.errorMessage.set(
        'You are signed in, but we could not open your trip page. Click "Try Again" to continue.'
      );
      this.viewState.set('error');
    }
  }
}
