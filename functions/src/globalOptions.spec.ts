import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as functions from './index';

describe('limits for every function', () => {
  it('never lets one run on more than 5 instances', () => {
    const limits = Object.entries(functions).map(([name, { __endpoint }]) => [
      name,
      __endpoint.maxInstances,
    ]);
    assert.ok(limits.length >= 10);
    assert.deepEqual(
      limits,
      limits.map(([name]) => [name, 5]),
    );
  });
});
