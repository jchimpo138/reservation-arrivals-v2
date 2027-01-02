import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const guardPath = join(rootDir, 'scripts/verify-prod-deploy.mjs');
const PROJECT_ID = 'fixture-prod';
const fixturesDir = mkdtempSync(join(tmpdir(), 'verify-prod-deploy-'));
let fixtureCount = 0;

/** Runs the real guard against a throwaway project folder containing only `files`. */
function runGuard(
  files: Record<string, string>,
  { args = [] as string[], projectId = PROJECT_ID as string | null } = {},
): Promise<{ code: number | null; output: string }> {
  const projectDir = join(fixturesDir, String((fixtureCount += 1)));
  mkdirSync(projectDir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(projectDir, path)), { recursive: true });
    writeFileSync(join(projectDir, path), content, 'utf8');
  }

  const env: NodeJS.ProcessEnv = { ...process.env, PROJECT_DIR: projectDir };
  delete env['GCLOUD_PROJECT'];
  if (projectId !== null) {
    env['GCLOUD_PROJECT'] = projectId;
  }

  return new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, [guardPath, ...args], { env });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolveRun({ code, output }));
  });
}

const envFile = (content: string) => ({ [`functions/.env.${PROJECT_ID}`]: content });
const SERVICE_URL = 'FLIGHT_INFO_URL="https://service.example/flights"\n';

const firebaseJson = readFileSync(join(rootDir, 'firebase.json'), 'utf8');
const firebaseJsonFor = (projectId: string) =>
  firebaseJson.replaceAll('reservation-arrivals-v2', projectId);

const webConfig = (overrides: Record<string, string> = {}, flags = '') => {
  const firebase = {
    apiKey: 'fixture-key',
    authDomain: 'fixture-prod.firebaseapp.com',
    projectId: PROJECT_ID,
    appId: '1:1:web:fixture',
    ...overrides,
  };
  return {
    'src/environments/environment.prod.local.ts': `import { AppEnvironment } from './environment.model';
export const environment: AppEnvironment = {
  production: true, useEmulators: false, ${flags}
  emulatorHost: '127.0.0.1', emulatorPorts: { auth: 1, firestore: 2, functions: 3 },
  functionsRegion: 'us-central1', firebase: ${JSON.stringify(firebase)},
};
`,
    'src/environments/environment.model.ts': 'export interface AppEnvironment { x?: unknown }\n',
    'firebase.json': firebaseJsonFor(PROJECT_ID),
  };
};

