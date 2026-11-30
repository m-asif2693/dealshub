import type { Request, Response } from 'express';
import { env } from '../../config/env';
import { sendSuccess } from '../../utils/api-response';
import { getReadiness } from './health.service';

export const healthController = {
  /** Liveness: the process is up and the event loop responds. Never touches dependencies. */
  live(_req: Request, res: Response): void {
    sendSuccess(res, {
      status: 'ok',
      version: env.APP_VERSION,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  },

  /** Readiness: 200 while MongoDB is reachable, 503 otherwise. Used by load balancers. */
  async ready(_req: Request, res: Response): Promise<void> {
    const report = await getReadiness();
    sendSuccess(res, report, { statusCode: report.status === 'unavailable' ? 503 : 200 });
  },
};
