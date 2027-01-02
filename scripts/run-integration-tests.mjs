import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

function runNode(label, args, cwd = rootDir, extraEnv = {}) {
  console.log(`\n==> ${label}`);
  const result = spawnSync(process.execPath, args, {
    cwd,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...extraEnv,
    },
  });
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

// 1. Ensure functions/.secret.local exists (FLIGHT_INFO_TOKEN=DRY_RUN)
runNode('Ensure local emulator secret file', [
  resolve(rootDir, 'scripts/ensure-emulator-secret.mjs'),
]);

// 2. Typecheck and bundle Cloud Functions v2 (inlining ../shared/*)
runNode(
  'Typecheck Cloud Functions (strict)',
  [
    resolve(rootDir, 'functions/node_modules/typescript/bin/tsc'),
    '-p',
    resolve(rootDir, 'functions/tsconfig.json'),
    '--noEmit',
  ],
  resolve(rootDir, 'functions'),
);

runNode('Bundle Cloud Functions with esbuild', [resolve(rootDir, 'functions/build.mjs')]);

// 3. Execute integration test suite inside Firebase Auth + Firestore + Functions Emulators
const firebaseCli = resolve(rootDir, 'node_modules/firebase-tools/lib/bin/firebase.js');
const innerTestCmd = 'node ./node_modules/tsx/dist/cli.mjs --test scripts/integration.spec.ts';

runNode(
  'Run Firebase Emulator Integration Suite (Auth + Firestore Rules + Cloud Functions v2)',
  [
    firebaseCli,
    'emulators:exec',
    '--project',
    'demo-flight-info',
    '--only',
    'auth,firestore,functions',
    innerTestCmd,
  ],
  rootDir,
  {
    INTEGRATION_TEST: 'true',
    GCLOUD_PROJECT: 'demo-flight-info',
  },
);
