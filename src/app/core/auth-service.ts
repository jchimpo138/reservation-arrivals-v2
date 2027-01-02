import {
  computed,
  DestroyRef,
  DOCUMENT,
  inject,
  linkedSignal,
  Service,
  signal,
} from '@angular/core';
import { FirebaseError } from 'firebase/app';
import {
  type ActionCodeSettings,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { LINK_CLAIM, type LinkClaim } from '../../../shared/flight-info.schema';
import { FIREBASE_SERVICES } from './firebase-client';

/**
 * Leaves out an account that has a password but no confirmed address. Firebase signs it in all the same,
 * although anyone can register a password for an address that isn't theirs.
 */
function keepConfirmed(user: User | null): User | null {
  const isUnconfirmed =
    user?.emailVerified === false &&
    user.providerData.some(({ providerId }) => providerId === 'password');
  return isUnconfirmed ? null : user;
}

function readCode(error: unknown): string | undefined {
  return (error as { code?: string } | null)?.code;
}

@Service()
export class AuthService {
  private readonly firebase = inject(FIREBASE_SERVICES);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);

  private readonly userSignal = signal<User | null>(keepConfirmed(this.firebase.auth.currentUser));
  private readonly readySignal = signal<boolean>(false);

  // Starts over when the account changes, such as after signing out in another tab
  private readonly signOutFailedSignal = linkedSignal<User | null, boolean>({
    source: this.userSignal,
    computation: () => false,
  });

  readonly user = this.userSignal.asReadonly();
  readonly authReady = this.readySignal.asReadonly();
  readonly isAuthenticated = computed(() => this.userSignal() !== null);
  readonly signOutFailed = this.signOutFailedSignal.asReadonly();

  private readonly beforeSignOutCallbacks = new Set<() => () => void>();

  constructor() {
    const unsubscribe = onAuthStateChanged(this.firebase.auth, (nextUser) => {
      this.userSignal.set(keepConfirmed(nextUser));
      this.readySignal.set(true);
    });
    this.destroyRef.onDestroy(() => unsubscribe());
  }

  /**
   * Runs `pause` just before signing out. What it returns runs if signing out then fails, to pick
   * up again for the account that is still signed in.
   */
  registerBeforeSignOut(pause: () => () => void): () => void {
    this.beforeSignOutCallbacks.add(pause);
    return () => {
      this.beforeSignOutCallbacks.delete(pause);
    };
  }

  async waitUntilReady(): Promise<User | null> {
    await this.firebase.auth.authStateReady();
    const current = keepConfirmed(this.firebase.auth.currentUser);
    this.userSignal.set(current);
    this.readySignal.set(true);
    return current;
  }

  /** The only trip that this login may open, if it came from a magic link. */
  async readLinkedLegID(): Promise<string | null> {
    const login = await this.firebase.auth.currentUser?.getIdTokenResult();
    return (login?.claims[LINK_CLAIM] as LinkClaim | undefined)?.legID ?? null;
  }

  async signInWithGoogle(): Promise<User> {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const credential = await signInWithPopup(this.firebase.auth, provider);
    this.userSignal.set(credential.user);
    this.readySignal.set(true);
    return credential.user;
  }

  /** Fails with `auth/unverified-email` if nobody has shown that the address is theirs. */
  async signInWithPassword(email: string, password: string): Promise<User> {
    const { user } = await signInWithEmailAndPassword(this.firebase.auth, email, password);
    if (!keepConfirmed(user)) {
      await firebaseSignOut(this.firebase.auth);
      throw new FirebaseError('auth/unverified-email', 'This address is not confirmed.');
    }
    this.userSignal.set(user);
    this.readySignal.set(true);
    return user;
  }

  /**
   * Creates an account and emails a link to confirm the address, as the password doesn't count before.
   * If the address has an account already, such as with Google, its owner gets a link to choose a
   * password for that one instead. Whoever filled in the form doesn't learn of it.
   */
  async createPasswordAccount(email: string, password: string): Promise<void> {
    const { auth } = this.firebase;
    try {
      const { user } = await createUserWithEmailAndPassword(auth, email, password);
      await this.emailConfirmationLink(user);
    } catch (error: unknown) {
      if (readCode(error) !== 'auth/email-already-in-use') {
        throw error;
      }
      await this.emailPasswordLink(email);
    }
  }

  /** Firebase only sends the link for someone who knows the password. */
  async resendConfirmationLink(email: string, password: string): Promise<void> {
    const { auth } = this.firebase;
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    await this.emailConfirmationLink(user);
  }

  private async emailConfirmationLink(user: User): Promise<void> {
    try {
      await sendEmailVerification(user, this.emailSettings());
    } finally {
      await firebaseSignOut(this.firebase.auth);
    }
  }

  /**
   * Emails a link to choose a password, which also confirms the address. A guest who signed in with
   * Google before keeps that account and its trips. Nothing is sent to an address without an account.
   */
  async emailPasswordLink(email: string): Promise<void> {
    try {
      await sendPasswordResetEmail(this.firebase.auth, email, this.emailSettings());
    } catch (error: unknown) {
      // Firebase only says so if the project lets it, and the site never does
      if (readCode(error) !== 'auth/user-not-found') {
        throw error;
      }
    }
  }

  /** Where the links in the emails lead back to. */
  private emailSettings(): ActionCodeSettings {
    return { url: `${this.document.location.origin}/login?with=password` };
  }

  async signInWithMagicCustomToken(customToken: string): Promise<User> {
    const credential = await signInWithCustomToken(this.firebase.auth, customToken);
    this.userSignal.set(credential.user);
    this.readySignal.set(true);
    return credential.user;
  }

  async signOut(): Promise<void> {
    this.signOutFailedSignal.set(false);
    const resumeCallbacks = [...this.beforeSignOutCallbacks].map((pause) => pause());
    try {
      await firebaseSignOut(this.firebase.auth);
      this.userSignal.set(null);
    } catch (error) {
      // The browser couldn't clear the saved sign-in, so Firebase keeps the account signed in
      this.userSignal.set(this.firebase.auth.currentUser);
      this.signOutFailedSignal.set(true);
      for (const resume of resumeCallbacks) {
        resume();
      }
      throw error;
    }
  }
}
