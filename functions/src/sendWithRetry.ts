import type { UpstreamPostResult } from './upstreamClient';

export const RETRY_PAUSE_MS = 1_000;

/** Whether the same request could still get through: no clear answer, or the service had a problem. */
function isWorthRetrying({ outcome, connectionRefused }: UpstreamPostResult): boolean {
  return outcome === 'uncertain_timeout' || connectionRefused === true;
}

/**
 * Sends once more if the first try got no clear answer. The first may have arrived all the same, so
 * the service can get the same details twice. It has no way to look that up, and a guest who sends
 * again by hand would do the same.
 */
export async function sendWithRetry(
  send: (attempt: number) => Promise<UpstreamPostResult>,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<UpstreamPostResult> {
  const first = await send(1);
  if (!isWorthRetrying(first)) {
    return first;
  }
  await pause(RETRY_PAUSE_MS);
  const second = await send(2);

  // A second try that was turned away unread says nothing about whether the first one arrived
  const wasTurnedAway = second.connectionRefused === true || second.httpStatus === 429;
  return first.outcome === 'uncertain_timeout' && wasTurnedAway ? first : second;
}
