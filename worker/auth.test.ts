import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  SESSION_COOKIE_NAME,
  base64UrlEncode,
  clearGoogleJwksCache,
  createSessionToken,
  verifyGoogleIdToken,
  verifySessionToken,
} from './auth.ts';
import worker, { type Env } from './index.ts';

const encoder = new TextEncoder();
const TEST_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
const TEST_SESSION_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

async function generateRsaKeyPair(kid: string) {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const publicJwk = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey & {
    kid?: string;
    alg?: string;
    use?: string;
  };
  publicJwk.kid = kid;
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';
  return { keyPair, publicJwk };
}

async function signJwtRs256(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: CryptoKey,
): Promise<string> {
  const headerB64 = base64UrlEncode(encoder.encode(JSON.stringify(header)));
  const payloadB64 = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const signingInput = encoder.encode(`${headerB64}.${payloadB64}`);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, signingInput);
  return `${headerB64}.${payloadB64}.${base64UrlEncode(new Uint8Array(sig))}`;
}

interface MockUserRow {
  sub: string;
  name: string;
  email: string;
  picture: string | null;
  created_at: number;
  updated_at: number;
}

interface MockStateRow {
  user_sub: string;
  drafts_json: string;
  languages_json: string;
  custom_templates_json: string;
  registered_contests_json: string;
  active_contest_json: string | null;
  preferences_json: string;
  updated_at: number;
}

interface MockSubmissionRow {
  id: string;
  user_sub: string;
  problem_id: string;
  user_handle: string;
  language: string;
  verdict: string;
  time_ms: number;
  memory_mb: number;
  code: string;
  created_at: number;
  test_count: number;
  failed_test: number | null;
  compiler: string;
  mine: number;
}

function createMockDb() {
  const users = new Map<string, MockUserRow>();
  const userState = new Map<string, MockStateRow>();
  const submissions = new Map<string, MockSubmissionRow>();

  const db = {
    users,
    userState,
    submissions,
    prepare(sql: string) {
      let bound: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          bound = args;
          return stmt;
        },
        async first<T>() {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized === 'SELECT 1 AS ok') {
            return { ok: 1 } as T;
          }
          if (normalized.includes('FROM problems')) {
            return { cnt: 0 } as T;
          }
          if (normalized.startsWith('SELECT sub, name, email, picture FROM users WHERE sub = ?1')) {
            const row = users.get(String(bound[0]));
            return (row ?? null) as T | null;
          }
          if (normalized.includes('FROM user_state WHERE user_sub = ?1')) {
            const row = userState.get(String(bound[0]));
            return (row ?? null) as T | null;
          }
          return null;
        },
        async all<T>() {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized.includes('FROM submissions')) {
            let rows = Array.from(submissions.values());
            if (normalized.includes('user_sub = ?1')) {
              rows = rows.filter((r) => r.user_sub === String(bound[0]));
              if (normalized.includes('problem_id = ?2')) {
                rows = rows.filter((r) => r.problem_id === String(bound[1]));
              }
            } else if (normalized.includes('problem_id = ?1')) {
              rows = rows.filter((r) => r.problem_id === String(bound[0]));
            }
            rows.sort((a, b) => b.created_at - a.created_at);
            return { results: rows as unknown as T[] };
          }
          return { results: [] as T[] };
        },
        async run() {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized.startsWith('INSERT INTO users')) {
            const [sub, name, email, picture, createdAt, updatedAt] = bound;
            const existing = users.get(String(sub));
            users.set(String(sub), {
              sub: String(sub),
              name: String(name),
              email: String(email),
              picture: picture == null ? null : String(picture),
              created_at: existing?.created_at ?? Number(createdAt),
              updated_at: Number(updatedAt),
            });
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO user_state')) {
            const [
              userSub,
              draftsJson,
              languagesJson,
              customTemplatesJson,
              registeredContestsJson,
              activeContestJson,
              preferencesJson,
              updatedAt,
            ] = bound;
            userState.set(String(userSub), {
              user_sub: String(userSub),
              drafts_json: String(draftsJson),
              languages_json: String(languagesJson),
              custom_templates_json: String(customTemplatesJson),
              registered_contests_json: String(registeredContestsJson),
              active_contest_json: activeContestJson == null ? null : String(activeContestJson),
              preferences_json: String(preferencesJson),
              updated_at: Number(updatedAt),
            });
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO submissions')) {
            const [
              id,
              userSub,
              problemId,
              userHandle,
              language,
              verdict,
              timeMs,
              memoryMb,
              code,
              createdAt,
              testCount,
              failedTest,
              compiler,
            ] = bound;
            if (!submissions.has(String(id))) {
              submissions.set(String(id), {
                id: String(id),
                user_sub: String(userSub),
                problem_id: String(problemId),
                user_handle: String(userHandle),
                language: String(language),
                verdict: String(verdict),
                time_ms: Number(timeMs),
                memory_mb: Number(memoryMb),
                code: String(code),
                created_at: Number(createdAt),
                test_count: Number(testCount),
                failed_test: failedTest == null ? null : Number(failedTest),
                compiler: String(compiler),
                mine: 1,
              });
            }
            return { success: true };
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };

  return db;
}

