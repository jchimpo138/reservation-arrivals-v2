import { logger } from 'firebase-functions/v2';

/**
 * The only thing the functions log themselves. Leaves out the error's message, because it can name
 * the guest or their trip.
 */
export function logFailedSave(error: unknown): void {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  logger.error("Couldn't save the result of a submission", {
    code: typeof code === 'string' || typeof code === 'number' ? code : 'none',
  });
}
