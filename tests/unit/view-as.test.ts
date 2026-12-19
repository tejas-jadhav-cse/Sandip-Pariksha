import {createHash} from 'node:crypto';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {NextRequest} from 'next/server';
import {
  type ViewAsAdmin,
  type ViewAsTarget,
  isViewAsClosedPath,
  viewAsDecision,
  viewAsRefusal,
} from '../../lib/auth/view-as-policy';
import {isViewAsRefusal, VIEW_AS_REFUSAL_MARKER} from '../../lib/auth/view-as-refusal';
import {
  SESSION_COOKIE,
  VIEW_AS_BLOCKED_PATH,
  VIEW_AS_COOKIE,
  VIEW_AS_EXIT_PATH,
  VIEW_AS_TTL_SECONDS,
  type ViewAsClaims,
  isViewAsStamp,
  readCookie,
  readViewAsToken,
  sessionIdFor,
  signViewAsToken,
  verifyViewAsToken,
  viewAsStamp,
  withoutCookie,
} from '../../lib/auth/view-as-token';
import {SESSION_COOKIE as SESSION_MODULE_COOKIE} from '../../lib/auth/cookie-names';
import {middleware} from '../../middleware';

/**
 * View as (spec §6, §12.4) is a security boundary: a super admin sees a
 * student's or teacher's pages and must not be able to change anything as
 * them. These tests hold the three pieces that boundary is made of — the
 * signed ticket, who may be looked at, and which requests may run — and the
 * middleware that puts them together.
 */

const SECRET = 'view-as-test-secret-long-enough-for-the-env-check';
const NOW_S = 1_800_000_000;
const NOW = NOW_S * 1000;

function claims(over: Partial<ViewAsClaims> = {}): ViewAsClaims {
  return {
    adminId: 'admin-1',
    sessionId: 'a'.repeat(64),
    targetId: 'student-1',
    startedAt: NOW_S,
    expiresAt: NOW_S + VIEW_AS_TTL_SECONDS,
    ...over,
  };
}

/** Flips one character in the middle of a string. */
function flip(text: string, at: number): string {
  const char = text[at] === 'A' ? 'B' : 'A';
  return text.slice(0, at) + char + text.slice(at + 1);
}

// ---------------------------------------------------------------------------
// The ticket
// ---------------------------------------------------------------------------

