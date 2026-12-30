import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { isValidMagicLinkCode } from '../../../../shared/flight-info.schema';
import { AuthService } from '../../core/auth-service';
import { MagicLinkService } from '../../core/magic-link-service';

type MagicLinkViewState =
  | 'initializing'
  | 'redeeming'
  | 'confirm_switch'
  | 'invalid_or_expired'
  | 'error';

interface PendingRedeemedSession {
  readonly customToken: string;
  readonly legID: string;
}

/** Opens the trip that the link was made for. Only asks first if that means switching accounts. */
@Component({
  selector: 'app-magic-link-page',
  imports: [RouterLink],
  templateUrl: './magic-link-page.html',
  styleUrl: './magic-link-page.css',
})
export class MagicLinkPage {
  private readonly router = inject(Router);
  private readonly magicLinkService = inject(MagicLinkService);
  private readonly authService = inject(AuthService);

  protected readonly viewState = signal<MagicLinkViewState>('initializing');
  protected readonly errorMessage = signal<string | null>(null);

  private rawCode = '';
  private lastConfirmSwitch = false;
  // Retained if redeemMagicLink succeeded but signInWithCustomToken failed
  private pendingSignIn: PendingRedeemedSession | null = null;
  // Retained if signInWithCustomToken succeeded but navigating to /trips/:legID failed
  private pendingNavigationLegId: string | null = null;

  constructor() {
    // Another link pasted into the same tab only changes the part after #, so the page stays open
    inject(ActivatedRoute)
      .fragment.pipe(takeUntilDestroyed())
      .subscribe((fragment) => void this.open(fragment ?? ''));
  }

  private async open(code: string): Promise<void> {
    this.rawCode = code;
    this.pendingSignIn = null;
    this.pendingNavigationLegId = null;
    this.viewState.set('initializing');
    await this.authService.waitUntilReady();
    if (this.rawCode !== code) {
      return;
    }
    if (!isValidMagicLinkCode(code)) {
      this.viewState.set('invalid_or_expired');
      return;
    }
    await this.redeem(false);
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
    const code = this.rawCode;
    if (!code || this.viewState() === 'redeeming') {
      return;
    }
    this.lastConfirmSwitch = confirmSwitch;
    this.errorMessage.set(null);
    this.viewState.set('redeeming');

    try {
      const response = await this.magicLinkService.redeemMagicLink(code, confirmSwitch);
      if (this.rawCode !== code) {
        return; // Another link was opened meanwhile
      }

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
        case 'invalid_or_expired':
          this.viewState.set('invalid_or_expired');
          break;
      }
    } catch {
      if (this.rawCode !== code) {
        return;
      }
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
