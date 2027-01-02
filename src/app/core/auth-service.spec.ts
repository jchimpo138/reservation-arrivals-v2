import { TestBed } from '@angular/core/testing';
import { deleteApp } from 'firebase/app';
import type { IdTokenResult, User } from 'firebase/auth';
import { terminate } from 'firebase/firestore';
import { environment as emulatorEnv } from '../../environments/environment.emulator';
import { AuthService } from './auth-service';
import { createFirebaseClientServices, FIREBASE_SERVICES } from './firebase-client';

describe('AuthService', () => {
  it('knows the only trip that a login from a magic link may open', async () => {
    const auth: { currentUser: Partial<User> | null } = { currentUser: null };
    const signInWith = (claims: object) => {
      auth.currentUser = { getIdTokenResult: async () => ({ claims }) as IdTokenResult };
    };
    TestBed.configureTestingModule({
      providers: [
        {
          provide: FIREBASE_SERVICES,
          useValue: { auth: Object.assign(auth, { onAuthStateChanged: () => () => undefined }) },
        },
      ],
    });
    const authService = TestBed.inject(AuthService);
    expect(await authService.readLinkedLegID()).toBeNull();
    signInWith({ link: { id: 'hash', legID: '904218' } });
    expect(await authService.readLinkedLegID()).toBe('904218');
    signInWith({ ownLink: true }); // The owner was signed in already, and keeps every trip
    expect(await authService.readLinkedLegID()).toBeNull();
  });

  it('resolves waitUntilReady() and invokes registered beforeSignOut callbacks during signOut', async () => {
    const services = createFirebaseClientServices(emulatorEnv, 'auth-service-unit-app');
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        {
          provide: FIREBASE_SERVICES,
          useValue: services,
        },
      ],
    });

    const authService = TestBed.inject(AuthService);
    const resolvedUser = await authService.waitUntilReady();

    expect(resolvedUser).toBeNull();
    expect(authService.authReady()).toBe(true);
    expect(authService.isAuthenticated()).toBe(false);

    const resumeSpy = vi.fn();
    const beforeSignOutSpy = vi.fn(() => resumeSpy);
    const unregister = authService.registerBeforeSignOut(beforeSignOutSpy);
    await authService.signOut();
    expect(beforeSignOutSpy).toHaveBeenCalledTimes(1);

    expect(resumeSpy).not.toHaveBeenCalled();

    // The browser refuses to clear the saved sign-in, so the account stays signed in
    const user = { uid: 'u-1' } as User;
    vi.spyOn(services.auth, 'currentUser', 'get').mockReturnValue(user);
    vi.spyOn(services.auth, 'signOut').mockRejectedValueOnce(new Error('storage is blocked'));
    await expect(authService.signOut()).rejects.toThrow('storage is blocked');
    expect(resumeSpy).toHaveBeenCalledTimes(1);
    expect(authService.user()).toBe(user);
    expect(authService.signOutFailed()).toBe(true);
    vi.restoreAllMocks();

    // Signed out elsewhere, such as in another tab
    await authService.waitUntilReady();
    expect(authService.user()).toBeNull();
    expect(authService.signOutFailed()).toBe(false);

    // Anyone can register a password for someone else's address, so that alone signs nobody in
    const withPassword = { uid: 'u-2', providerData: [{ providerId: 'password' }] };
    const currentUser = vi.spyOn(services.auth, 'currentUser', 'get');
    for (const emailVerified of [false, true]) {
      currentUser.mockReturnValue({ ...withPassword, emailVerified } as User);
      expect((await authService.waitUntilReady())?.uid).toBe(emailVerified ? 'u-2' : undefined);
      expect(authService.isAuthenticated()).toBe(emailVerified);
    }
    vi.restoreAllMocks();

    beforeSignOutSpy.mockClear();
    unregister();
    await authService.signOut();
    expect(beforeSignOutSpy).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    await terminate(services.firestore);
    await deleteApp(services.app);
  });
});