describe('verify-prod-deploy.mjs predeploy guard', { concurrency: 4 }, () => {
  after(() => rmSync(fixturesDir, { recursive: true, force: true }));

  const blockedNames: Array<[string, Record<string, string>, RegExp]> = [
    ['a missing env file', {}, /functions\/\.env\.fixture-prod does not exist/],
    ['a missing CANDIDATE_NAME', envFile('OTHER="x"\n'), /missing or empty/],
    ['an empty CANDIDATE_NAME', envFile('CANDIDATE_NAME="  "\n'), /missing or empty/],
    ['a name under 3 characters', envFile('CANDIDATE_NAME="Al"\n'), /shorter than 3/],
    ['"test candidate"', envFile('CANDIDATE_NAME="test candidate"\n'), /placeholder/],
    ['"TEST  Candidate"', envFile('CANDIDATE_NAME="TEST  Candidate"\n'), /placeholder/],
    ['"Jane Doe"', envFile('CANDIDATE_NAME=Jane Doe\n'), /placeholder/],
    ['"John Doe"', envFile('CANDIDATE_NAME="John Doe"\n'), /placeholder/],
    ['angle brackets', envFile('CANDIDATE_NAME="<Your Real Full Name>"\n'), /placeholder/],
    ['a curly apostrophe', envFile('CANDIDATE_NAME="Sam O\u2019Neil"\n'), /HTTP header/],
  ];
  const withUrl = (url: string) => envFile(`CANDIDATE_NAME="Maren Holloway"\n${url}\n`);
  const blockedUrls: Array<[string, Record<string, string>, RegExp]> = [
    ['a missing FLIGHT_INFO_URL', withUrl(''), /FLIGHT_INFO_URL is missing or empty/],
    ['an empty FLIGHT_INFO_URL', withUrl('FLIGHT_INFO_URL=" "'), /missing or empty/],
    ['a placeholder address', withUrl('FLIGHT_INFO_URL="<address>"'), /has to start with https/],
    [
      'an address that would send the token unencrypted',
      withUrl('FLIGHT_INFO_URL="http://service.example/flights"'),
      /has to start with https/,
    ],
  ];
  for (const [label, files, message] of [...blockedNames, ...blockedUrls]) {
    it(`blocks ${label}`, async () => {
      const { code, output } = await runGuard(files);
      assert.equal(code, 2, output);
      assert.match(output, message);
      assert.doesNotMatch(output, /service\.example/, 'Deploy logs should not show the address');
    });
  }

  it('accepts a real name, quoted or not, with a BOM, comment or CRLF line endings', async () => {
    for (const content of [
      'CANDIDATE_NAME="Maren Holloway"\n',
      'CANDIDATE_NAME=Zoë Rivera # sent upstream\r\nOTHER=1\r\n',
      '\uFEFFCANDIDATE_NAME="Sam O\'Neil"\r\n',
    ]) {
      const { code, output } = await runGuard(envFile(content + SERVICE_URL));
      assert.equal(code, 0, output);
      assert.doesNotMatch(output, /service\.example/, 'Deploy logs should not show the address');
    }
  });

  it('uses the .firebaserc default project only when GCLOUD_PROJECT is not set', async () => {
    const files = {
      '.firebaserc': JSON.stringify({ projects: { default: 'from-rc' } }),
      'functions/.env.from-rc': `CANDIDATE_NAME="Maren Holloway"\n${SERVICE_URL}`,
    };
    assert.equal((await runGuard(files, { projectId: null })).code, 0);
    const other = await runGuard(files);
    assert.equal(other.code, 2);
    assert.match(other.output, /\.env\.fixture-prod does not exist/);
  });

  const hosting = { args: ['--hosting'] };
  const blockedConfigs: Array<[string, Record<string, string>, RegExp]> = [
    ['a missing web config', {}, /environment\.prod\.local\.ts does not exist/],
    ['a placeholder value', webConfig({ apiKey: 'REPLACE_ME' }), /firebase\.apiKey .*placeholder/],
    ['an empty value', webConfig({ appId: '' }), /firebase\.appId/],
    ['another project', webConfig({ projectId: 'other' }), /for project "other"/],
    ['emulator settings', webConfig({}, 'useEmulators: true,'), /useEmulators: false/],
    [
      "another project's security policy",
      { ...webConfig(), 'firebase.json': firebaseJsonFor('other') },
      /needs https:\/\/fixture-prod\.firebaseapp\.com in frame-src/,
    ],
  ];
  for (const [label, files, message] of blockedConfigs) {
    it(`--hosting blocks ${label}`, async () => {
      const { code, output } = await runGuard(files, hosting);
      assert.equal(code, 2, output);
      assert.match(output, message);
    });
  }

  it('--hosting accepts a web config for the project being deployed', async () => {
    const { code, output } = await runGuard(webConfig(), hosting);
    assert.equal(code, 0, output);
  });

  it('is wired into firebase.json, and hosting always rebuilds after the check', () => {
    const config = JSON.parse(readFileSync(join(rootDir, 'firebase.json'), 'utf8'));
    assert.ok(config.functions[0].predeploy.includes('node scripts/verify-prod-deploy.mjs'));
    assert.deepEqual(config.hosting.predeploy, [
      'node scripts/verify-prod-deploy.mjs --hosting',
      'npm run build:deploy',
    ]);
  });

  it('protects every page, but leaves alone the Firebase pages that Google sign-in puts in a frame', () => {
    const { hosting: site } = JSON.parse(readFileSync(join(rootDir, 'firebase.json'), 'utf8'));
    const rules: { regex: string; headers: { key: string }[] }[] = site.headers;
    const headersOf = (path: string) =>
      rules
        .filter(({ regex }) => new RegExp(regex).test(path))
        .flatMap(({ headers }) => headers.map(({ key }) => key));
    const security = [
      'Content-Security-Policy',
      'Permissions-Policy',
      'X-Frame-Options',
      'X-Content-Type-Options',
      'Referrer-Policy',
      'Cross-Origin-Opener-Policy',
    ];

    // Pages are also checked for a new version each time, so nobody gets the old site after a deploy
    for (const page of ['/', '/login', '/trips/904218', '/magic-link']) {
      assert.deepEqual(headersOf(page), [...security, 'Cache-Control'], page);
    }
    // These get a new name with every change, so browsers can keep them
    for (const file of ['/main-ABC123.js', '/styles-ABC123.css', '/media/lato-ABC123.woff2']) {
      assert.deepEqual(headersOf(file), [...security, 'Cache-Control'], file);
    }
    assert.deepEqual(headersOf('/favicon.svg'), security);
    for (const page of ['/__/auth/iframe', '/__/auth/iframe.js']) {
      assert.deepEqual(headersOf(page), [], page);
    }
  });

  it('keeps other sites away from its window, but not from the popup that Google sign-in opens', () => {
    const { hosting: site } = JSON.parse(readFileSync(join(rootDir, 'firebase.json'), 'utf8'));
    const headers: { key: string; value: string }[] = site.headers.flatMap(
      (rule: { headers: unknown[] }) => rule.headers,
    );
    const policies = headers.filter(({ key }) => key === 'Cross-Origin-Opener-Policy');
    // With plain "same-origin", the popup couldn't report back and nobody could sign in
    assert.deepEqual(
      policies.map(({ value }) => value),
      ['same-origin-allow-popups'],
    );
  });

  it('never answers with a page for a file that is gone, which browsers would keep for a year', () => {
    const { hosting: site } = JSON.parse(readFileSync(join(rootDir, 'firebase.json'), 'utf8'));
    const [{ regex }] = site.rewrites;
    assert.match('/trips/904218', new RegExp(regex));
    assert.doesNotMatch('/chunk-ABC123.js', new RegExp(regex));
  });
});
