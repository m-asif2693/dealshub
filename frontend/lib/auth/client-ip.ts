import { isIP } from "node:net";

/**
 * The visitor's IP address from X-Forwarded-For.
 *
 * Next.js fills X-Forwarded-For with the socket address when the request has none, and each
 * trusted reverse proxy (e.g. the AWS load balancer) appends the address it saw. The visitor is
 * therefore the entry `hops` positions from the right (the right-most one when hops is 0 or 1).
 * Entries further left were written by the client itself and are never trusted.
 */
export function clientIpFromForwardedFor(forwardedFor: string | null | undefined, hops: number): string | null {
  if (!forwardedFor) return null;
  const entries = forwardedFor
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  const candidate = entries[entries.length - Math.max(hops, 1)];
  if (!candidate) return null;
  const withoutZone = candidate.replace(/^\[|\]$/g, "");
  return isIP(withoutZone) ? withoutZone : null;
}

/** Headers our server adds when it calls the API on a visitor's behalf. */
export function visitorHeaders(requestHeaders: Headers, hops: number): Record<string, string> {
  const headers: Record<string, string> = {};
  const ip = clientIpFromForwardedFor(requestHeaders.get("x-forwarded-for"), hops);
  if (ip) headers["x-dealshub-client-ip"] = ip;
  const userAgent = requestHeaders.get("user-agent");
  if (userAgent) headers["user-agent"] = userAgent.slice(0, 256);
  return headers;
}
