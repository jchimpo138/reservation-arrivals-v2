import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { logger } from 'firebase-functions/v2';
import { logSend } from './logSend';
import type { UpstreamPostResult } from './upstreamClient';

describe('logSend', () => {
  const LEVELS = ['info', 'warn', 'error'] as const;

  async function run(attempt: number, send: () => Promise<UpstreamPostResult>) {
    const mocks = LEVELS.map((level) => mock.method(logger, level, () => undefined));
    try {
      const result = await logSend(attempt, send);
      const logged = mocks.flatMap(({ mock: { calls } }, index) =>
        calls.map((call) => ({ level: LEVELS[index], args: call.arguments as unknown[] })),
      );
      return { result, logged };
    } finally {
      mocks.forEach((method) => method.mock.restore());
    }
  }

  it('logs how each try went, and raises only what needs someone to fix it to an error', async () => {
    const cases = [
      ['info', { outcome: 'submitted', httpStatus: 200, lastError: null }],
      ['error', { outcome: 'upstream_auth_error', httpStatus: 401, lastError: 'Bad token' }],
      ['error', { outcome: 'upstream_auth_error', httpStatus: null, lastError: 'No address' }],
      ['warn', { outcome: 'upstream_error', httpStatus: 422, lastError: 'Rejected' }],
      ['warn', { outcome: 'uncertain_timeout', httpStatus: 503, lastError: 'Server error' }],
      ['warn', { outcome: 'uncertain_timeout', httpStatus: null, lastError: 'Timed out' }],
    ] as const satisfies ReadonlyArray<readonly [string, UpstreamPostResult]>;

    for (const [level, answer] of cases) {
      const { result, logged } = await run(2, async () => answer);
      assert.equal(result, answer);
      assert.equal(logged.length, 1, answer.lastError ?? answer.outcome);
      const [message, { durationMs, ...rest }] = logged[0].args as [string, { durationMs: number }];
      assert.equal(logged[0].level, level);
      assert.equal(message, 'Tried to send flight details');
      assert.deepEqual(rest, {
        outcome: answer.outcome,
        httpStatus: answer.httpStatus,
        attempt: 2,
      });
      assert.ok(Number.isInteger(durationMs) && durationMs >= 0, `${durationMs}`);
    }
  });

  it('measures how long the service took', async () => {
    const { logged } = await run(1, async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return { outcome: 'submitted', httpStatus: 200, lastError: null };
    });
    const { durationMs } = logged[0].args[1] as { durationMs: number };
    assert.ok(durationMs >= 50 && durationMs < 5_000, `${durationMs} ms`);
  });
});
