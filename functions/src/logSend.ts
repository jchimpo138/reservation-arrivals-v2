import { logger } from 'firebase-functions/v2';
import type { UpstreamPostOutcome, UpstreamPostResult } from './upstreamClient';

/** An error means that no flight gets through until someone fixes the service's token or address. */
const LEVELS = {
  submitted: 'info',
  upstream_auth_error: 'error',
  upstream_error: 'warn',
  uncertain_timeout: 'warn',
} as const satisfies Record<UpstreamPostOutcome, 'info' | 'warn' | 'error'>;

/**
 * Logs how one try to send a flight went, so that an outage of the reservation service shows up and
 * can trigger an alert. Leaves out everything about the guest, their trip and their flight.
 */
export async function logSend(
  attempt: number,
  send: () => Promise<UpstreamPostResult>,
): Promise<UpstreamPostResult> {
  const startedMs = Date.now();
  const result = await send();
  const { outcome, httpStatus } = result;
  logger[LEVELS[outcome]]('Tried to send flight details', {
    outcome,
    httpStatus,
    attempt,
    durationMs: Date.now() - startedMs,
  });
  return result;
}
