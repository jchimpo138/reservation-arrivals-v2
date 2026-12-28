import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixturesDir = mkdtempSync(join(tmpdir(), 'seed-reviewers-'));

/** Every case here must stop before the script connects to Firestore. */
function runSeeder(listContent: string | null, projectId = 'fixture-prod') {
  const listPath = join(fixturesDir, 'reviewers.json');
  rmSync(listPath, { force: true });
  if (listContent !== null) {
    writeFileSync(listPath, listContent, 'utf8');
  }
  const env = { ...process.env };
  delete env['FIRESTORE_EMULATOR_HOST'];
  const result = spawnSync(
    process.execPath,
    [
      join(rootDir, 'node_modules/tsx/dist/cli.mjs'),
      join(rootDir, 'scripts/seed-reviewers.ts'),
      '--project',
      projectId,
      '--file',
      listPath,
    ],
    { env, encoding: 'utf8' },
  );
  return { code: result.status, output: result.stdout + result.stderr };
}

describe('seed-reviewers.ts input checks', () => {
  after(() => rmSync(fixturesDir, { recursive: true, force: true }));

  const cases: Array<[string, string | null, RegExp]> = [
    ['a missing list', null, /does not exist/],
    ['invalid JSON', '["someone@secret-company.test"', /not valid JSON/],
    ['an empty list', '[]', /non-empty JSON array/],
    [
      'an entry that is not an email',
      '["a@secret-company.test", "nope"]',
      /Entry 2 .*not an email/,
    ],
    [
      'the unedited example list',
      readFileSync(join(rootDir, 'scripts/seed-reviewers.example.json'), 'utf8'),
      /Entry 1 .*example address/,
    ],
    [
      'a staff entry with an unknown resort',
      '[{ "email": "a@secret-company.test", "resort": "Vila Del Palmar Cabo" }]',
      /Entry 1 .*needs a "resort": .*Villa Del Palmar Cabo, /,
    ],
  ];
  for (const [label, content, message] of cases) {
    it(`rejects ${label} without printing any address`, () => {
      const { code, output } = runSeeder(content);
      assert.equal(code, 1, output);
      assert.match(output, message);
      assert.doesNotMatch(output, /@/);
    });
  }

  it('refuses the local demo project when no emulator is selected', () => {
    const { code, output } = runSeeder('["a@secret-company.test"]', 'demo-flight-info');
    assert.equal(code, 1, output);
    assert.match(output, /local emulator project/);
  });

  it('never touches Firebase Auth', () => {
    const source = readFileSync(join(rootDir, 'scripts/seed-reviewers.ts'), 'utf8');
    assert.doesNotMatch(source, /firebase-admin\/auth|createUser|importUsers/);
  });
});
