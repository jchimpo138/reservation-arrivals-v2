import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PENDING_LOCK_STALE_MS } from '../../shared/flight-info.schema';
import { RETRY_PAUSE_MS, sendWithRetry } from './sendWithRetry';
import { DEFAULT_UPSTREAM_TIMEOUT_MS, type UpstreamPostResult } from './upstreamClient';

describe('sendWithRetry', () => {
  const confirmed: UpstreamPostResult = { outcome: 'submitted', httpStatus: 200, lastError: null };
  const timedOut: UpstreamPostResult = {
    outcome: 'uncertain_timeout',
    httpStatus: null,
    lastError: 'Timed out',
  };
  const serverError: UpstreamPostResult = { ...timedOut, httpStatus: 500 };
  const refused: UpstreamPostResult = {
    outcome: 'upstream_error',
    httpStatus: null,
    lastError: 'Refused',
    connectionRefused: true,
  };
  const rejected: UpstreamPostResult = {
    outcome: 'upstream_error',
    httpStatus: 422,
    lastError: 'Rejected',
  };
  const tooMany: UpstreamPostResult = { ...rejected, httpStatus: 429 };
  const badToken: UpstreamPostResult = {
    outcome: 'upstream_auth_error',
    httpStatus: 401,
    lastError: 'Bad token',
  };

  async function run(...answers: UpstreamPostResult[]) {
    const steps: string[] = [];
    const result = await sendWithRetry(
      async (attempt) => {
        steps.push(`try ${attempt}`);
        return answers[attempt - 1];
      },
      async (ms) => {
        steps.push(`wait ${ms}`);
      },
    );
    return { result, steps };
  }

  it('sends once when the service gives a clear answer', async () => {
    for (const answer of [confirmed, rejected, tooMany, badToken]) {
      assert.deepEqual(await run(answer), { result: answer, steps: ['try 1'] });
    }
  });

  it('tries exactly once more, after a pause, when it does not', async () => {
    for (const first of [timedOut, serverError, refused]) {
      const { result, steps } = await run(first, confirmed);
      assert.equal(result, confirmed);
      assert.deepEqual(steps, ['try 1', `wait ${RETRY_PAUSE_MS}`, 'try 2']);
    }
    assert.equal((await run(timedOut, serverError)).result, serverError);
    assert.equal((await run(refused, refused)).result, refused);
  });

  it('stays uncertain unless the second answer also settles the first try', async () => {
    for (const second of [refused, tooMany]) {
      assert.equal((await run(timedOut, second)).result.outcome, 'uncertain_timeout');
    }
    for (const second of [rejected, badToken]) {
      assert.equal((await run(timedOut, second)).result, second);
    }
    assert.equal((await run(refused, timedOut)).result.outcome, 'uncertain_timeout');
  });

  it('is done before the lock against double submissions runs out', () => {
    const longest = 2 * DEFAULT_UPSTREAM_TIMEOUT_MS + RETRY_PAUSE_MS;
    assert.ok(longest <= PENDING_LOCK_STALE_MS - 10_000, `${longest} ms`);
  });
});