function createEnv(db: ReturnType<typeof createMockDb>, overrides?: Partial<Env>): Env {
  return {
    DB: db as unknown as Env['DB'],
    ASSETS: undefined as unknown as Env['ASSETS'],
    VITE_GOOGLE_CLIENT_ID: TEST_CLIENT_ID,
    SESSION_SECRET: TEST_SESSION_SECRET,
    ...overrides,
  };
}

describe('verifyGoogleIdToken', () => {
  beforeEach(() => {
    clearGoogleJwksCache();
  });

  it('verifies a valid RS256 Google ID token and caches JWKS with key rotation refresh', async () => {
    const key1 = await generateRsaKeyPair('kid-1');
    const key2 = await generateRsaKeyPair('kid-2');

    let fetchCount = 0;
    let activeKeys = [key1.publicJwk];
    const mockFetcher = (async () => {
      fetchCount += 1;
      return new Response(JSON.stringify({ keys: activeKeys }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
      });
    }) as typeof fetch;

    const nowMs = 1_700_000_000_000;
    const nowSec = Math.floor(nowMs / 1000);

    const token1 = await signJwtRs256(
      { alg: 'RS256', kid: 'kid-1', typ: 'JWT' },
      {
        iss: 'https://accounts.google.com',
        aud: TEST_CLIENT_ID,
        sub: 'google-sub-1',
        email: 'alice@example.com',
        email_verified: true,
        name: 'Alice',
        picture: 'https://example.com/alice.png',
        iat: nowSec - 10,
        exp: nowSec + 3600,
      },
      key1.keyPair.privateKey,
    );

    const user1 = await verifyGoogleIdToken(token1, TEST_CLIENT_ID, {
      fetcher: mockFetcher,
      nowMs,
    });
    assert.deepEqual(user1, {
      sub: 'google-sub-1',
      name: 'Alice',
      email: 'alice@example.com',
      picture: 'https://example.com/alice.png',
    });
    assert.equal(fetchCount, 1);

    // Second call with same kid should use cache
    await verifyGoogleIdToken(token1, TEST_CLIENT_ID, {
      fetcher: mockFetcher,
      nowMs: nowMs + 60_000,
    });
    assert.equal(fetchCount, 1);

    // Rotate keys and verify token signed with kid-2 triggers JWKS refresh
    activeKeys = [key2.publicJwk];
    const token2 = await signJwtRs256(
      { alg: 'RS256', kid: 'kid-2', typ: 'JWT' },
      {
        iss: 'accounts.google.com',
        aud: TEST_CLIENT_ID,
        sub: 'google-sub-2',
        email: 'bob@example.com',
        email_verified: true,
        iat: nowSec,
        exp: nowSec + 3600,
      },
      key2.keyPair.privateKey,
    );

    const user2 = await verifyGoogleIdToken(token2, TEST_CLIENT_ID, {
      fetcher: mockFetcher,
      nowMs: nowMs + 60_000,
    });
    assert.equal(user2.sub, 'google-sub-2');
    assert.equal(user2.name, 'bob');
    assert.equal(fetchCount, 2);
  });

  it('rejects expired, future nbf, wrong aud, wrong iss, wrong alg, and tampered signature tokens', async () => {
    const key1 = await generateRsaKeyPair('kid-1');
    const mockFetcher = (async () =>
      new Response(JSON.stringify({ keys: [key1.publicJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=300' },
      })) as typeof fetch;

    const nowMs = 1_700_000_000_000;
    const nowSec = Math.floor(nowMs / 1000);
    const baseClaims = {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'google-sub-1',
      email: 'alice@example.com',
      email_verified: true,
      iat: nowSec - 60,
      exp: nowSec + 3600,
    };

    const expired = await signJwtRs256(
      { alg: 'RS256', kid: 'kid-1' },
      { ...baseClaims, exp: nowSec - 1 },
      key1.keyPair.privateKey,
    );
    await assert.rejects(() => verifyGoogleIdToken(expired, TEST_CLIENT_ID, { fetcher: mockFetcher, nowMs }));

    const futureNbf = await signJwtRs256(
      { alg: 'RS256', kid: 'kid-1' },
      { ...baseClaims, nbf: nowSec + 60 },
      key1.keyPair.privateKey,
    );
    await assert.rejects(() => verifyGoogleIdToken(futureNbf, TEST_CLIENT_ID, { fetcher: mockFetcher, nowMs }));

    const wrongAud = await signJwtRs256(
      { alg: 'RS256', kid: 'kid-1' },
      { ...baseClaims, aud: 'other-client-id.apps.googleusercontent.com' },
      key1.keyPair.privateKey,
    );
    await assert.rejects(() => verifyGoogleIdToken(wrongAud, TEST_CLIENT_ID, { fetcher: mockFetcher, nowMs }));

    const wrongIss = await signJwtRs256(
      { alg: 'RS256', kid: 'kid-1' },
      { ...baseClaims, iss: 'https://evil.example.com' },
      key1.keyPair.privateKey,
    );
    await assert.rejects(() => verifyGoogleIdToken(wrongIss, TEST_CLIENT_ID, { fetcher: mockFetcher, nowMs }));

    const wrongAlg = `${base64UrlEncode(encoder.encode(JSON.stringify({ alg: 'none', kid: 'kid-1' })))}.${base64UrlEncode(encoder.encode(JSON.stringify(baseClaims)))}.`;
    await assert.rejects(() => verifyGoogleIdToken(wrongAlg, TEST_CLIENT_ID, { fetcher: mockFetcher, nowMs }));

    const validToken = await signJwtRs256({ alg: 'RS256', kid: 'kid-1' }, baseClaims, key1.keyPair.privateKey);
    const [h, p, s] = validToken.split('.');
    const tamperedPayload = base64UrlEncode(encoder.encode(JSON.stringify({ ...baseClaims, sub: 'victim-sub-123' })));
    await assert.rejects(() =>
      verifyGoogleIdToken(`${h}.${tamperedPayload}.${s}`, TEST_CLIENT_ID, { fetcher: mockFetcher, nowMs }),
    );
  });
});

describe('session tokens', () => {
  it('signs and verifies HMAC-SHA256 tokens and rejects tampering or expiry', async () => {
    const nowSec = 1_700_000_000;
    const token = await createSessionToken('user-123', TEST_SESSION_SECRET, nowSec, 3600);

    const verified = await verifySessionToken(token, TEST_SESSION_SECRET, nowSec + 10);
    assert.deepEqual(verified, { sub: 'user-123', iat: nowSec, exp: nowSec + 3600 });

    // Expired
    assert.equal(await verifySessionToken(token, TEST_SESSION_SECRET, nowSec + 3600), null);
    // Wrong secret
    assert.equal(await verifySessionToken(token, 'wrong-secret', nowSec + 10), null);
    // Tampered payload
    const [, sig] = token.split('.');
    const forgedPayload = base64UrlEncode(
      encoder.encode(JSON.stringify({ sub: 'victim-sub-123', iat: nowSec, exp: nowSec + 3600 })),
    );
    assert.equal(await verifySessionToken(`${forgedPayload}.${sig}`, TEST_SESSION_SECRET, nowSec + 10), null);
  });
});

describe('worker API authorization & auth lifecycle', () => {
  beforeEach(() => {
    clearGoogleJwksCache();
  });

  it('rejects all unauthenticated and forged X-User-Id requests and leaves seeded D1 rows unchanged', async () => {
    const db = createMockDb();
    db.users.set('victim-sub-123', {
      sub: 'victim-sub-123',
      name: 'Victim User',
      email: 'victim@example.com',
      picture: null,
      created_at: 1000,
      updated_at: 1000,
    });
    db.userState.set('victim-sub-123', {
      user_sub: 'victim-sub-123',
      drafts_json: JSON.stringify({ p1: 'victim-secret-draft' }),
      languages_json: '{}',
      custom_templates_json: '{}',
      registered_contests_json: '[]',
      active_contest_json: null,
      preferences_json: '{}',
      updated_at: 1000,
    });
    db.submissions.set('sub-victim-1', {
      id: 'sub-victim-1',
      user_sub: 'victim-sub-123',
      problem_id: 'p1',
      user_handle: 'victim',
      language: 'C++20',
      verdict: 'Accepted',
      time_ms: 12,
      memory_mb: 4,
      code: 'int main(){return 0;} // secret',
      created_at: 1000,
      test_count: 5,
      failed_test: null,
      compiler: 'g++',
      mine: 1,
    });

    const env = createEnv(db);

    const getStateRes = await worker.fetch(
      new Request('https://fifo.local/api/state', {
        method: 'GET',
        headers: { 'X-User-Id': 'victim-sub-123' },
      }),
      env,
    );
    assert.equal(getStateRes.status, 401);

    const putStateRes = await worker.fetch(
      new Request('https://fifo.local/api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-User-Id': 'victim-sub-123' },
        body: JSON.stringify({ drafts: { p1: 'marker-overwritten' } }),
      }),
      env,
    );
    assert.equal(putStateRes.status, 401);

    const postSubRes = await worker.fetch(
      new Request('https://fifo.local/api/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-Id': 'victim-sub-123' },
        body: JSON.stringify({
          id: 'forged-sub-1',
          problemId: 'p1',
          user: 'victim',
          language: 'C++20',
          verdict: 'Accepted',
          timeMs: 1,
          memoryMb: 1,
          code: 'forged',
          createdAt: 2000,
          testCount: 1,
          compiler: 'g++',
        }),
      }),
      env,
    );
    assert.equal(postSubRes.status, 401);

    const syncRes = await worker.fetch(
      new Request('https://fifo.local/api/users/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sub: 'victim-sub-123', email: 'marker@example.com', name: 'marker-name' }),
      }),
      env,
    );
    assert.ok(syncRes.status === 401 || syncRes.status === 404);

    const getSubsMineRes = await worker.fetch(
      new Request('https://fifo.local/api/submissions?mine=1', {
        method: 'GET',
        headers: { 'X-User-Id': 'victim-sub-123' },
      }),
      env,
    );
    assert.equal(getSubsMineRes.status, 401);

    // Public GET /api/submissions without mine=1 must not leak private source code or set mine=true
    const getPublicSubsRes = await worker.fetch(
      new Request('https://fifo.local/api/submissions', { method: 'GET' }),
      env,
    );
    assert.equal(getPublicSubsRes.status, 200);
    const publicSubsBody = (await getPublicSubsRes.json()) as {
      submissions: Array<{ id: string; code: string; mine: boolean }>;
    };
    assert.equal(publicSubsBody.submissions.length, 1);
    assert.equal(publicSubsBody.submissions[0].code, '');
    assert.equal(publicSubsBody.submissions[0].mine, false);

    // Verify zero mutations on seeded rows
    assert.equal(db.users.get('victim-sub-123')?.email, 'victim@example.com');
    assert.equal(db.users.get('victim-sub-123')?.name, 'Victim User');
    assert.equal(db.userState.get('victim-sub-123')?.drafts_json, JSON.stringify({ p1: 'victim-secret-draft' }));
    assert.equal(db.submissions.size, 1);
    assert.equal(db.submissions.has('forged-sub-1'), false);
  });

  it('authenticates via /api/auth/google, issues HttpOnly Secure SameSite=Lax cookie, scopes API calls, and logs out', async () => {
    const db = createMockDb();
    db.submissions.set('sub-victim-1', {
      id: 'sub-victim-1',
      user_sub: 'victim-sub-123',
      problem_id: 'p1',
      user_handle: 'victim',
      language: 'C++20',
      verdict: 'Accepted',
      time_ms: 12,
      memory_mb: 4,
      code: 'victim-private-code',
      created_at: 1000,
      test_count: 5,
      failed_test: null,
      compiler: 'g++',
      mine: 1,
    });
    const env = createEnv(db);

    const key = await generateRsaKeyPair('kid-live');
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ keys: [key.publicJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=300' },
      })) as typeof fetch;

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const idToken = await signJwtRs256(
        { alg: 'RS256', kid: 'kid-live' },
        {
          iss: 'https://accounts.google.com',
          aud: TEST_CLIENT_ID,
          sub: 'alice-sub-999',
          email: 'alice@example.com',
          email_verified: true,
          name: 'Alice Dev',
          picture: 'https://example.com/a.jpg',
          iat: nowSec - 5,
          exp: nowSec + 3600,
        },
        key.keyPair.privateKey,
      );

      const authRes = await worker.fetch(
        new Request('https://fifo.local/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential: idToken }),
        }),
        env,
      );
      assert.equal(authRes.status, 200);
      const setCookie = authRes.headers.get('Set-Cookie') ?? '';
      assert.match(setCookie, new RegExp(`^${SESSION_COOKIE_NAME}=`));
      assert.match(setCookie, /Path=\/api/);
      assert.match(setCookie, /HttpOnly/);
      assert.match(setCookie, /Secure/);
      assert.match(setCookie, /SameSite=Lax/);

      const cookiePair = setCookie.split(';')[0];

      // GET /api/auth/me returns verified user profile
      const meRes = await worker.fetch(
        new Request('https://fifo.local/api/auth/me', {
          method: 'GET',
          headers: { Cookie: cookiePair },
        }),
        env,
      );
      assert.equal(meRes.status, 200);
      const meBody = (await meRes.json()) as { user: { sub: string; email: string } };
      assert.equal(meBody.user.sub, 'alice-sub-999');
      assert.equal(meBody.user.email, 'alice@example.com');

      // PUT /api/state scopes to cookie sub even if forged X-User-Id header is sent
      const putRes = await worker.fetch(
        new Request('https://fifo.local/api/state', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Cookie: cookiePair,
            'X-User-Id': 'victim-sub-123',
          },
          body: JSON.stringify({ drafts: { p1: 'alice-draft' } }),
        }),
        env,
      );
      assert.equal(putRes.status, 200);
      assert.equal(db.userState.has('victim-sub-123'), false);
      assert.equal(db.userState.get('alice-sub-999')?.drafts_json, JSON.stringify({ p1: 'alice-draft' }));

      // POST /api/submissions scopes to cookie sub
      const subRes = await worker.fetch(
        new Request('https://fifo.local/api/submissions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: cookiePair,
            'X-User-Id': 'victim-sub-123',
          },
          body: JSON.stringify({
            id: 'sub-alice-1',
            problemId: 'p1',
            user: 'alice',
            language: 'Python 3',
            verdict: 'Accepted',
            timeMs: 10,
            memoryMb: 2,
            code: 'print(42)',
            createdAt: 2000,
            testCount: 3,
            compiler: 'python3',
          }),
        }),
        env,
      );
      assert.equal(subRes.status, 201);
      assert.equal(db.submissions.get('sub-alice-1')?.user_sub, 'alice-sub-999');

      // GET /api/submissions?mine=1 returns only Alice's submissions
      const mineRes = await worker.fetch(
        new Request('https://fifo.local/api/submissions?mine=1', {
          method: 'GET',
          headers: { Cookie: cookiePair },
        }),
        env,
      );
      assert.equal(mineRes.status, 200);
      const mineBody = (await mineRes.json()) as { submissions: Array<{ id: string; code: string; mine: boolean }> };
      assert.equal(mineBody.submissions.length, 1);
      assert.equal(mineBody.submissions[0].id, 'sub-alice-1');
      assert.equal(mineBody.submissions[0].code, 'print(42)');
      assert.equal(mineBody.submissions[0].mine, true);

      // GET /api/submissions (all) shows Alice's code and redacts victim's code
      const allRes = await worker.fetch(
        new Request('https://fifo.local/api/submissions', {
          method: 'GET',
          headers: { Cookie: cookiePair },
        }),
        env,
      );
      assert.equal(allRes.status, 200);
      const allBody = (await allRes.json()) as { submissions: Array<{ id: string; code: string; mine: boolean }> };
      const aliceSub = allBody.submissions.find((s) => s.id === 'sub-alice-1');
      const victimSub = allBody.submissions.find((s) => s.id === 'sub-victim-1');
      assert.equal(aliceSub?.code, 'print(42)');
      assert.equal(aliceSub?.mine, true);
      assert.equal(victimSub?.code, '');
      assert.equal(victimSub?.mine, false);

      // POST /api/auth/logout clears cookie
      const logoutRes = await worker.fetch(
        new Request('https://fifo.local/api/auth/logout', { method: 'POST' }),
        env,
      );
      assert.equal(logoutRes.status, 200);
      const clearCookie = logoutRes.headers.get('Set-Cookie') ?? '';
      assert.match(clearCookie, new RegExp(`^${SESSION_COOKIE_NAME}=;`));
      assert.match(clearCookie, /Max-Age=0/);
      assert.match(clearCookie, /Path=\/api/);
      assert.match(clearCookie, /HttpOnly/);
      assert.match(clearCookie, /Secure/);
      assert.match(clearCookie, /SameSite=Lax/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('fails closed when SESSION_SECRET or VITE_GOOGLE_CLIENT_ID is missing', async () => {
    const db = createMockDb();
    const noSecretEnv = createEnv(db, { SESSION_SECRET: undefined });
    const noClientIdEnv = createEnv(db, { VITE_GOOGLE_CLIENT_ID: undefined });

    const authNoSecret = await worker.fetch(
      new Request('https://fifo.local/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: 'a.b.c' }),
      }),
      noSecretEnv,
    );
    assert.equal(authNoSecret.status, 503);

    const authNoClientId = await worker.fetch(
      new Request('https://fifo.local/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: 'a.b.c' }),
      }),
      noClientIdEnv,
    );
    assert.equal(authNoClientId.status, 503);

    const token = await createSessionToken('alice-sub-999', TEST_SESSION_SECRET);
    const stateNoSecret = await worker.fetch(
      new Request('https://fifo.local/api/state', {
        method: 'GET',
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
      }),
      noSecretEnv,
    );
    assert.equal(stateNoSecret.status, 401);
  });
});
