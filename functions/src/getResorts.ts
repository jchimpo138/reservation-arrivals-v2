import { onCall } from 'firebase-functions/v2/https';
import type { GetResortsResponse } from '../../shared/flight-info.schema';
import { readAccess } from './accessibleResorts';
import { SITE_ORIGINS } from './siteOrigins';
import { wakeable } from './wakeable';

/** Tells the website which pages the caller may open. Every other function checks that again. */
export const getResorts = onCall(
  { cors: SITE_ORIGINS },
  wakeable(async (request): Promise<GetResortsResponse> => {
    const { role, resorts } = await readAccess(request);
    return { role, resorts: resorts.map(({ id, name }) => ({ id, name })) };
  }),
);
