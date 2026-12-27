import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { setGlobalOptions } from 'firebase-functions/v2';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { handleHealth } from './health';
import { FirestoreRateLimiter, FirestoreRsvpRepository } from './rsvp/firestore-store';
import { randomToken } from './rsvp/hash';
import { handleRsvp, type SafeLog } from './rsvp/http';
import { purgeRsvpData } from './rsvp/purge';
import { PURGE_SCHEDULE } from './rsvp/schedule';

setGlobalOptions({ region: 'us-central1' });

/** Limite de envios por IP: 20 por hora (famílias costumam dividir a mesma rede). */
const RATE_LIMIT = { max: 20, windowMs: 60 * 60 * 1000 };

function db(): Firestore {
  if (getApps().length === 0) {
    initializeApp();
  }
  return getFirestore();
}

const safeLog: SafeLog = {
  info: (event, fields) => {
    logger.info(event, fields);
  },
  error: (event, fields) => {
    logger.error(event, fields);
  },
};

export const health = onRequest(handleHealth);

export const rsvp = onRequest({ maxInstances: 5 }, (req, res) =>
  handleRsvp(req, res, {
    repo: new FirestoreRsvpRepository(db()),
    limiter: new FirestoreRateLimiter(db(), RATE_LIMIT),
    now: () => new Date(),
    newToken: randomToken,
    log: safeLog,
  }),
);

export const purgeRsvp = onSchedule(PURGE_SCHEDULE, async () => {
  const result = await purgeRsvpData(db(), new Date());
  logger.info('rsvp.purge', { due: result.due, deleted: result.deleted });
});
