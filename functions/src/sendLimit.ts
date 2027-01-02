import { MAX_SENDS_PER_HOUR } from '../../shared/flight-info.schema';

const HOUR_MS = 60 * 60 * 1000;

export type SendLimitCheck =
  | { readonly allowed: true; readonly recentSendsMs: number[] }
  | { readonly allowed: false; readonly retryAtMs: number };

/**
 * Stops one trip from flooding the reservation service. Counts any 60 minutes in a row, so nobody can
 * send twice as much around the turn of an hour. `recentSendsMs` includes the new attempt.
 */
export function checkSendLimit(
  earlierSendsMs: readonly number[] | undefined,
  nowMs: number,
): SendLimitCheck {
  const recentSendsMs = (earlierSendsMs ?? []).filter((sentMs) => sentMs > nowMs - HOUR_MS);
  return recentSendsMs.length < MAX_SENDS_PER_HOUR
    ? { allowed: true, recentSendsMs: [...recentSendsMs, nowMs] }
    : { allowed: false, retryAtMs: Math.min(...recentSendsMs) + HOUR_MS };
}
