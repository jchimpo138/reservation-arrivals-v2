import { logger } from 'firebase-functions/v2';

/**
 * Logs only the error's code and leaves out its message, because that can name the guest or their
 * trip.
 */
export function logFailedSave(error: unknown): void {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  logger.error("Couldn't save the result of a submission", {
    code: typeof code === 'string' || typeof code === 'number' ? code : 'none',
  });
}
