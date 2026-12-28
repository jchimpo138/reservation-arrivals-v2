import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

function runStepSync(label, args, cwd = rootDir) {
  console.log(`\n[dev:emulator] ${label}`);
  const result = spawnSync(process.execPath, args, {
    cwd,
    stdio: 'inherit',
    env: process.env,
  });
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function probePort(host, port, timeoutMs = 1500) {
  return new Promise((resolveProbe) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (ok) => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolveProbe(ok);
      }
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

async function waitForPorts(ports, maxWaitMs = 90_000) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const checks = await Promise.all(ports.map((port) => probePort('127.0.0.1', port)));
    if (checks.every(Boolean)) {
      return;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(
    `Timed out waiting for Firebase Emulators on 127.0.0.1 ports [${ports.join(', ')}].`
  );
}

function killChildTree(child) {
  if (!child || child.exitCode !== null || !child.pid) {
    return;
  }
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
    });
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      // already exited
    }
  }
}

// Pre-flight check: fail clearly if another emulator or dev-server instance already holds our ports
const REQUIRED_PORTS = [
  { host: '127.0.0.1', port: 9099, label: 'Auth Emulator' },
  { host: '127.0.0.1', port: 8080, label: 'Firestore Emulator' },
  { host: '127.0.0.1', port: 5001, label: 'Functions Emulator' },
  { host: '127.0.0.1', port: 4000, label: 'Emulator UI' },
  { host: '127.0.0.1', port: 4200, label: 'Angular Dev Server (IPv4)' },
  { host: '::1', port: 4200, label: 'Angular Dev Server (IPv6)' },
];

const busyPorts = [];
for (const entry of REQUIRED_PORTS) {
  if (await probePort(entry.host, entry.port, 500)) {
    busyPorts.push(`${entry.host}:${entry.port} (${entry.label})`);
  }
}
if (busyPorts.length > 0) {
  console.error(
    `\n[dev:emulator] Cannot start because required port(s) are already in use:\n  - ${busyPorts.join(
      '\n  - '
    )}\nStop the running emulator or Angular server instance and try again.`
  );
  process.exit(1);
}

// Step 1: Ensure functions/.secret.local (FLIGHT_INFO_TOKEN=DRY_RUN) & functions/.env.local exist
runStepSync('Step 1/5: Ensuring local emulator secret & param defaults...', [
  resolve(rootDir, 'scripts/ensure-emulator-secret.mjs'),
]);

// Step 2: Typecheck & bundle Cloud Functions v2 (inlining ../shared/*)
runStepSync(
  'Step 2/5: Typechecking & bundling Cloud Functions v2...',
  [
    resolve(rootDir, 'functions/node_modules/typescript/bin/tsc'),
    '-p',
    resolve(rootDir, 'functions/tsconfig.json'),
    '--noEmit',
  ],
  resolve(rootDir, 'functions')
);
runStepSync('Bundling functions/lib/index.js via esbuild...', [
  resolve(rootDir, 'functions/build.mjs'),
]);

// Step 3: Start Firebase Emulators (--project demo-flight-info on 127.0.0.1, no --export-on-exit)
console.log(
  '\n[dev:emulator] Step 3/5: Starting Firebase Auth (9099), Firestore (8080), and Functions (5001) Emulators...'
);
const firebaseCli = resolve(rootDir, 'node_modules/firebase-tools/lib/bin/firebase.js');
const emulatorsProc = spawn(
  process.execPath,
  [
    firebaseCli,
    'emulators:start',
    '--project',
    'demo-flight-info',
    '--only',
    'auth,firestore,functions',
  ],
  {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      GCLOUD_PROJECT: 'demo-flight-info',
    },
  }
);

let ngServeProc = null;
let shuttingDown = false;

function shutdownAll(exitCode = 0) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log('\n[dev:emulator] Shutting down Angular dev server and Firebase Emulators...');
  killChildTree(ngServeProc);
  killChildTree(emulatorsProc);
  process.exit(exitCode);
}

process.on('SIGINT', () => shutdownAll(0));
process.on('SIGTERM', () => shutdownAll(0));

emulatorsProc.on('exit', (code) => {
  if (!shuttingDown) {
    console.error(`[dev:emulator] Firebase Emulators exited unexpectedly (code ${code ?? 1}).`);
    shutdownAll(code ?? 1);
  }
});

try {
  await waitForPorts([9099, 8080, 5001]);
} catch (error) {
  console.error(error);
  shutdownAll(1);
}

// Step 4: Seed dynamic relative-dated Auth & Firestore records
console.log('\n[dev:emulator] Step 4/5: Seeding Auth & Firestore Emulators...');
const seedResult = spawnSync(
  process.execPath,
  [resolve(rootDir, 'scripts/seed-emulator.mjs')],
  {
    cwd: rootDir,
    stdio: 'inherit',
    env: process.env,
  }
);
if (seedResult.status !== 0) {
  console.error('[dev:emulator] Emulator seeding failed.');
  shutdownAll(seedResult.status ?? 1);
}

// Step 5: Serve Angular at http://localhost:4200 pointed at 127.0.0.1 emulators
console.log(
  '\n[dev:emulator] Step 5/5: Starting Angular dev server (http://localhost:4200, configuration=emulator)...'
);
const ngCli = resolve(rootDir, 'node_modules/@angular/cli/bin/ng.js');
ngServeProc = spawn(
  process.execPath,
  [ngCli, 'serve', '--configuration=emulator', '--port', '4200'],
  {
    cwd: rootDir,
    stdio: 'inherit',
    env: process.env,
  }
);

ngServeProc.on('exit', (code) => {
  if (!shuttingDown) {
    shutdownAll(code ?? 1);
  }
});
