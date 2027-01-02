import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CallableRequest } from 'firebase-functions/v2/https';
import * as functions from './index';
import { wakeable } from './wakeable';

const requestWith = (data: unknown) => ({ data }) as CallableRequest;

describe('waking up functions', () => {
  it('answers a wake-up without running anything, even next to real data', async () => {
    let runs = 0;
    const handler = wakeable(async () => ++runs);
    assert.equal(await handler(requestWith({ wakeUp: true })), null);
    assert.equal(await handler(requestWith({ wakeUp: true, legID: '904218' })), null);
    assert.equal(runs, 0);
  });

  it('runs the function for anything else', async () => {
    const handler = wakeable(async ({ data }) => ({ got: data as unknown }));
    for (const data of [undefined, null, 'wakeUp', {}, { wakeUp: false }, { wakeUp: 'true' }]) {
      assert.deepEqual(await handler(requestWith(data)), { got: data });
    }
  });

  it('works for every function that the website wakes, without signing in', async () => {
    const { redeemMagicLink, refreshDemoGuests, ...woken } = functions;
    assert.equal(Object.keys(woken).length, 10);
    for (const [name, { run }] of Object.entries(woken)) {
      assert.equal(await run(requestWith({ wakeUp: true })), null, name);
    }
  });
});
