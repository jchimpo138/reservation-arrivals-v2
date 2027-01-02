import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

function runNodeScript(label, args, cwd = rootDir) {
  console.log(`\n==> ${label}`);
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

function collectSpecFiles(dir, excludeNames = new Set()) {
  if (!existsSync(dir)) {
    return [];
  }
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSpecFiles(fullPath, excludeNames));
    } else if (entry.isFile() && entry.name.endsWith('.spec.ts') && !excludeNames.has(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

const rootTscBin = resolve(rootDir, 'node_modules/typescript/bin/tsc');
const functionsTscBin = resolve(rootDir, 'functions/node_modules/typescript/bin/tsc');

runNodeScript('Typecheck Angular app & shared schema (tsconfig.app.json, strict)', [
  rootTscBin,
  '-p',
  resolve(rootDir, 'tsconfig.app.json'),
  '--noEmit',
]);

runNodeScript('Typecheck Angular unit specs (tsconfig.spec.json, strict)', [
  rootTscBin,
  '-p',
  resolve(rootDir, 'tsconfig.spec.json'),
  '--noEmit',
]);

runNodeScript('Typecheck browser tests (e2e/tsconfig.json, strict)', [
  rootTscBin,
  '-p',
  resolve(rootDir, 'e2e/tsconfig.json'),
  '--noEmit',
]);

runNodeScript(
  'Typecheck Cloud Functions & shared schema (functions/tsconfig.json, strict)',
  [functionsTscBin, '-p', resolve(rootDir, 'functions/tsconfig.json'), '--noEmit'],
  resolve(rootDir, 'functions'),
);

const nodeSpecs = [
  ...collectSpecFiles(resolve(rootDir, 'shared')),
  ...collectSpecFiles(resolve(rootDir, 'functions/src')),
  ...collectSpecFiles(resolve(rootDir, 'scripts'), new Set(['integration.spec.ts'])),
];

if (nodeSpecs.length > 0) {
  const tsxCli = resolve(rootDir, 'node_modules/tsx/dist/cli.mjs');
  runNodeScript('Run Node, hygiene & HTTP contract unit specs (tsx --test)', [
    tsxCli,
    '--test',
    ...nodeSpecs,
  ]);
}

const ngCli = resolve(rootDir, 'node_modules/@angular/cli/bin/ng.js');
runNodeScript('Run Angular unit specs (Vitest)', [ngCli, 'test', '--watch=false']);
