import pino from 'pino';
import { env } from './env';

/**
 * Structured JSON logger. Pretty-printed in development only.
 * Secrets and credentials are redacted before they are written anywhere.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: 'dealshub-api' },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-internal-api-key"]',
      'res.headers["set-cookie"]',
      '*.password',
      '*.passwordHash',
      '*.accessToken',
      '*.refreshToken',
      '*.token',
    ],
    censor: '[REDACTED]',
  },
  ...(env.NODE_ENV === 'development'
    ? {
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname' },
        },
      }
    : {}),
});

export function createLogger(service: string) {
  return logger.child({ service });
}
