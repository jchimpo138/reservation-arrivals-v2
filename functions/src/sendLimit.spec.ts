import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_SENDS_PER_HOUR } from '../../shared/flight-info.schema';
import { checkSendLimit } from './sendLimit';

const NOW_MS = Date.UTC(2026, 11, 30, 12);
const MINUTE_MS = 60_000;
const minutesAgo = (minutes: number) => NOW_MS - minutes * MINUTE_MS;

describe('checkSendLimit', () => {
  it('counts the first send of a trip that has never sent anything', () => {
    assert.deepEqual(checkSendLimit(undefined, NOW_MS), { allowed: true, recentSendsMs: [NOW_MS] });
  });

  it('allows the last send within the limit, and refuses the next until the oldest is an hour old', () => {
    let sendsMs: number[] = [];
    for (let minute = MAX_SENDS_PER_HOUR; minute > 0; minute -= 1) {
      const check = checkSendLimit(sendsMs, minutesAgo(minute));
      assert.ok(check.allowed);
      sendsMs = check.recentSendsMs;
    }
    assert.equal(sendsMs.length, MAX_SENDS_PER_HOUR);

    const retryAtMs = minutesAgo(MAX_SENDS_PER_HOUR) + 60 * MINUTE_MS;
    assert.deepEqual(checkSendLimit(sendsMs, NOW_MS), { allowed: false, retryAtMs });
    assert.equal(checkSendLimit(sendsMs, retryAtMs - 1).allowed, false);

    // Only one place comes free at a time, and what is over an hour old is no longer kept
    const next = checkSendLimit(sendsMs, retryAtMs);
    assert.ok(next.allowed);
    assert.deepEqual(next.recentSendsMs, [...sendsMs.slice(1), retryAtMs]);
    assert.equal(checkSendLimit(next.recentSendsMs, retryAtMs).allowed, false);
  });
});
