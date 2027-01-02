import { Component, computed, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { email, form, FormField, FormRoot, minLength, required } from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import type { User } from 'firebase/auth';
import { filter, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth-service';
import { ResortsService } from '../../core/resorts-service';
import { TripsService } from '../../core/trips-service';
import { WakeUpService } from '../../core/wake-up-service';
import { FlightArc } from './flight-arc';

/** What the form with the email address is for. */
type Step = 'signIn' | 'create' | 'forgot';
type Action = 'google' | 'form' | 'resend';

interface Problem {
  /** The button that it answers, or the field to correct. It is shown below that. */
  readonly at: 'google' | 'form' | 'emailField' | 'passwordField';
  readonly text: string;
}

const MIN_PASSWORD_LENGTH = 8;
const UNCONFIRMED = 'auth/unverified-email';
const HAS_ACCOUNT = 'auth/email-already-in-use';

const CANCELLED = 'Sign-in was cancelled. Click "Sign in with Google" to try again.';
const NO_MATCH =
  'That email and password don\'t match. Choose "Forgot password?" for a new one, or "Create an ' +
  'Account" if you are new here.';

const ERROR_MESSAGES: Readonly<Partial<Record<string, string>>> = {
  'auth/popup-closed-by-user': CANCELLED,
  'auth/cancelled-popup-request': CANCELLED,
  'auth/user-disabled': 'This account is disabled. Please contact your resort.',
  'auth/too-many-requests': 'Too many attempts. Please wait a few minutes, then try again.',
  // Firebase gives the first one unless the project lets it say whether an account exists
  'auth/invalid-credential': NO_MATCH,
  'auth/user-not-found': NO_MATCH,
  'auth/wrong-password': NO_MATCH,
  [HAS_ACCOUNT]:
    'You already have an account with this email address. Sign in with Google or your password, as ' +
    'you did before. If you have no password or forgot it, choose "Forgot password?".',
  [UNCONFIRMED]:
    'Please confirm your email address first. Open the link that we sent you, then sign in.',
};

const GOOGLE_ERROR = 'Unable to complete Google sign-in right now. Please try again.';
const EMAIL_ERROR = 'Unable to send the link right now. Please try again.';

const STEPS = {
  signIn: {
    heading: null,
    hint: 'For guests. Resort staff and admins have to use Google.',
    button: 'Sign In',
    busy: 'Signing in…',
    otherError: 'Unable to sign in right now. Please try again.',
  },
  create: {
    heading: 'Create your account',
    hint: "We'll email you a link to confirm your address. Then you can sign in.",
    button: 'Create Account',
    busy: 'Creating your account…',
    otherError: 'Unable to create your account right now. Please try again.',
  },
  forgot: {
    heading: 'Forgot your password?',
    hint: "We'll email you a link to choose a new one.",
    button: 'Email Me a Link',
    busy: 'Sending…',
    otherError: EMAIL_ERROR,
  },
} as const satisfies Record<Step, object>;

const CHECK_SPAM = "If it doesn't arrive, check your spam folder.";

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
  /** Firebase brings them back like this from the links in its emails. */
  protected readonly usesPassword = this.queryParams.get('with') === 'password';
  protected readonly running = signal<Action | null>(null);
  protected readonly problem = signal<Problem | null>(null);
  /** Says that an email is on its way. */
  protected readonly notice = signal<string | null>(null);
  /** The address still has to be confirmed, so the guest may need that email again. */
  protected readonly canResend = signal(false);

  protected readonly step = signal<Step>('signIn');
  protected readonly stepTexts = computed(() => STEPS[this.step()]);
  protected readonly minPasswordLength = MIN_PASSWORD_LENGTH;

  protected readonly passwordForm = form(
    signal({ email: '', password: '' }),
    (path) => {
      required(path.email, { message: 'Please enter your email address.' });
      email(path.email, { message: 'Please enter a full email address, like name@example.com.' });
      required(path.password, {
        message: 'Please enter your password.',
        when: () => this.step() !== 'forgot',
      });
      minLength(path.password, () => (this.step() === 'create' ? MIN_PASSWORD_LENGTH : undefined), {
        message: `Please choose at least ${MIN_PASSWORD_LENGTH} characters.`,
      });
    },
    {
      submission: {
        action: () => this.sendForm(),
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
    return this.run('google', GOOGLE_ERROR, async () =>
      this.openFirstPage(await this.authService.signInWithGoogle()),
    );
  }

  protected show(step: Step): void {
    if (this.running()) {
      return;
    }
    this.step.set(step);
    this.clearMessages();
    this.passwordForm.email().focusBoundControl();
  }

  /** After a double-click on a button of one step, the second click can land on this step's. */
  protected skipSecondClick(event: MouseEvent): void {
    if (event.detail > 1) {
      event.preventDefault();
    }
  }

  private sendForm(): Promise<void> {
    const { email, password } = this.passwordForm().value();
    return this.run('form', this.stepTexts().otherError, async () => {
      switch (this.step()) {
        case 'signIn':
          await this.openFirstPage(await this.authService.signInWithPassword(email, password));
          return;
        case 'create':
          await this.authService.createPasswordAccount(email, password);
          this.announceConfirmationLink(email);
          this.step.set('signIn');
          return;
        case 'forgot':
          await this.authService.emailPasswordLink(email);
          this.notice.set(
            `If there is an account for ${email}, we sent it a link. Open it to choose your ` +
              `password, then sign in here. ${CHECK_SPAM}`,
          );
          this.returnToSignIn();
      }
    });
  }

  /** Without the password from the form, which isn't the one of their account. */
  private returnToSignIn(): void {
    this.step.set('signIn');
    this.passwordForm.password().value.set('');
  }

  protected resendConfirmationLink(): Promise<void> {
    const { email, password } = this.passwordForm().value();
    return this.run('resend', EMAIL_ERROR, async () => {
      await this.authService.resendConfirmationLink(email, password);
      this.problem.set(null);
      this.announceConfirmationLink(email);
    });
  }

  private announceConfirmationLink(email: string): void {
    this.notice.set(
      `We sent a link to ${email}. Open it to confirm your address, then sign in here. ${CHECK_SPAM}`,
    );
  }

  private askFor(field: 'email' | 'password'): void {
    const state = this.passwordForm[field]();
    this.clearMessages();
    this.problem.set({ at: `${field}Field`, text: state.errors()[0].message ?? '' });
    state.focusBoundControl();
  }

  private async run(action: Action, otherError: string, work: () => Promise<void>): Promise<void> {
    if (this.running()) {
      return;
    }
    this.running.set(action);
    if (action !== 'resend') {
      this.clearMessages(); // That button would vanish while it has keyboard focus
    }
    try {
      await work();
    } catch (error: unknown) {
      const code = (error as { code?: string } | null)?.code ?? '';
      this.problem.set({
        at: action === 'google' ? 'google' : 'form',
        text: ERROR_MESSAGES[code] ?? otherError,
      });
      this.canResend.update((canResend) => canResend || code === UNCONFIRMED);
      if (code === HAS_ACCOUNT) {
        this.returnToSignIn();
      }
      this.notice.set(null);
    } finally {
      this.running.set(null);
    }
  }

  private clearMessages(): void {
    this.problem.set(null);
    this.notice.set(null);
    this.canResend.set(false);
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
