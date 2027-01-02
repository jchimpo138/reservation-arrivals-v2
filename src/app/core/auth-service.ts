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
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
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
   * Emails a link to choose a password, which also confirms the address. It is for new guests as well
   * as for those who signed in with Google before, who keep their account and its trips.
   */
  async emailPasswordLink(email: string): Promise<void> {
    const { auth } = this.firebase;
    try {
      // Firebase only sends the link to an account that exists. Nobody knows this first password
      await createUserWithEmailAndPassword(auth, email, crypto.randomUUID());
      await firebaseSignOut(auth);
    } catch (error: unknown) {
      if ((error as { code?: string } | null)?.code !== 'auth/email-already-in-use') {
        throw error;
      }
    }
    const { origin } = this.document.location;
    await sendPasswordResetEmail(auth, email, { url: `${origin}/login?with=password` });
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