describe('view-as ticket', () => {
  it('round-trips its claims', async () => {
    const token = await signViewAsToken(SECRET, claims());
    expect(await verifyViewAsToken(SECRET, token, NOW)).toEqual({ok: true, claims: claims()});
  });

  it('expires at expiresAt, not a second later', async () => {
    const token = await signViewAsToken(SECRET, claims());
    const lastMoment = (NOW_S + VIEW_AS_TTL_SECONDS) * 1000 - 1;
    expect((await verifyViewAsToken(SECRET, token, lastMoment)).ok).toBe(true);
    expect(await verifyViewAsToken(SECRET, token, lastMoment + 1)).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('can still be read after it expires, for the audit row only', async () => {
    const token = await signViewAsToken(SECRET, claims());
    const later = (NOW_S + VIEW_AS_TTL_SECONDS + 600) * 1000;
    expect((await verifyViewAsToken(SECRET, token, later)).ok).toBe(false);
    expect(await readViewAsToken(SECRET, token)).toEqual({ok: true, claims: claims()});
  });

  it('is refused under another secret', async () => {
    const token = await signViewAsToken(SECRET, claims());
    expect(await verifyViewAsToken(`${SECRET}x`, token, NOW)).toEqual({ok: false, reason: 'bad'});
  });

  it('is refused when its claims are changed', async () => {
    const token = await signViewAsToken(SECRET, claims());
    const [version, payload, signature] = token.split('.') as [string, string, string];

    // Someone swapping in another person to look at.
    const forged = Buffer.from(JSON.stringify(claims({targetId: 'faculty-9'})), 'utf8').toString(
      'base64url',
    );
    expect(await verifyViewAsToken(SECRET, `${version}.${forged}.${signature}`, NOW)).toEqual({
      ok: false,
      reason: 'bad',
    });

    // One character anywhere in the payload.
    const tampered = `${version}.${flip(payload, 10)}.${signature}`;
    expect((await verifyViewAsToken(SECRET, tampered, NOW)).ok).toBe(false);
  });

  it('is refused when its signature is changed', async () => {
    const token = await signViewAsToken(SECRET, claims());
    const [version, payload, signature] = token.split('.') as [string, string, string];
    expect(
      await verifyViewAsToken(SECRET, `${version}.${payload}.${flip(signature, 5)}`, NOW),
    ).toEqual({ok: false, reason: 'bad'});
  });

  it('refuses garbage as malformed', async () => {
    for (const token of ['', 'v1', 'v1.abc', 'v2.abc.def', 'v1..', 'v1.abc.%%%', 'v1.a.b.c']) {
      expect(await verifyViewAsToken(SECRET, token, NOW)).toEqual({
        ok: false,
        reason: 'malformed',
      });
    }
  });

  it('never accepts a ticket that claims to live longer than an hour', async () => {
    const tooLong = await signViewAsToken(
      SECRET,
      claims({expiresAt: NOW_S + VIEW_AS_TTL_SECONDS + 1}),
    );
    expect(await verifyViewAsToken(SECRET, tooLong, NOW)).toEqual({
      ok: false,
      reason: 'malformed',
    });

    const backwards = await signViewAsToken(SECRET, claims({expiresAt: NOW_S}));
    expect((await verifyViewAsToken(SECRET, backwards, NOW)).ok).toBe(false);
  });

  it('hashes a session cookie exactly as the session table does', async () => {
    const raw = 'fake-session-token_with-base64url';
    expect(await sessionIdFor(raw)).toBe(createHash('sha256').update(raw).digest('hex'));
  });

  it('stamps one ticket, not another, and only with the secret', async () => {
    const token = await signViewAsToken(SECRET, claims());
    const other = await signViewAsToken(SECRET, claims({targetId: 'student-2'}));
    const stamp = await viewAsStamp(SECRET, token);

    expect(await isViewAsStamp(SECRET, token, stamp)).toBe(true);
    expect(await isViewAsStamp(SECRET, other, stamp)).toBe(false);
    expect(await isViewAsStamp(`${SECRET}x`, token, stamp)).toBe(false);
    expect(await isViewAsStamp(SECRET, token, null)).toBe(false);
    expect(await isViewAsStamp(SECRET, token, '1')).toBe(false);
  });

  it('reads and removes one cookie from a Cookie header', () => {
    const header = `a=1; ${VIEW_AS_COOKIE}=v1.x.y; ${SESSION_COOKIE}=s`;
    expect(readCookie(header, VIEW_AS_COOKIE)).toBe('v1.x.y');
    expect(readCookie(header, 'missing')).toBeNull();
    expect(readCookie(undefined, VIEW_AS_COOKIE)).toBeNull();
    expect(withoutCookie(header, VIEW_AS_COOKIE)).toBe(`a=1; ${SESSION_COOKIE}=s`);
    expect(withoutCookie(null, VIEW_AS_COOKIE)).toBe('');
  });

  it('names the same session cookie as the session module', () => {
    expect(SESSION_COOKIE).toBe(SESSION_MODULE_COOKIE);
  });
});

// ---------------------------------------------------------------------------
// Who may start, and who may be looked at
// ---------------------------------------------------------------------------

describe('who may view as whom', () => {
  const admin: ViewAsAdmin = {
    id: 'admin-1',
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
    mayImpersonate: true,
  };
  const target = (over: Partial<ViewAsTarget> = {}): ViewAsTarget => ({
    id: 'student-1',
    role: 'STUDENT',
    status: 'ACTIVE',
    deletedAt: null,
    ...over,
  });

  it('lets a super admin look at an active student or teacher', () => {
    expect(viewAsRefusal(admin, target())).toBeNull();
    expect(viewAsRefusal(admin, target({id: 'faculty-1', role: 'FACULTY'}))).toBeNull();
  });

  it('refuses anyone who is not an active super admin holding the capability', () => {
    expect(viewAsRefusal(null, target())).toBe('notAllowed');
    expect(viewAsRefusal({...admin, role: 'FACULTY'}, target())).toBe('notAllowed');
    expect(viewAsRefusal({...admin, role: 'STUDENT'}, target())).toBe('notAllowed');
    expect(viewAsRefusal({...admin, status: 'BLOCKED'}, target())).toBe('notAllowed');
    expect(viewAsRefusal({...admin, mayImpersonate: false}, target())).toBe('notAllowed');
  });

  it('never looks at another super admin, or at itself', () => {
    expect(viewAsRefusal(admin, target({id: 'admin-2', role: 'SUPER_ADMIN'}))).toBe('superAdmin');
    expect(viewAsRefusal(admin, target({id: 'admin-1', role: 'SUPER_ADMIN'}))).toBe('self');
  });

  it('never looks at a deleted or missing account', () => {
    expect(viewAsRefusal(admin, null)).toBe('notFound');
    expect(viewAsRefusal(admin, target({deletedAt: new Date(NOW)}))).toBe('notFound');
  });

  it('refuses a blocked account: its owner sees nothing to look at', () => {
    expect(viewAsRefusal(admin, target({status: 'BLOCKED'}))).toBe('blocked');
  });
});

// ---------------------------------------------------------------------------
// What a request may do
// ---------------------------------------------------------------------------

describe('what a request may do while viewing as someone', () => {
  const active = (method: string, pathname: string) =>
    viewAsDecision({method, pathname, state: 'active'});

  it('leaves everyone else alone', () => {
    for (const method of ['GET', 'POST', 'DELETE']) {
      expect(viewAsDecision({method, pathname: '/s', state: 'absent'})).toBe('none');
    }
  });

  it('lets reads through, stamped', () => {
    expect(active('GET', '/s')).toBe('read');
    expect(active('HEAD', '/f/students')).toBe('read');
    expect(active('get', '/s/progress')).toBe('read');
    expect(active('GET', '/api/s/search')).toBe('read');
  });

  it('refuses every write — server actions included, they are POSTs', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'post', 'PROPFIND']) {
      expect(active(method, '/s/practice')).toBe('block');
    }
    expect(active('POST', '/api/attempts/abc/save')).toBe('block');
    expect(active('POST', '/api/practice/sessions')).toBe('block');
    expect(active('POST', '/login')).toBe('block');
  });

  it('lets exactly one write through: Exit', () => {
    expect(active('POST', VIEW_AS_EXIT_PATH)).toBe('exit');
    expect(active('PUT', VIEW_AS_EXIT_PATH)).toBe('block');
    expect(active('POST', `${VIEW_AS_EXIT_PATH}/x`)).toBe('block');
    expect(active('POST', '/api/view-as/exit2')).toBe('block');
  });

  it('ends view-as on a sign-in page', () => {
    expect(active('GET', '/login')).toBe('clear');
    expect(active('GET', '/sa/login')).toBe('clear');
    expect(active('GET', '/login/x')).toBe('read');
  });

  it('keeps freshly issued passwords closed, however the path is spelled', () => {
    expect(active('GET', '/api/students/slips/token123')).toBe('deny');
    expect(active('GET', '/api/students/%73lips/token123')).toBe('deny');
    expect(active('GET', '/api/students/%E0%A4%A')).toBe('deny');
  });

  it('drops a stale ticket and lets the super admin be themselves', () => {
    expect(viewAsDecision({method: 'GET', pathname: '/sa', state: 'stale'})).toBe('clear');
    expect(viewAsDecision({method: 'POST', pathname: '/sa', state: 'stale'})).toBe('clear');
  });

  it('keeps the exam screen and the live lobby closed, not results or reviews', () => {
    expect(isViewAsClosedPath('/s/exam/attempt-1')).toBe(true);
    expect(isViewAsClosedPath('/s/live/7KQ4M2')).toBe(true);
    expect(isViewAsClosedPath('/s/live/7KQ4M2/instructions')).toBe(true);
    expect(isViewAsClosedPath('/s/live')).toBe(false);
    expect(isViewAsClosedPath('/s/result/attempt-1')).toBe(false);
    expect(isViewAsClosedPath('/s/review/attempt-1')).toBe(false);
    expect(isViewAsClosedPath('/f/live/exam-1')).toBe(false);
  });

  it('recognises its own refusal in the browser, and nothing else', () => {
    expect(isViewAsRefusal(new Error(`${VIEW_AS_REFUSAL_MARKER}: Not saved`))).toBe(true);
    expect(isViewAsRefusal(new Error('An unexpected response was received'))).toBe(false);
    expect(isViewAsRefusal('view-as-read-only')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The middleware, end to end
// ---------------------------------------------------------------------------

describe('middleware', () => {
  const SESSION_TOKEN = 'the-super-admins-session-token';
  let previousSecret: string | undefined;

  beforeEach(() => {
    previousSecret = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = SECRET;
  });
  afterEach(() => {
    if (previousSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previousSecret;
  });

  async function ticket(over: Partial<ViewAsClaims> = {}): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return signViewAsToken(SECRET, {
      adminId: 'admin-1',
      sessionId: await sessionIdFor(SESSION_TOKEN),
      targetId: 'student-1',
      startedAt: now,
      expiresAt: now + VIEW_AS_TTL_SECONDS,
      ...over,
    });
  }

  function request(
    path: string,
    init: {method?: string; cookies?: Record<string, string>; headers?: Record<string, string>},
  ) {
    const cookie = Object.entries(init.cookies ?? {})
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
    return new NextRequest(`http://localhost:3000${path}`, {
      method: init.method ?? 'GET',
      headers: {...(cookie ? {cookie} : {}), ...(init.headers ?? {})},
    });
  }

  const forwarded = (response: Response, name: string) =>
    response.headers.get(`x-middleware-request-${name}`);

  it('does nothing without a view-as cookie', async () => {
    const response = await middleware(
      request('/s/practice', {method: 'POST', cookies: {[SESSION_COOKIE]: SESSION_TOKEN}}),
    );
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
  });

  it('refuses a server action and sends it to be recorded', async () => {
    const response = await middleware(
      request('/s/practice', {
        method: 'POST',
        cookies: {[SESSION_COOKIE]: SESSION_TOKEN, [VIEW_AS_COOKIE]: await ticket()},
        headers: {'next-action': 'abc123'},
      }),
    );
    expect(response.headers.get('x-middleware-rewrite')).toContain(VIEW_AS_BLOCKED_PATH);
    expect(forwarded(response, 'next-action')).toBeNull();
    expect(JSON.parse(forwarded(response, 'x-sujc-view-as-blocked') ?? '{}')).toEqual({
      kind: 'action',
      method: 'POST',
      path: '/s/practice',
    });
  });

  it('refuses a write to a route handler', async () => {
    const response = await middleware(
      request('/api/attempts/a1/save', {
        method: 'POST',
        cookies: {[SESSION_COOKIE]: SESSION_TOKEN, [VIEW_AS_COOKIE]: await ticket()},
      }),
    );
    expect(response.headers.get('x-middleware-rewrite')).toContain(VIEW_AS_BLOCKED_PATH);
    expect(JSON.parse(forwarded(response, 'x-sujc-view-as-blocked') ?? '{}').kind).toBe('write');
  });

  it('stamps a read so the server shows the other person', async () => {
    const token = await ticket();
    const response = await middleware(
      request('/s/progress', {
        cookies: {[SESSION_COOKIE]: SESSION_TOKEN, [VIEW_AS_COOKIE]: token},
        // A stamp the browser made up is thrown away.
        headers: {'x-sujc-view-as': 'forged'},
      }),
    );
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
    expect(forwarded(response, 'x-sujc-view-as')).toBe(await viewAsStamp(SECRET, token));
    expect(forwarded(response, 'x-sujc-view-as-path')).toBe('/s/progress');
  });

  it('lets Exit through, unstamped', async () => {
    const response = await middleware(
      request(VIEW_AS_EXIT_PATH, {
        method: 'POST',
        cookies: {[SESSION_COOKIE]: SESSION_TOKEN, [VIEW_AS_COOKIE]: await ticket()},
      }),
    );
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
    expect(forwarded(response, 'x-sujc-view-as')).toBeNull();
  });

  it('drops a ticket from another session, and lets that session write', async () => {
    const response = await middleware(
      request('/sa/settings', {
        method: 'POST',
        cookies: {[SESSION_COOKIE]: 'a-newer-session', [VIEW_AS_COOKIE]: await ticket()},
        headers: {'next-action': 'abc123'},
      }),
    );
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
    expect(response.headers.get('set-cookie')).toContain(`${VIEW_AS_COOKIE}=;`);
    // The server never sees the dead ticket.
    expect(forwarded(response, 'cookie')).toBe(`${SESSION_COOKIE}=a-newer-session`);
  });

  it('drops an expired or forged ticket', async () => {
    const past = Math.floor(Date.now() / 1000) - 2 * VIEW_AS_TTL_SECONDS;
    const expired = await ticket({startedAt: past, expiresAt: past + 60});
    const forged = (await ticket()).replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
    for (const token of [expired, forged]) {
      const response = await middleware(
        request('/f', {cookies: {[SESSION_COOKIE]: SESSION_TOKEN, [VIEW_AS_COOKIE]: token}}),
      );
      expect(response.headers.get('set-cookie')).toContain(`${VIEW_AS_COOKIE}=;`);
      expect(forwarded(response, 'x-sujc-view-as')).toBeNull();
    }
  });

  it('fails closed when the secret is missing: writes refused, nothing stamped', async () => {
    const token = await ticket();
    delete process.env.SESSION_SECRET;
    const write = await middleware(
      request('/s/practice', {
        method: 'POST',
        cookies: {[SESSION_COOKIE]: SESSION_TOKEN, [VIEW_AS_COOKIE]: token},
      }),
    );
    expect(write.headers.get('x-middleware-rewrite')).toContain(VIEW_AS_BLOCKED_PATH);

    const read = await middleware(
      request('/s', {cookies: {[SESSION_COOKIE]: SESSION_TOKEN, [VIEW_AS_COOKIE]: token}}),
    );
    expect(forwarded(read, 'x-sujc-view-as')).toBeNull();
  });
});
