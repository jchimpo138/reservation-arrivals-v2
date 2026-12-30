import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { logger } from 'firebase-functions/v2';
import { logFailedSave } from './logFailedSave';

describe('logFailedSave', () => {
  const logged = (error: unknown) => {
    const log = mock.method(logger, 'error', () => undefined);
    try {
      logFailedSave(error);
      return log.mock.calls.map((call) => call.arguments);
    } finally {
      log.mock.restore();
    }
  };
  const entry = (code: string | number) => [["Couldn't save the result of a submission", { code }]];

  it('logs the error code, and never the message, which can name the guest or their trip', () => {
    const error = Object.assign(new Error('No document users/uid-1/trips/904218'), {
      code: 5,
      details: 'Jordan Lee, DL1482',
    });
    assert.deepEqual(logged(error), entry(5));
  });

  it('logs that there was no code, whatever else was thrown', () => {
    for (const error of [new Error('DL1482'), 'DL1482', null, undefined, { code: ['DL1482'] }]) {
      assert.deepEqual(logged(error), entry('none'));
    }
  });
});
