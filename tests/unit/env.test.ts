import {afterEach, describe, expect, it, vi} from 'vitest';

/**
 * The production boot check (Phase 2 §G2.4): a missing secret or a leftover
 * placeholder stops the process instead of failing a student later.
 */

const GOOD = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://lms:5f2c9a@postgres:5432/lms',
  REDIS_URL: 'redis://:8d1e4b@redis:6379',
  S3_ENDPOINT: 'http://storage:9000',
  S3_BUCKET: 'lms',
  S3_ACCESS_KEY: 'lms',
  S3_SECRET_KEY: '0123456789abcdef0123',
  SESSION_SECRET: 'a'.repeat(48),
  TRUSTED_PROXY_SECRET: 'b'.repeat(32),
  APP_URL: 'https://lms.sandipuniversity.edu.in',
  REALTIME_URL: 'wss://lms.sandipuniversity.edu.in/rt',
  ROADMAP_ORIGIN: 'https://roadmaps.sandipuniversity.edu.in',
};

async function load(env: Record<string, string>) {
  vi.resetModules();
  for (const key of Object.keys(process.env)) {
    if (/^(APP_|S3_|SESSION_|TRUSTED_|REALTIME_|ROADMAP_|DATABASE_|REDIS_|SERVICE_|SEED_)/.test(key)) {
      vi.stubEnv(key, '');
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  return import('../../lib/env');
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('production environment check', () => {
  it('accepts a complete production environment', async () => {
    const {getEnv} = await load(GOOD);
    expect(getEnv().APP_URL).toBe(GOOD.APP_URL);
  });

  it('refuses the [LMS ADDRESS] placeholder and change-me', async () => {
    const {getEnv} = await load({
      ...GOOD,
      APP_URL: 'https://[LMS ADDRESS]',
      SESSION_SECRET: `change-me-${'x'.repeat(40)}`,
    });
    expect(() => getEnv()).toThrow(/APP_URL still holds a placeholder/);
    expect(() => getEnv()).toThrow(/SESSION_SECRET still holds a placeholder/);
  });

  it('refuses http addresses and a roadmap origin on the app host', async () => {
    const {getEnv} = await load({
      ...GOOD,
      APP_URL: 'http://lms.sandipuniversity.edu.in',
      ROADMAP_ORIGIN: 'https://lms.sandipuniversity.edu.in',
    });
    expect(() => getEnv()).toThrow(/APP_URL must be an https[\s\S]*different host/);
  });

  it('needs the proxy secret for the web app but not for the roadmap origin', async () => {
    const {TRUSTED_PROXY_SECRET: _omit, ...rest} = GOOD;
    expect((await load(rest)).getEnv).toThrow(/TRUSTED_PROXY_SECRET is required for the web/);
    expect((await load({...rest, SERVICE_ROLE: 'roadmaps'})).getEnv().SERVICE_ROLE).toBe(
      'roadmaps',
    );
  });

  it('refuses sample data in production', async () => {
    const {getEnv} = await load({...GOOD, SEED_SAMPLE: 'true'});
    expect(() => getEnv()).toThrow(/SEED_SAMPLE/);
  });

  it('does not apply the production rules in development', async () => {
    const {getEnv} = await load({...GOOD, NODE_ENV: 'development', APP_URL: 'http://localhost:3000'});
    expect(getEnv().APP_URL).toBe('http://localhost:3000');
  });
});
