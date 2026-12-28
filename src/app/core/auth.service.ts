import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { FIREBASE_SERVICES } from './firebase-client';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly firebase = inject(FIREBASE_SERVICES);
  private readonly destroyRef = inject(DestroyRef);

  private readonly userSignal = signal<User | null>(this.firebase.auth.currentUser);
  private readonly readySignal = signal<boolean>(false);

  readonly user = this.userSignal.asReadonly();
  readonly authReady = this.readySignal.asReadonly();
  readonly isAuthenticated = computed(() => this.userSignal() !== null);

  private readonly beforeSignOutCallbacks = new Set<() => void>();

  constructor() {
    const unsubscribe = onAuthStateChanged(this.firebase.auth, (nextUser) => {
      this.userSignal.set(nextUser);
      this.readySignal.set(true);
    });
    this.destroyRef.onDestroy(() => unsubscribe());
  }

  registerBeforeSignOut(callback: () => void): () => void {
    this.beforeSignOutCallbacks.add(callback);
    return () => {
      this.beforeSignOutCallbacks.delete(callback);
    };
  }

  async waitUntilReady(): Promise<User | null> {
    await this.firebase.auth.authStateReady();
    const current = this.firebase.auth.currentUser;
    this.userSignal.set(current);
    this.readySignal.set(true);
    return current;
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
    for (const callback of this.beforeSignOutCallbacks) {
      callback();
    }
    try {
      await firebaseSignOut(this.firebase.auth);
      this.userSignal.set(null);
    } catch (error) {
      // Restore currentUser signal reference if signOut failed so listeners can recover
      this.userSignal.set(this.firebase.auth.currentUser);
      throw error;
    }
  }
}
