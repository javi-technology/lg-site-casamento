import { setGlobalOptions } from 'firebase-functions/v2';
import { onRequest } from 'firebase-functions/v2/https';
import { handleHealth } from './health';

setGlobalOptions({ region: 'us-central1' });

export const health = onRequest(handleHealth);
