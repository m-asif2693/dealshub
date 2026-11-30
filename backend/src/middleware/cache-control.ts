import type { RequestHandler } from 'express';

/**
 * Sets a public Cache-Control header for anonymous, non-personalised GET responses
 * (e.g. reference data such as the location directory).
 */
export function publicCache(maxAgeSeconds: number, staleWhileRevalidateSeconds = maxAgeSeconds * 5): RequestHandler {
  const value = `public, max-age=${maxAgeSeconds}, stale-while-revalidate=${staleWhileRevalidateSeconds}`;
  return (_req, res, next) => {
    res.set('Cache-Control', value);
    next();
  };
}

/** Marks a response as not cacheable anywhere (personal or sensitive data). */
export const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};
