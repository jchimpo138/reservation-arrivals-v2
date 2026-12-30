/**
 * Predeploy guard, run by the hooks in firebase.json. A non-zero exit stops the deploy.
 *
 *   node scripts/verify-prod-deploy.mjs            Settings in functions/.env.<project-id>
 *   node scripts/verify-prod-deploy.mjs --hosting  Firebase web config used by the production build
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { tsImport } from 'tsx/esm/api';
import { resolveProjectId } from './resolve-project-id.mjs';

const PLACEHOLDER_NAMES = new Set([
  'test candidate',
  'jane doe',
  'john doe',
  'your real full name',
]);
const WEB_CONFIG_PATH = 'src/environments/environment.prod.local.ts';

async function checkFunctionSettings(rootDir, projectId) {
  const envFile = `functions/.env.${projectId}`;
  const envPath = resolve(rootDir, envFile);
  if (!existsSync(envPath)) {
    throw new Error(`${envFile} does not exist. Set CANDIDATE_NAME and FLIGHT_INFO_URL in it.`);
  }

  // Windows editors and PowerShell often save UTF-8 with a BOM, which would hide the first key.
  const env = parseEnv(readFileSync(envPath, 'utf8').replace(/^\uFEFF/, ''));
  await checkCandidateName(env, envFile);
  checkServiceUrl(env, envFile);
}

/** Never repeats the address, as it should not end up in deploy logs. */
function checkServiceUrl(env, envFile) {
  const url = (env.FLIGHT_INFO_URL ?? '').trim();
  const howToFix = `Set it to the address of the reservation service in ${envFile}.`;
  if (url.length === 0) {
    throw new Error(`FLIGHT_INFO_URL is missing or empty. ${howToFix}`);
  }
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:') {
    throw new Error(`FLIGHT_INFO_URL has to start with https:// and be complete. ${howToFix}`);
  }
}

async function checkCandidateName(env, envFile) {
  const howToFix = `Set CANDIDATE_NAME="<your real full name>" in ${envFile}.`;
  const name = (env.CANDIDATE_NAME ?? '').trim();

  if (name.length === 0) {
    throw new Error(`CANDIDATE_NAME is missing or empty. ${howToFix}`);
  }
  if (name.length < 3) {
    throw new Error(`CANDIDATE_NAME is shorter than 3 characters. ${howToFix}`);
  }
  if (/[<>]/.test(name) || PLACEHOLDER_NAMES.has(name.toLowerCase().replace(/\s+/g, ' '))) {
    throw new Error(`CANDIDATE_NAME is still a placeholder ("${name}"). ${howToFix}`);
  }

  const { isValidHttpHeaderValue } = await tsImport(
    '../shared/flight-info.schema.ts',
    import.meta.url,
  );
  if (!isValidHttpHeaderValue(name)) {
    throw new Error(
      'CANDIDATE_NAME contains characters that cannot be sent in an HTTP header (for example a ' +
        'curly apostrophe), so every live submission would fail. Use plain Latin characters.',
    );
  }
}

async function checkWebConfig(rootDir, projectId) {
  const configPath = resolve(rootDir, WEB_CONFIG_PATH);
  if (!existsSync(configPath)) {
    throw new Error(
      `${WEB_CONFIG_PATH} does not exist. Copy src/environments/environment.ts to that path and ` +
        `fill in the values from "npx firebase apps:sdkconfig web --project ${projectId}".`,
    );
  }

  const { environment } = await tsImport(pathToFileURL(configPath).href, import.meta.url);
  if (environment?.production !== true || environment.useEmulators !== false) {
    throw new Error(`${WEB_CONFIG_PATH} must set production: true and useEmulators: false.`);
  }
  for (const key of ['apiKey', 'authDomain', 'projectId', 'appId']) {
    const value = environment.firebase?.[key];
    if (typeof value !== 'string' || value.trim() === '' || value.includes('REPLACE_')) {
      throw new Error(`firebase.${key} in ${WEB_CONFIG_PATH} is empty or still a placeholder.`);
    }
  }
  if (environment.firebase.projectId !== projectId) {
    throw new Error(
      `${WEB_CONFIG_PATH} is for project "${environment.firebase.projectId}", but this deploy ` +
        `targets "${projectId}".`,
    );
  }
  checkContentSecurityPolicy(rootDir, projectId, environment);
}

/** The browser blocks sign-in or every function if the policy names another project's addresses. */
function checkContentSecurityPolicy(rootDir, projectId, { firebase, functionsRegion }) {
  const { hosting } = JSON.parse(readFileSync(resolve(rootDir, 'firebase.json'), 'utf8'));
  const policy = hosting.headers
    .flatMap(({ headers }) => headers)
    .find(({ key }) => key === 'Content-Security-Policy')?.value;
  const sources = new Map(
    (policy ?? '').split(';').map((directive) => {
      const [name, ...values] = directive.trim().split(/\s+/);
      return [name, values];
    }),
  );
  const needed = {
    'frame-src': `https://${firebase.authDomain}`,
    'connect-src': `https://${functionsRegion}-${projectId}.cloudfunctions.net`,
  };
  for (const [directive, source] of Object.entries(needed)) {
    if (!sources.get(directive)?.includes(source)) {
      throw new Error(
        `The Content-Security-Policy in firebase.json needs ${source} in ${directive}. Replace the ` +
          'other project ID there with your own.',
      );
    }
  }
}

try {
  const { values } = parseArgs({ options: { hosting: { type: 'boolean', default: false } } });
  // The Firebase CLI sets PROJECT_DIR for hooks; the tests use it to point at fixture folders.
  const rootDir = process.env.PROJECT_DIR || resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const projectId = resolveProjectId(rootDir);

  if (values.hosting) {
    await checkWebConfig(rootDir, projectId);
    console.log(`[verify-prod-deploy] Firebase web config is set for ${projectId}.`);
  } else {
    await checkFunctionSettings(rootDir, projectId);
    console.log(`[verify-prod-deploy] The functions' settings are set for ${projectId}.`);
  }
} catch (error) {
  console.error(`[verify-prod-deploy] Deploy blocked: ${error.message}`);
  // Not 1: on Windows the Firebase CLI reports a hook that exits with 1 as "command not found".
  process.exit(2);
}
