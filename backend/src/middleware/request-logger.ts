import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { logger } from '../config/logger';

const INCOMING_REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Per-request structured logging with a request id.
 * A well-formed incoming `X-Request-Id` (e.g. from a load balancer) is reused; otherwise a
 * UUID is generated. The id is echoed back in the `X-Request-Id` response header and in
 * error bodies so users and support can correlate failures with logs.
 * Query strings are not logged because they may contain postal codes.
 */
export const requestLogger = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const incoming = req.headers['x-request-id'];
    const id = typeof incoming === 'string' && INCOMING_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
  customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : 'info'),
  autoLogging: {
    ignore: (req) => (req.url ?? '').startsWith('/health'),
  },
  serializers: {
    req: (req: { id: unknown; method: string; url: string }) => ({
      id: req.id,
      method: req.method,
      path: req.url.split('?')[0],
    }),
    res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
  },
});
