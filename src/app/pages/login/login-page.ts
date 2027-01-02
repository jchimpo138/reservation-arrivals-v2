import { Component, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { email, form, FormField, FormRoot, required } from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import type { User } from 'firebase/auth';
import { filter, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth-service';
import { ResortsService } from '../../core/resorts-service';
import { TripsService } from '../../core/trips-service';
import { WakeUpService } from '../../core/wake-up-service';
import { FlightArc } from './flight-arc';

type Action = 'google' | 'password' | 'link';

interface Problem {
  /** The button that it answers, or the field to correct. It is shown below that. */
  readonly at: Action | 'emailField' | 'passwordField';
  readonly text: string;
}

const CANCELLED = 'Sign-in was cancelled. Click "Sign in with Google" to try again.';
const NO_MATCH =
  "That email and password don't match. If you forgot your password, or have none yet, choose " +
  '"Email Me a Link".';

const ERROR_MESSAGES: Readonly<Partial<Record<string, string>>> = {
  'auth/popup-closed-by-user': CANCELLED,
  'auth/cancelled-popup-request': CANCELLED,
  'auth/user-disabled': 'This account is disabled. Please contact your resort.',
  'auth/too-many-requests': 'Too many attempts. Please wait a few minutes, then try again.',
  // Firebase gives the first one unless the project lets it say whether an account exists
  'auth/invalid-credential': NO_MATCH,
  'auth/user-not-found': NO_MATCH,
  'auth/wrong-password': NO_MATCH,
  'auth/unverified-email': NO_MATCH,
};

const OTHER_ERRORS: Readonly<Record<Action, string>> = {
  google: 'Unable to complete Google sign-in right now. Please try again.',
  password: 'Unable to sign in right now. Please try again.',
  link: 'Unable to send the link right now. Please try again.',
};

@Component({
  selector: 'app-login-page',
  imports: [FlightArc, FormField, FormRoot],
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
  protected readonly reviewerAccount = environment.reviewerDomain || 'company';
  /** Firebase brings them back like this once they chose a password. */
  protected readonly usesPassword = this.queryParams.get('with') === 'password';
  protected readonly running = signal<Action | null>(null);
  protected readonly problem = signal<Problem | null>(null);
  protected readonly linkSentTo = signal<string | null>(null);

  protected readonly passwordForm = form(
    signal({ email: '', password: '' }),
    (path) => {
      required(path.email, { message: 'Please enter your email address.' });
      email(path.email, { message: 'Please enter a full email address, like name@example.com.' });
      required(path.password, { message: 'Please enter your password.' });
    },
    {
      submission: {
        action: () => this.signInWithPassword(),
        onInvalid: () => this.askFor(this.passwordForm.email().invalid() ? 'email' : 'password'),
      },
    },
  );

  constructor() {
    // Signing in takes long enough for these to start, and is the first to need them
    inject(WakeUpService).wake(
      'getResorts',
      'ensureReviewerTrips',
      ...(this.forResort ? (['getResortArrivals'] as const) : []),
    );
  }

  protected signInWithGoogle(): Promise<void> {
    return this.run('google', async () =>
      this.openFirstPage(await this.authService.signInWithGoogle()),
    );
  }

  private signInWithPassword(): Promise<void> {
    const { email, password } = this.passwordForm().value();
    return this.run('password', async () =>
      this.openFirstPage(await this.authService.signInWithPassword(email, password)),
    );
  }

  protected async emailPasswordLink(): Promise<void> {
    const email = this.passwordForm.email();
    if (email.invalid()) {
      this.askFor('email');
      return;
    }
    await this.run('link', async () => {
      await this.authService.emailPasswordLink(email.value());
      this.linkSentTo.set(email.value());
    });
  }

  private askFor(field: 'email' | 'password'): void {
    const state = this.passwordForm[field]();
    this.linkSentTo.set(null);
    this.problem.set({ at: `${field}Field`, text: state.errors()[0].message ?? '' });
    state.focusBoundControl();
  }

  private async run(action: Action, work: () => Promise<void>): Promise<void> {
    if (this.running()) {
      return;
    }
    this.running.set(action);
    this.problem.set(null);
    this.linkSentTo.set(null);
    try {
      await work();
    } catch (error: unknown) {
      const code = (error as { code?: string } | null)?.code ?? '';
      this.problem.set({ at: action, text: ERROR_MESSAGES[code] ?? OTHER_ERRORS[action] });
    } finally {
      this.running.set(null);
    }
  }

  private async openFirstPage({ uid }: User): Promise<void> {
    await this.router.navigate(
      (await this.resortsService.findStaffPage(uid)) ??
        (this.forResort ? this.findResortPage() : [await this.findStartPage()]),
    );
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
