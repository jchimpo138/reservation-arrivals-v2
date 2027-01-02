import { appendFileSync, copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const exampleSecretPath = resolve(rootDir, 'functions/.secret.local.example');
const targetSecretPath = resolve(rootDir, 'functions/.secret.local');
const targetEnvLocalPath = resolve(rootDir, 'functions/.env.local');

if (!existsSync(targetSecretPath)) {
  if (!existsSync(exampleSecretPath)) {
    console.error(`Missing ${exampleSecretPath}; cannot initialize functions/.secret.local.`);
    process.exit(1);
  }
  copyFileSync(exampleSecretPath, targetSecretPath);
  console.log(
    'Initialized functions/.secret.local from functions/.secret.local.example (DRY_RUN).',
  );
} else {
  console.log('functions/.secret.local already present.');
}

// Pre-populate gitignored functions/.env.local so interactive `firebase emulators:start`
// never pauses to prompt for its settings on fresh clones.
if (!existsSync(targetEnvLocalPath)) {
  writeFileSync(targetEnvLocalPath, 'CANDIDATE_NAME="test candidate"\n', 'utf8');
  console.log('Initialized functions/.env.local with default CANDIDATE_NAME="test candidate".');
}
if (!/^\s*FLIGHT_INFO_URL\s*=/m.test(readFileSync(targetEnvLocalPath, 'utf8'))) {
  // The emulator only simulates sending, so it needs no address
  appendFileSync(targetEnvLocalPath, '\nFLIGHT_INFO_URL=""\n', 'utf8');
}
