import {describe, expect, it} from 'vitest';
import {
  CONTENT_TYPES,
  contentSecurityPolicy,
  frameAncestors,
  handleRoadmapRequest,
  type OriginDeps,
} from '../../roadmaps/handler';
import {mintToken} from '../../lib/roadmaps/token';

/**
 * The roadmap origin's refusals (M10A §6).
 *
 * This process hands back HTML that a teacher wrote and that runs its own
 * scripts, from a host with no session and no database. Everything standing
 * between a stranger and somebody else's files is in these rules, so each one
 * is pinned here — including the ones that look obvious, because those are
 * the ones a later refactor quietly drops.
 */

const SECRET = 'a-secret-long-enough-to-pass-the-env-check';
const APP_ORIGIN = 'https://lms.example.edu';
const ASSET = 'cmxip6zdy0004zk2c50m3lugk';
const OTHER_ASSET = 'cmxip6z7k0001zk2cmcqbcgg0';
const NOW = 1_700_000_000_000;

const INDEX_KEY = `roadmaps/${ASSET}/1/index.html`;

function deps(files: Record<string, string> = {[INDEX_KEY]: '<h1>hi'}) {
  const read = async (key: string): Promise<Uint8Array> => {
    const found = files[key];
    if (found === undefined) throw new Error('no such object');
    return new TextEncoder().encode(found);
  };
  return {
    secret: SECRET,
    appOrigin: APP_ORIGIN,
    readObject: read,
    now: () => NOW,
  } satisfies OriginDeps;
}

function ticket(assetId = ASSET, revision = 1): string {
  return mintToken(SECRET, assetId, revision, NOW);
}

const get = (path: string, method = 'GET') => handleRoadmapRequest({method, path}, deps());

describe('the happy path', () => {
  it('serves a file of the asset the ticket is for', async () => {
    const result = await get(`/r/${ASSET}/1/${ticket()}/index.html`);
    expect(result.status).toBe(200);
    expect(new TextDecoder().decode(result.body as Uint8Array)).toBe('<h1>hi');
  });

  it('answers /health without a ticket', async () => {
    expect((await get('/health')).status).toBe(200);
  });
});

describe('the address', () => {
  it('404s an asset id that is not one', async () => {
    for (const id of ['..', 'x', 'ADMIN', 'c!!!', 'c', '12345678901234567890', '']) {
      const result = await handleRoadmapRequest(
        {method: 'GET', path: `/r/${id}/1/${ticket()}/index.html`},
        deps(),
      );
      expect(result.status, id).toBe(404);
    }
  });

  it('404s a revision that is not a positive integer', async () => {
    for (const revision of ['0', '-1', '1.5', 'one', '01x', '']) {
      const result = await handleRoadmapRequest(
        {method: 'GET', path: `/r/${ASSET}/${revision}/${ticket()}/index.html`},
        deps(),
      );
      expect(result.status, revision).toBe(404);
    }
  });

  it('404s anything that is not an asset path at all', async () => {
    for (const path of ['/', '/r', `/r/${ASSET}`, `/r/${ASSET}/1`, '/admin', '/.env']) {
      expect((await get(path)).status, path).toBe(404);
    }
  });
});

describe('the ticket', () => {
  it('403s when it is missing, rubbish or tampered with', async () => {
    for (const token of ['x', '0-0', `${NOW}-forged`]) {
      const result = await handleRoadmapRequest(
        {method: 'GET', path: `/r/${ASSET}/1/${token}/index.html`},
        deps(),
      );
      expect(result.status, token).toBe(403);
    }
  });

  it('cannot open a different asset', async () => {
    const result = await handleRoadmapRequest(
      {method: 'GET', path: `/r/${OTHER_ASSET}/1/${ticket(ASSET)}/index.html`},
      deps(),
    );
    expect(result.status).toBe(403);
  });

  it('cannot open a different revision of the same asset', async () => {
    const result = await handleRoadmapRequest(
      {method: 'GET', path: `/r/${ASSET}/2/${ticket(ASSET, 1)}/index.html`},
      deps(),
    );
    expect(result.status).toBe(403);
  });

  it('never says which kind of refusal it was', async () => {
    const result = await handleRoadmapRequest(
      {method: 'GET', path: `/r/${ASSET}/1/${NOW}-forged/index.html`},
      deps(),
    );
    expect(result.body).toBe('Forbidden');
    expect(JSON.stringify(result.headers)).not.toContain('bad');
  });
});

