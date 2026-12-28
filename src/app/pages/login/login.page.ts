import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-login-page',
  template: `
    <section class="card auth-card" aria-labelledby="login-heading">
      @if (forResort) {
        <h2 id="login-heading">Sign in to see your resort's arrivals</h2>
        <p>Use the Google account that your resort access is set up for.</p>
      } @else {
        <h2 id="login-heading">Sign in to submit your arrival flight details</h2>
        <p>
          Sign in with the Google account associated with your upcoming international resort stay so
          the resort can coordinate your airport pickup.
        </p>
      }

      @if (errorMessage(); as error) {
        <div class="banner banner-danger" role="alert">
          {{ error }}
        </div>
      }

      <button
        type="button"
        class="btn btn-primary"
        [disabled]="signingIn()"
        (click)="onGoogleSignIn()"
      >
        {{ signingIn() ? 'Signing in…' : 'Sign in with Google' }}
      </button>
    </section>
  `,
  styles: `
    .auth-card {
      max-width: 520px;
      margin: 2rem auto;
    }
    .auth-card h2 {
      margin-top: 0;
    }
  `,
})
export class LoginPage {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly forResort =
    inject(ActivatedRoute).snapshot.queryParamMap.get('for') === 'resort';
  protected readonly signingIn = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected async onGoogleSignIn(): Promise<void> {
    if (this.signingIn()) {
      return;
    }
    this.signingIn.set(true);
    this.errorMessage.set(null);

    try {
      await this.authService.signInWithGoogle();
      await this.router.navigate([this.forResort ? '/resort' : '/trips']);
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        this.errorMessage.set('Sign-in was cancelled. Click "Sign in with Google" to try again.');
      } else {
        this.errorMessage.set(
          'Unable to complete Google sign-in right now. Please try again.'
        );
      }
    } finally {
      this.signingIn.set(false);
    }
  }
}
