import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '../..');

function collectProductionTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectProductionTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      results.push(fullPath);
    }
  }
  return results;
}

/** Each has a test of its own, which checks that it logs nothing about a guest or their flight. */
const FILES_THAT_LOG = new Set(['logFailedSave.ts', 'logSend.ts']);

describe('automated backend & repository security/privacy hygiene audit', () => {
  it('enforces zero console/logger statements across shared/ and functions/src/ production code (preventing PII/comment/token leaks)', () => {
    const prodFiles = [
      ...collectProductionTsFiles(resolve(rootDir, 'shared')),
      ...collectProductionTsFiles(resolve(rootDir, 'functions/src')),
    ];
    assert.ok(prodFiles.length >= 7, 'Expected all shared and functions production TS files');

    for (const filePath of prodFiles) {
      if (FILES_THAT_LOG.has(basename(filePath))) {
        continue;
      }
      const source = readFileSync(filePath, 'utf8');
      assert.equal(
        /\b(?:console|logger)\s*[.[]/.test(source),
        false,
        `Disallowed console/logger call found in ${filePath}`,
      );
    }
  });

  it('enforces explicit secrets binding and logged tries on submitFlightInfo, and manual redirect mode on upstreamClient', () => {
    const submitSource = readFileSync(
      resolve(rootDir, 'functions/src/submitFlightInfo.ts'),
      'utf8',
    );
    assert.match(submitSource, /secrets:\s*\[\s*flightInfoToken\s*\]/);
    assert.match(submitSource, /timeoutSeconds:\s*60\b/);
    assert.match(submitSource, /sendWithRetry\(\(attempt\) =>\s*logSend\(attempt,/);

    const upstreamSource = readFileSync(
      resolve(rootDir, 'functions/src/upstreamClient.ts'),
      'utf8',
    );
    assert.match(upstreamSource, /redirect:\s*['"]manual['"]/);
  });

  it('keeps the address of the reservation service out of the code', () => {
    for (const file of ['submitFlightInfo.ts', 'upstreamClient.ts']) {
      const source = readFileSync(resolve(rootDir, 'functions/src', file), 'utf8');
      assert.doesNotMatch(source, /https?:\/\//, file);
    }
  });

  it('enforces .gitignore rules for HANDOVER.md, .secret.local, .env*, *.local.json, and *.local.ts', () => {
    const gitignore = readFileSync(resolve(rootDir, '.gitignore'), 'utf8');
    for (const requiredPattern of [
      'HANDOVER.md',
      'functions/.secret.local',
      'functions/.env*',
      'scripts/*.local.json',
      'src/environments/*.local.ts',
    ]) {
      assert.equal(
        gitignore.includes(requiredPattern),
        true,
        `Missing required .gitignore pattern: ${requiredPattern}`,
      );
    }
  });
});
