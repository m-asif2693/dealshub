import { env } from '../../config/env';
import { AppError, ErrorCodes } from '../../utils/app-error';
import { withTimeout } from '../../utils/with-timeout';

/**
 * Google sign-in (OpenID Connect, authorisation code flow with PKCE). The web app keeps `state`,
 * `nonce` and the PKCE verifier in an httpOnly cookie; the API holds the client secret and talks to
 * Google directly. Because the ID token arrives straight from Google's token endpoint over TLS, its
 * claims are checked (issuer, audience, expiry, nonce, verified email) without fetching signing
 * keys (OpenID Connect Core 3.1.3.7).
 */
export const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

export interface GoogleIdentity {
  subject: string;
  email: string;
  name: string | null;
}

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function googleConfig(): GoogleConfig | null {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) return null;
  return { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, redirectUri: env.GOOGLE_REDIRECT_URI };
}

function notConfigured(): AppError {
  return new AppError(503, ErrorCodes.SERVICE_UNAVAILABLE, 'Google sign-in is not available');
}

function rejected(reason: string): AppError {
  return AppError.unauthorized(`Google sign-in failed: ${reason}`, ErrorCodes.INVALID_CREDENTIALS);
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) throw rejected('the identity token is malformed');
  try {
    const payload: unknown = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!payload || typeof payload !== 'object') throw new Error('not an object');
    return payload as Record<string, unknown>;
  } catch {
    throw rejected('the identity token is malformed');
  }
}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class GoogleClient {
  constructor(
    private readonly config: () => GoogleConfig | null = googleConfig,
    private readonly fetcher: FetchLike = (url, init) => fetch(url, init),
    private readonly clock: () => Date = () => new Date(),
  ) {}

  get enabled(): boolean {
    return this.config() !== null;
  }

  authorizationUrl(input: { state: string; codeChallenge: string; nonce: string }): string {
    const config = this.config();
    if (!config) throw notConfigured();
    const url = new URL(GOOGLE_AUTHORIZE_URL);
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state: input.state,
      nonce: input.nonce,
      code_challenge: input.codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return url.toString();
  }

  /** Exchanges the authorisation code and returns the verified Google identity. */
  async identify(input: { code: string; codeVerifier: string; nonce: string }): Promise<GoogleIdentity> {
    const config = this.config();
    if (!config) throw notConfigured();
    let response: Awaited<ReturnType<FetchLike>>;
    try {
      response = await withTimeout(
        this.fetcher(GOOGLE_TOKEN_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
          body: new URLSearchParams({
            code: input.code,
            code_verifier: input.codeVerifier,
            client_id: config.clientId,
            client_secret: config.clientSecret,
            redirect_uri: config.redirectUri,
            grant_type: 'authorization_code',
          }).toString(),
        }),
        10_000,
        'Google token request',
      );
    } catch {
      throw new AppError(502, ErrorCodes.SERVICE_UNAVAILABLE, 'Google could not be reached. Please try again.');
    }
    if (!response.ok) throw rejected('Google did not accept the sign-in (it may have expired)');
    const body = (await response.json().catch(() => null)) as { id_token?: unknown } | null;
    if (!body || typeof body.id_token !== 'string') throw rejected('Google sent no identity token');

    const claims = decodeJwtPayload(body.id_token);
    const nowSeconds = Math.floor(this.clock().getTime() / 1000);
    const audience = claims.aud;
    if (typeof claims.iss !== 'string' || !GOOGLE_ISSUERS.has(claims.iss)) throw rejected('unexpected issuer');
    if (audience !== config.clientId && !(Array.isArray(audience) && audience.includes(config.clientId))) throw rejected('unexpected audience');
    if (typeof claims.exp !== 'number' || claims.exp <= nowSeconds - 60) throw rejected('the identity token has expired');
    if (claims.nonce !== input.nonce) throw rejected('the sign-in request does not match');
    if (typeof claims.sub !== 'string' || claims.sub.length === 0) throw rejected('no account id');
    if (typeof claims.email !== 'string' || claims.email_verified !== true) throw rejected('the Google account has no verified email address');
    return {
      subject: claims.sub,
      email: claims.email.trim().toLowerCase(),
      name: typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim().slice(0, 100) : null,
    };
  }
}

let client: GoogleClient | null = null;

export function getGoogleClient(): GoogleClient {
  client ??= new GoogleClient();
  return client;
}

/** Test hook. */
export function setGoogleClient(replacement: GoogleClient | null): void {
  client = replacement;
}
