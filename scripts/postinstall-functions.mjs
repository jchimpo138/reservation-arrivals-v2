import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.SKIP_FUNCTIONS_POSTINSTALL === '1') {
  process.exit(0);
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const functionsDir = resolve(__dirname, '..', 'functions');

// Strip parent npm lifecycle env vars so npm inside functions/ never resolves root package.json
const cleanEnv = {};
for (const [key, value] of Object.entries(process.env)) {
  const lower = key.toLowerCase();
  if (
    lower.startsWith('npm_package_') ||
    lower.startsWith('npm_lifecycle_') ||
    lower === 'npm_config_local_prefix' ||
    lower === 'npm_config_prefix' ||
    lower === 'init_cwd'
  ) {
    continue;
  }
  cleanEnv[key] = value;
}
cleanEnv.SKIP_FUNCTIONS_POSTINSTALL = '1';

const npmExecPath = process.env.npm_execpath;
const useNodeDirectly = Boolean(npmExecPath && existsSync(npmExecPath));

console.log('Installing Cloud Functions dependencies in functions/...');
const result = useNodeDirectly
  ? spawnSync(process.execPath, [npmExecPath, 'install', '--no-audit', '--no-fund'], {
      cwd: functionsDir,
      stdio: 'inherit',
      env: cleanEnv,
    })
  : spawnSync(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['install', '--no-audit', '--no-fund'],
      {
        cwd: functionsDir,
        stdio: 'inherit',
        shell: process.platform === 'win32',
        env: cleanEnv,
      },
    );

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}
