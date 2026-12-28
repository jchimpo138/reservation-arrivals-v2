import { AppEnvironment } from './environment.model';

export const environment: AppEnvironment = {
  production: false,
  useEmulators: true,
  emulatorHost: '127.0.0.1',
  emulatorPorts: {
    auth: 9099,
    firestore: 8080,
    functions: 5001,
  },
  functionsRegion: 'us-central1',
  firebase: {
    apiKey: 'demo-flight-info-local-key',
    authDomain: 'demo-flight-info.firebaseapp.com',
    projectId: 'demo-flight-info',
    appId: '1:000000000000:web:demoflightinfo',
  },
};
