import { InjectionToken } from '@angular/core';
import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, type Functions } from 'firebase/functions';
import { environment } from '../../environments/environment';
import type { AppEnvironment } from '../../environments/environment.model';

export interface FirebaseClientServices {
  readonly app: FirebaseApp;
  readonly auth: Auth;
  readonly firestore: Firestore;
  readonly functions: Functions;
}

const connectedAppNames = new Set<string>();

export function createFirebaseClientServices(
  env: AppEnvironment = environment,
  appName = '[DEFAULT]'
): FirebaseClientServices {
  const existing = getApps().find((candidate) => candidate.name === appName);
  const app = existing ?? initializeApp(env.firebase, appName);
  const auth = getAuth(app);
  const firestore = getFirestore(app);
  const functions = getFunctions(app, env.functionsRegion);

  if (env.useEmulators && !connectedAppNames.has(app.name)) {
    connectedAppNames.add(app.name);
    connectAuthEmulator(auth, `http://${env.emulatorHost}:${env.emulatorPorts.auth}`, {
      disableWarnings: true,
    });
    connectFirestoreEmulator(firestore, env.emulatorHost, env.emulatorPorts.firestore);
    connectFunctionsEmulator(functions, env.emulatorHost, env.emulatorPorts.functions);
  }

  return {
    app,
    auth,
    firestore,
    functions,
  };
}

export const FIREBASE_SERVICES = new InjectionToken<FirebaseClientServices>(
  'FIREBASE_SERVICES',
  {
    providedIn: 'root',
    factory: () => createFirebaseClientServices(environment),
  }
);
