import { AppEnvironment } from './environment.model';

export const environment: AppEnvironment = {
  production: true,
  useEmulators: false,
  emulatorHost: '127.0.0.1',
  emulatorPorts: {
    auth: 9099,
    firestore: 8080,
    functions: 5001,
  },
  functionsRegion: 'us-central1',
  firebase: {
    apiKey: 'REPLACE_ME',
    authDomain: 'REPLACE_ME.firebaseapp.com',
    projectId: 'REPLACE_ME',
    appId: 'REPLACE_ME',
  },
  reviewerDomain: '',
};
