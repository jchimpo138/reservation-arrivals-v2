import { setGlobalOptions } from 'firebase-functions/v2';

/** Keeps a flood of requests from running up the bill. An instance handles up to 80 at a time. */
setGlobalOptions({ maxInstances: 5 });
