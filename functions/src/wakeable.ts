import type { CallableRequest } from 'firebase-functions/v2/https';

type Handler<Response> = (request: CallableRequest) => Promise<Response>;

/**
 * Lets the website start a function before it is needed, as one that nobody uses goes to sleep and
 * takes seconds to start. The answer to a wake-up is empty and comes before any of the function's own
 * code, sign-in check included, so a wake-up can't read, change or send anything.
 */
export function wakeable<Response>(handler: Handler<Response>): Handler<Response | null> {
  return async (request) => (isWakeUp(request.data) ? null : handler(request));
}

function isWakeUp(data: unknown): boolean {
  return (data as { wakeUp?: unknown } | null | undefined)?.wakeUp === true;
}
