import { computed, DestroyRef, inject, linkedSignal, Service, signal } from '@angular/core';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { LINK_CLAIM, type LinkClaim } from '../../../shared/flight-info.schema';
import { FIREBASE_SERVICES } from './firebase-client';

@Service()
export class AuthService {
  private readonly firebase = inject(FIREBASE_SERVICES);
  private readonly destroyRef = inject(DestroyRef);

  private readonly userSignal = signal<User | null>(this.firebase.auth.currentUser);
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
      this.userSignal.set(nextUser);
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
    const current = this.firebase.auth.currentUser;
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
