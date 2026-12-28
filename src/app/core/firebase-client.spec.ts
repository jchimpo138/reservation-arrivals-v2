import { deleteApp } from 'firebase/app';
import { terminate } from 'firebase/firestore';
import { environment as emulatorEnv } from '../../environments/environment.emulator';
import { createFirebaseClientServices } from './firebase-client';

describe('createFirebaseClientServices', () => {
  it('initializes Firebase Auth, Firestore, and Functions against 127.0.0.1 emulators idempotently', async () => {
    const first = createFirebaseClientServices(emulatorEnv, 'unit-emulator-app');
    const second = createFirebaseClientServices(emulatorEnv, 'unit-emulator-app');

    expect(first.app).toBe(second.app);
    expect(first.auth.emulatorConfig).toEqual({
      protocol: 'http',
      host: '127.0.0.1',
      port: 9099,
      options: { disableWarnings: true },
    });

    await terminate(first.firestore);
    await deleteApp(first.app);
  });
});
