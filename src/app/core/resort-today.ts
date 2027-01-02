import { formatIsoDateInTimeZone, getUtcMinus12hToday } from '../../../shared/flight-info.schema';
import { RESORTS } from '../../../shared/resorts';

/**
 * The date at the resort, which is the one that counts for a flight landing there. The guest's own
 * device can be a day ahead or behind. For an unknown resort, the earliest date the server accepts.
 */
export function getResortToday(resortName: string | undefined, nowMs: number): string {
  const now = new Date(nowMs);
  const timeZone = RESORTS.find(({ name }) => name === resortName)?.timeZone;
  return timeZone ? formatIsoDateInTimeZone(timeZone, now) : getUtcMinus12hToday(now);
}