describe('the file path', () => {
  it('refuses traversal, backslashes, encoded slashes and NULs', async () => {
    const token = ticket();
    for (const tail of [
      '../../../etc/passwd',
      '..%2f..%2findex.html',
      'assets%2f..%2findex.html',
      'assets%5c..%5cindex.html',
      'index.html%00.png',
      'a%2Fb.png',
      './index.html',
    ]) {
      const result = await handleRoadmapRequest(
        {method: 'GET', path: `/r/${ASSET}/1/${token}/${tail}`},
        deps(),
      );
      expect([403, 404], tail).toContain(result.status);
      expect(result.status, tail).not.toBe(200);
    }
  });

  it('decodes exactly once, so a double-encoded traversal stays text', async () => {
    // `%252e%252e` decodes to the literal "%2e%2e", which is not "..".
    const result = await handleRoadmapRequest(
      {method: 'GET', path: `/r/${ASSET}/1/${ticket()}/%252e%252e/index.html`},
      deps(),
    );
    expect(result.status).toBe(404);
  });
});

describe('the content type', () => {
  it('comes from the allow-list, with nosniff', async () => {
    const result = await get(`/r/${ASSET}/1/${ticket()}/index.html`);
    expect(result.headers['content-type']).toBe(CONTENT_TYPES.html);
    expect(result.headers['x-content-type-options']).toBe('nosniff');
  });

  it('404s an extension that is not on it', async () => {
    const token = ticket();
    for (const name of ['payload.exe', 'notes.txt', 'archive.zip', 'script.sh', 'README']) {
      const result = await handleRoadmapRequest(
        {method: 'GET', path: `/r/${ASSET}/1/${token}/${name}`},
        deps({[`roadmaps/${ASSET}/1/${name}`]: 'anything'}),
      );
      expect(result.status, name).toBe(404);
    }
  });

  it('has no directory listing: a folder is just a path with no extension', async () => {
    const result = await handleRoadmapRequest(
      {method: 'GET', path: `/r/${ASSET}/1/${ticket()}/assets/`},
      deps(),
    );
    expect(result.status).toBe(404);
  });
});

describe('the method', () => {
  it('allows GET and HEAD, and HEAD sends no body', async () => {
    expect((await get(`/r/${ASSET}/1/${ticket()}/index.html`)).status).toBe(200);
    const head = await get(`/r/${ASSET}/1/${ticket()}/index.html`, 'HEAD');
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
    expect(head.headers['content-length']).toBe('6');
  });

  it('405s a POST to /health too, which is still not a write', async () => {
    const result = await get('/health', 'POST');
    expect(result.status).toBe(405);
  });

  it('405s everything else, and says what is allowed', async () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'TRACE']) {
      const result = await get(`/r/${ASSET}/1/${ticket()}/index.html`, method);
      expect(result.status, method).toBe(405);
      expect(result.headers.allow).toBe('GET, HEAD');
    }
  });
});

