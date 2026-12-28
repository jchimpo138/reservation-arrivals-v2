import { onCall } from 'firebase-functions/v2/https';
import type { GetResortsResponse } from '../../shared/flight-info.schema';
import { readAccessibleResorts } from './accessibleResorts';

/** Lists the resorts whose arrivals the caller may open. */
export const getResorts = onCall(async (request): Promise<GetResortsResponse> => {
  const resorts = await readAccessibleResorts(request);
  return { resorts: resorts.map(({ id, name }) => ({ id, name })) };
});
