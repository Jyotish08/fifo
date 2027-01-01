export const SESSION_COOKIE_NAME = 'fifo_session';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

const VALID_GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const DEFAULT_JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
const MIN_JWKS_CACHE_TTL_MS = 60 * 1000;
const MAX_JWKS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface AuthEnv {
  SESSION_SECRET?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
}

export interface VerifiedGoogleUser {
  sub: string;
  name: string;
  email: string;
  picture?: string;
}

export interface SessionPayload {
  sub: string;
  iat: number;
  exp: number;
}

export class GoogleTokenVerificationError extends Error {
  readonly status: number;

  constructor(message: string, status = 401) {
    super(message);
    this.name = 'GoogleTokenVerificationError';
    this.status = status;
  }
}

interface JwksCacheEntry {
  keys: Map<string, JsonWebKey>;
  expiresAt: number;
}

let jwksCache: JwksCacheEntry | null = null;

export function clearGoogleJwksCache(): void {
  jwksCache = null;
}

function toArrayBufferView(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return copy;
}

export function base64UrlEncode(input: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < input.length; i++) {
    binary += String.fromCharCode(input[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new Error('Invalid base64url encoding');
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return DEFAULT_JWKS_CACHE_TTL_MS;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return DEFAULT_JWKS_CACHE_TTL_MS;
  const seconds = Number.parseInt(match[1], 10);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_JWKS_CACHE_TTL_MS;
  return Math.min(MAX_JWKS_CACHE_TTL_MS, Math.max(MIN_JWKS_CACHE_TTL_MS, seconds * 1000));
}

async function fetchGoogleJwks(
  jwksUrl: string,
  fetcher: typeof fetch,
  nowMs: number,
): Promise<Map<string, JsonWebKey>> {
  let res: Response;
  try {
    res = await fetcher(jwksUrl, { method: 'GET' });
  } catch {
    throw new GoogleTokenVerificationError('Unable to reach Google JWKS endpoint', 503);
  }
  if (!res.ok) {
    throw new GoogleTokenVerificationError(`Failed to fetch Google JWKS (${res.status})`, 503);
  }

  let data: { keys?: Array<JsonWebKey & { kid?: string }> };
  try {
    data = (await res.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  } catch {
    throw new GoogleTokenVerificationError('Invalid Google JWKS response', 503);
  }

  const keys = new Map<string, JsonWebKey>();
  for (const key of data.keys ?? []) {
    if (key && typeof key.kid === 'string' && key.kid.length > 0 && key.kty === 'RSA') {
      keys.set(key.kid, key);
    }
  }
  if (keys.size === 0) {
    throw new GoogleTokenVerificationError('Google JWKS returned no RSA keys', 503);
  }

  const ttlMs = parseMaxAgeMs(res.headers.get('Cache-Control'));
  jwksCache = { keys, expiresAt: nowMs + ttlMs };
  return keys;
}

async function getGoogleJwkByKid(
  kid: string,
  jwksUrl: string,
  fetcher: typeof fetch,
  nowMs: number,
): Promise<JsonWebKey | null> {
  if (jwksCache && nowMs < jwksCache.expiresAt) {
    const cached = jwksCache.keys.get(kid);
    if (cached) return cached;
  }
  // Cache miss, expired, or unknown kid (key rotation) -> refresh from Google JWKS
  const refreshed = await fetchGoogleJwks(jwksUrl, fetcher, nowMs);
  return refreshed.get(kid) ?? null;
}

export async function verifyGoogleIdToken(
  credential: string,
  expectedAudience: string,
  options?: {
    jwksUrl?: string;
    fetcher?: typeof fetch;
    nowMs?: number;
  },
): Promise<VerifiedGoogleUser> {
  if (typeof credential !== 'string' || credential.length === 0 || credential.length > 16_384) {
    throw new GoogleTokenVerificationError('Invalid Google credential');
  }
  if (!expectedAudience) {
    throw new GoogleTokenVerificationError('Google authentication is not configured', 503);
  }

  const parts = credential.split('.');
  if (parts.length !== 3) {
    throw new GoogleTokenVerificationError('Malformed Google ID token');
  }
  const [headerB64, payloadB64, signatureB64] = parts;

  let header: { alg?: unknown; kid?: unknown };
  let payload: Record<string, unknown>;
  let signatureBytes: Uint8Array<ArrayBuffer>;
  try {
    header = JSON.parse(textDecoder.decode(base64UrlDecode(headerB64))) as { alg?: unknown; kid?: unknown };
    payload = JSON.parse(textDecoder.decode(base64UrlDecode(payloadB64))) as Record<string, unknown>;
    signatureBytes = base64UrlDecode(signatureB64);
  } catch {
    throw new GoogleTokenVerificationError('Malformed Google ID token encoding');
  }

  if (header.alg !== 'RS256') {
    throw new GoogleTokenVerificationError('Unsupported Google ID token algorithm');
  }
  if (typeof header.kid !== 'string' || header.kid.trim().length === 0) {
    throw new GoogleTokenVerificationError('Missing Google ID token key ID');
  }

  const nowMs = options?.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const jwksUrl = options?.jwksUrl ?? GOOGLE_JWKS_URL;
  const fetcher = options?.fetcher ?? fetch;

  const jwk = await getGoogleJwkByKid(header.kid, jwksUrl, fetcher, nowMs);
  if (!jwk) {
    throw new GoogleTokenVerificationError('Unknown Google signing key');
  }

  let cryptoKey: CryptoKey;
  try {
    cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
  } catch {
    throw new GoogleTokenVerificationError('Invalid Google signing key', 503);
  }

  const signingInput = toArrayBufferView(textEncoder.encode(`${headerB64}.${payloadB64}`));
  const validSignature = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signatureBytes,
    signingInput,
  );
  if (!validSignature) {
    throw new GoogleTokenVerificationError('Invalid Google ID token signature');
  }

  const iss = typeof payload.iss === 'string' ? payload.iss : '';
  if (!VALID_GOOGLE_ISSUERS.has(iss)) {
    throw new GoogleTokenVerificationError('Invalid Google ID token issuer');
  }

  const aud = payload.aud;
  if (aud !== expectedAudience) {
    throw new GoogleTokenVerificationError('Invalid Google ID token audience');
  }

  const exp = payload.exp;
  if (typeof exp !== 'number' || !Number.isFinite(exp) || nowSec >= exp) {
    throw new GoogleTokenVerificationError('Google ID token has expired');
  }

  if (payload.nbf !== undefined) {
    const nbf = payload.nbf;
    if (typeof nbf !== 'number' || !Number.isFinite(nbf) || nowSec < nbf) {
      throw new GoogleTokenVerificationError('Google ID token is not yet valid');
    }
  }

  if (payload.email_verified === false) {
    throw new GoogleTokenVerificationError('Google email address is not verified');
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim() : '';
  if (!sub || sub.length > 160 || !email || email.length > 254) {
    throw new GoogleTokenVerificationError('Google ID token missing required user claims');
  }

  const rawName = typeof payload.name === 'string' ? payload.name.trim() : '';
  const name = (rawName || email.split('@')[0] || 'user').slice(0, 120);
  const rawPicture = typeof payload.picture === 'string' ? payload.picture.trim() : '';
  const picture = rawPicture ? rawPicture.slice(0, 1024) : undefined;

  return {
    sub,
    name,
    email,
    ...(picture ? { picture } : {}),
  };
}

async function importHmacKey(secret: string, usages: KeyUsage[]): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    toArrayBufferView(textEncoder.encode(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    usages,
  );
}

export async function createSessionToken(
  sub: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
  ttlSeconds = SESSION_TTL_SECONDS,
): Promise<string> {
  if (!secret) {
    throw new Error('SESSION_SECRET is required to sign session tokens');
  }
  const payload: SessionPayload = {
    sub,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const payloadB64 = base64UrlEncode(textEncoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret, ['sign']);
  const sigBuffer = await crypto.subtle.sign(
    'HMAC',
    key,
    toArrayBufferView(textEncoder.encode(payloadB64)),
  );
  const sigB64 = base64UrlEncode(new Uint8Array(sigBuffer));
  return `${payloadB64}.${sigB64}`;
}

export async function verifySessionToken(
  token: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<SessionPayload | null> {
  if (!token || !secret) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) return null;

  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  let sigBytes: Uint8Array<ArrayBuffer>;
  try {
    sigBytes = base64UrlDecode(sigB64);
  } catch {
    return null;
  }

  let valid: boolean;
  try {
    const key = await importHmacKey(secret, ['verify']);
    valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      toArrayBufferView(textEncoder.encode(payloadB64)),
    );
  } catch {
    return null;
  }
  if (!valid) return null;

  let payload: Partial<SessionPayload>;
  try {
    payload = JSON.parse(textDecoder.decode(base64UrlDecode(payloadB64))) as Partial<SessionPayload>;
  } catch {
    return null;
  }

  if (
    typeof payload.sub !== 'string' ||
    payload.sub.length === 0 ||
    payload.sub.length > 160 ||
    typeof payload.iat !== 'number' ||
    !Number.isFinite(payload.iat) ||
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp) ||
    nowSec >= payload.exp
  ) {
    return null;
  }

  return {
    sub: payload.sub,
    iat: payload.iat,
    exp: payload.exp,
  };
}

export function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    const value = part.slice(eqIdx + 1).trim();
    if (name) {
      cookies[name] = value;
    }
  }
  return cookies;
}

export function buildSessionCookie(token: string, maxAgeSeconds = SESSION_TTL_SECONDS): string {
  return `${SESSION_COOKIE_NAME}=${token}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function buildClearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export async function requireSessionSub(request: Request, env: AuthEnv): Promise<string | null> {
  const secret = env.SESSION_SECRET?.trim();
  if (!secret) return null;
  const cookies = parseCookieHeader(request.headers.get('Cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;
  const session = await verifySessionToken(token, secret);
  return session?.sub ?? null;
}