describe('the content security policy', () => {
  it('frames the page in our app and nowhere else', async () => {
    const result = await get(`/r/${ASSET}/1/${ticket()}/index.html`);
    const policy = result.headers['content-security-policy'] ?? '';
    expect(policy).toContain(`frame-ancestors ${APP_ORIGIN}`);
    // Exactly our origin: no wildcard, no 'self', no second host.
    expect(policy).toMatch(/frame-ancestors [^;]+;/);
    expect(policy.match(/frame-ancestors ([^;]+)/)?.[1]).toBe(APP_ORIGIN);
  });

  it('leaves the page nothing to call and nowhere to post', async () => {
    const policy = (await get(`/r/${ASSET}/1/${ticket()}/index.html`)).headers[
      'content-security-policy'
    ]!;
    expect(policy).toContain("connect-src 'self'");
    expect(policy).toContain("form-action 'none'");
    expect(policy).toContain("object-src 'none'");
  });

  it('never carries the ticket onward', async () => {
    const result = await get(`/r/${ASSET}/1/${ticket()}/index.html`);
    expect(result.headers['referrer-policy']).toBe('no-referrer');
  });

  it('allows eval, because the sandbox is what contains the page', () => {
    // The export builds the poster by evaluating strings; without this it
    // renders under a red error banner across its own title (R-2).
    //
    // It gives the page nothing new. With allow-scripts and no
    // allow-same-origin the document is in an opaque origin, so it cannot
    // read this app, reach any cookie, or call anywhere — and 'unsafe-inline'
    // already lets it run whatever script it likes. The wall is the origin.
    const policy = contentSecurityPolicy('https://lms.example.edu');
    expect(policy).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("form-action 'none'");
  });
});

describe('a revision whose files are gone', () => {
  it('404s cleanly rather than erroring', async () => {
    // What a ticket for the previous revision meets once a replacement has
    // gone live and the old files have been swept away.
    const result = await handleRoadmapRequest(
      {method: 'GET', path: `/r/${ASSET}/1/${ticket()}/index.html`},
      deps({}),
    );
    expect(result.status).toBe(404);
    expect(result.body).toBe('Not found');
  });
});

describe('frameAncestors', () => {
  it('lets a loopback origin be reached by either spelling, on any port', () => {
    // frame-ancestors matches by exact string, port included. In development
    // the app answers to both spellings and runs on whatever port is free —
    // configure one, open the other, and the poster is a blank rectangle with
    // nothing anywhere saying why. A loopback origin is the same machine, so
    // there is nothing to give away.
    const both = ['http://localhost:*', 'http://127.0.0.1:*'];
    expect(frameAncestors('http://localhost:3000')).toEqual(both);
    expect(frameAncestors('http://127.0.0.1:3002')).toEqual(both);
  });

  it('gives a real host exactly the origin it was given', () => {
    // The looseness above is a property of loopback addresses, not a setting,
    // so production cannot accidentally inherit it.
    expect(frameAncestors('https://lms.example.edu')).toEqual(['https://lms.example.edu']);
    expect(frameAncestors('https://lms.example.edu:8443')).toEqual([
      'https://lms.example.edu:8443',
    ]);
  });

  it('answers with one origin when APP_URL is not a URL', () => {
    expect(frameAncestors('nonsense')).toEqual(['nonsense']);
  });
});

describe('the health check (Phase 2 §G4.1)', () => {
  const withHealth = (status: 'ok' | 'down') => ({
    ...deps(),
    health: async (strict: boolean) => ({
      status: strict && status === 'down' ? 503 : 200,
      body: {ok: true, status, service: 'roadmaps', checks: {}},
    }),
  });

  it('answers JSON from the server when it is given a health probe', async () => {
    const result = await handleRoadmapRequest({method: 'GET', path: '/health'}, withHealth('ok'));
    expect(result.status).toBe(200);
    expect(result.headers['content-type']).toBe('application/json');
    expect(JSON.parse(result.body as string)).toMatchObject({status: 'ok', service: 'roadmaps'});
  });

  it('passes ?strict=1 through, so a monitor gets its 503', async () => {
    const down = withHealth('down');
    expect((await handleRoadmapRequest({method: 'GET', path: '/health'}, down)).status).toBe(200);
    expect(
      (await handleRoadmapRequest({method: 'GET', path: '/health?strict=1'}, down)).status,
    ).toBe(503);
  });

  it('still refuses a POST before asking anything', async () => {
    let asked = false;
    const result = await handleRoadmapRequest(
      {method: 'POST', path: '/health'},
      {...deps(), health: async () => ((asked = true), {status: 200, body: {}})},
    );
    expect(result.status).toBe(405);
    expect(asked).toBe(false);
  });
});
