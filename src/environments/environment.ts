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
    apiKey: 'REPLACE_IN_PHASE_7_PROD_CONFIG',
    authDomain: 'REPLACE_IN_PHASE_7_PROD_CONFIG.firebaseapp.com',
    projectId: 'REPLACE_IN_PHASE_7_PROD_CONFIG',
    appId: 'REPLACE_IN_PHASE_7_PROD_CONFIG',
  },
  reviewerDomain: '',
};
