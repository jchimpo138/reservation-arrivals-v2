export interface FirebaseWebConfig {
  readonly apiKey: string;
  readonly authDomain: string;
  readonly projectId: string;
  readonly storageBucket?: string;
  readonly messagingSenderId?: string;
  readonly appId: string;
}

export interface EmulatorPorts {
  readonly auth: number;
  readonly firestore: number;
  readonly functions: number;
}

export interface AppEnvironment {
  readonly production: boolean;
  readonly useEmulators: boolean;
  readonly emulatorHost: string;
  readonly emulatorPorts: EmulatorPorts;
  readonly functionsRegion: string;
  readonly firebase: FirebaseWebConfig;
  /** The reviewers' email domain, for the sign-in page. Belongs in the private settings only. */
  readonly reviewerDomain?: string;
}
