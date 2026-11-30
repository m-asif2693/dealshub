import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isSecureSite } from "@/lib/auth/session-cookies";

/**
 * One Google sign-in attempt: `state` (CSRF), `nonce` (replay) and the PKCE verifier stay in an
 * httpOnly cookie on this site for ten minutes; Google only ever sees the challenge.
 */
export const GOOGLE_FLOW_COOKIE = "dh_google";
export const GOOGLE_FLOW_MAX_AGE_SECONDS = 600;

export interface GoogleFlow {
  state: string;
  nonce: string;
  verifier: string;
  next: string | null;
}

const random = () => randomBytes(32).toString("base64url");

export function newGoogleFlow(next: string | null): GoogleFlow & { challenge: string } {
  const verifier = random();
  return { state: random(), nonce: random(), verifier, next, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function serializeFlow(flow: GoogleFlow): string {
  return Buffer.from(JSON.stringify({ state: flow.state, nonce: flow.nonce, verifier: flow.verifier, next: flow.next })).toString("base64url");
}

export function parseFlow(raw: string | undefined): GoogleFlow | null {
  if (!raw || raw.length > 2000) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<GoogleFlow>;
    const ok = (item: unknown) => typeof item === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(item);
    if (!ok(value.state) || !ok(value.nonce) || !ok(value.verifier)) return null;
    return { state: value.state!, nonce: value.nonce!, verifier: value.verifier!, next: typeof value.next === "string" ? value.next : null };
  } catch {
    return null;
  }
}

export function sameState(expected: string, received: string | null): boolean {
  if (!received || received.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

export function flowCookieOptions() {
  return { httpOnly: true, secure: isSecureSite(), sameSite: "lax" as const, path: "/auth/google", maxAge: GOOGLE_FLOW_MAX_AGE_SECONDS };
}
