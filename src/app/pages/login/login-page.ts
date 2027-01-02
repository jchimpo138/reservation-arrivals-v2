import { Component, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth-service';
import { ResortsService } from '../../core/resorts-service';
import { TripsService } from '../../core/trips-service';
import { WakeUpService } from '../../core/wake-up-service';

@Component({
  selector: 'app-login-page',
  templateUrl: './login-page.html',
  styleUrl: './login-page.css',
})
export class LoginPage {
  private readonly authService = inject(AuthService);
  private readonly resortsService = inject(ResortsService);
  private readonly router = inject(Router);
  private readonly loadedStatus = toObservable(inject(TripsService).status).pipe(
    filter((status) => status !== 'idle' && status !== 'loading'),
  );

  private readonly queryParams = inject(ActivatedRoute).snapshot.queryParamMap;
  protected readonly forResort = this.queryParams.get('for') === 'resort';
  protected readonly reviewerAccount = environment.reviewerDomain || 'company Google';
  protected readonly signingIn = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  constructor() {
    // Signing in takes long enough for these to start, and is the first to need them
    inject(WakeUpService).wake(
      'getResorts',
      'ensureReviewerTrips',
      ...(this.forResort ? (['getResortArrivals'] as const) : []),
    );
  }

  protected async signInWithGoogle(): Promise<void> {
    if (this.signingIn()) {
      return;
    }
    this.signingIn.set(true);
    this.errorMessage.set(null);

    try {
      const { uid } = await this.authService.signInWithGoogle();
      await this.router.navigate(
        (await this.resortsService.findStaffPage(uid)) ??
          (this.forResort ? this.findResortPage() : [await this.findStartPage()]),
      );
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        this.errorMessage.set('Sign-in was cancelled. Click "Sign in with Google" to try again.');
      } else if (code === 'auth/user-disabled') {
        this.errorMessage.set('This account is disabled. Please contact your resort.');
      } else {
        this.errorMessage.set('Unable to complete Google sign-in right now. Please try again.');
      }
    } finally {
      this.signingIn.set(false);
    }
  }

  private findResortPage(): string[] {
    const resortId = this.queryParams.get('resortId');
    return resortId ? ['/resorts', resortId] : ['/resorts'];
  }

  /** Accounts without trips skip the trips page. */
  private async findStartPage(): Promise<string> {
    const status = await firstValueFrom(this.loadedStatus);
    return status === 'empty' ? '/no-trips' : '/trips';
  }
}
