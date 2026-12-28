import { TestBed } from '@angular/core/testing';
import { deleteApp } from 'firebase/app';
import { terminate } from 'firebase/firestore';
import { environment as emulatorEnv } from '../../environments/environment.emulator';
import { AuthService } from './auth-service';
import { createFirebaseClientServices, FIREBASE_SERVICES } from './firebase-client';

describe('AuthService', () => {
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

    const beforeSignOutSpy = vi.fn();
    const unregister = authService.registerBeforeSignOut(beforeSignOutSpy);
    await authService.signOut();
    expect(beforeSignOutSpy).toHaveBeenCalledTimes(1);

    unregister();
    await authService.signOut();
    expect(beforeSignOutSpy).toHaveBeenCalledTimes(1);

    TestBed.resetTestingModule();
    await terminate(services.firestore);
    await deleteApp(services.app);
  });
});
