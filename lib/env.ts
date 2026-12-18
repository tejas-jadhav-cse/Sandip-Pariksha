import {z} from 'zod';

/**
 * Validated process environment. Imported by server code only (Next server
 * components / route handlers, the realtime server and the worker) — never
 * from a client component.
 *
 * Fails fast at boot so a missing secret surfaces at startup, not mid-exam.
 */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),

  S3_ENDPOINT: z.string().min(1),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),

  // Session cookies are signed with this. 32 bytes minimum (spec §16 Security).
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),

  // Shared with Caddy, which stamps it on every proxied request. Without it
  // the app treats X-Forwarded-For as unverified and records no client
  // address at all. Optional, because a direct dev server has no edge.
  // See SECURITY.md.
  TRUSTED_PROXY_SECRET: z
    .string()
    .min(16, 'TRUSTED_PROXY_SECRET must be at least 16 characters')
    .optional(),

  // Not z.url(): the .env.example ships the `[LMS ADDRESS]` placeholder until
  // the production domain is confirmed (TODO.md).
  APP_URL: z.string().min(1),
  REALTIME_URL: z.string().min(1),
  /**
   * Where uploaded roadmaps are served from (M10A §6).
   *
   * A SEPARATE ORIGIN from APP_URL — that separation is the sandbox. The
   * default is the dev port; production gives it a host of its own.
   */
  ROADMAP_ORIGIN: z.string().min(1).default('http://localhost:3101'),
  REALTIME_PORT: z.coerce.number().int().positive().default(4000),
  /**
   * How the web process reaches the live-exam and roadmap servers for the
   * System page's checks (G4). In production they sit on the internal network
   * with no route to the public addresses above; compose sets
   * http://realtime:4000 and http://roadmaps:3101. Unset, the public ones.
   */
  REALTIME_INTERNAL_URL: z.string().trim().optional(),
  ROADMAP_INTERNAL_URL: z.string().trim().optional(),

  // Development seed only. Production creates the super admin with
  // `pnpm admin:create --email …`, which keeps no password in any file
  // (Phase 2 §G1.4).
  SUPER_ADMIN_EMAIL: z.email().optional(),
  SUPER_ADMIN_INITIAL_PASSWORD: z.string().min(8).optional(),

  // Branding (Phase 2 §G1.3). Each is the fallback for the super admin's
  // setting of the same name; see lib/branding.ts. APP_LOGO_PATH is a path
  // the web server serves (e.g. /branding/logo.png) or an https URL.
  APP_NAME: z.string().trim().optional(),
  APP_SHORT_NAME: z.string().trim().optional(),
  APP_TAGLINE: z.string().trim().optional(),
  APP_LOGO_PATH: z.string().trim().optional(),
  // Who students and parents contact about their data, as shown on the
  // privacy notice (Phase 2 G8): an office, an email, a phone. Unset, the
  // notice names the college's IT department office.
  PRIVACY_CONTACT: z.string().trim().optional(),
  // Stamped by the image build (git describe). Development reads git itself.
  APP_VERSION: z.string().trim().optional(),

  TZ: z.string().default('Asia/Kolkata'),
  /** Which process this is; decides what production insists on. */
  SERVICE_ROLE: z.enum(['web', 'realtime', 'worker', 'roadmaps', 'cli']).default('web'),
  SEED_SAMPLE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export type Env = z.infer<typeof schema>;

/**
 * Values that mean "nobody filled this in" (Phase 2 §G2.4). Matched
 * case-insensitively anywhere in a value: the `[LMS ADDRESS]` placeholder,
 * the `change-me` defaults, and the development stack's well-known secrets.
 */
const PLACEHOLDERS = [
  '[lms address]',
  '[app domain]',
  'change-me',
  'changeme',
  'change_me',
  'replace-me',
  'dev-only',
  'lms-dev-secret-key',
  'minio12345',
  'example.com',
];

/** Variables each production process cannot run without. */
const REQUIRED_IN_PRODUCTION: Record<Env['SERVICE_ROLE'], (keyof Env)[]> = {
  web: ['TRUSTED_PROXY_SECRET'],
  realtime: ['TRUSTED_PROXY_SECRET'],
  worker: [],
  roadmaps: [],
  cli: [],
};

/**
 * What production refuses, beyond the shape checks: a placeholder left in,
 * plain http for the public addresses, or a secret the process needs missing.
 * Pure, so it is unit-tested (tests/unit/env.test.ts).
 */
export function productionProblems(env: Env): string[] {
  const problems: string[] = [];

  for (const [key, value] of Object.entries(env)) {
    if (typeof value !== 'string') continue;
    const lower = value.toLowerCase();
    const found = PLACEHOLDERS.find((p) => lower.includes(p));
    if (found) problems.push(`${key} still holds a placeholder ("${found}")`);
  }

  for (const key of ['APP_URL', 'ROADMAP_ORIGIN'] as const) {
    if (!env[key].startsWith('https://')) problems.push(`${key} must be an https:// address`);
  }
  if (!/^wss:\/\//.test(env.REALTIME_URL)) problems.push('REALTIME_URL must be a wss:// address');
  const appHost = hostOf(env.APP_URL);
  const roadmapHost = hostOf(env.ROADMAP_ORIGIN);
  if (!appHost) problems.push('APP_URL is not a valid address');
  if (!roadmapHost) problems.push('ROADMAP_ORIGIN is not a valid address');
  if (appHost && appHost === roadmapHost) {
    problems.push('ROADMAP_ORIGIN must be a different host from APP_URL (it is the sandbox)');
  }
  if (env.S3_SECRET_KEY.length < 16) problems.push('S3_SECRET_KEY must be at least 16 characters');
  if (env.SEED_SAMPLE) problems.push('SEED_SAMPLE must not be true in production');

  for (const key of REQUIRED_IN_PRODUCTION[env.SERVICE_ROLE]) {
    if (!env[key]) problems.push(`${key} is required for the ${env.SERVICE_ROLE} service`);
  }

  return problems;
}

function hostOf(value: string): string | null {
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

let cached: Env | undefined;

/**
 * The validated environment. Throws — and so stops the process at boot — on
 * anything missing or malformed, and in production on anything left as a
 * placeholder. The web app calls it from instrumentation.ts at start-up; the
 * realtime server, worker and roadmap origin call it on their first line.
 */
export function getEnv(): Env {
  if (cached) return cached;

  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}\n\nSee .env.production.example.`);
  }

  if (parsed.data.NODE_ENV === 'production') {
    const problems = productionProblems(parsed.data);
    if (problems.length > 0) {
      throw new Error(
        `Refusing to start (${parsed.data.SERVICE_ROLE}):\n${problems.map((p) => `  - ${p}`).join('\n')}\n\nSee .env.production.example.`,
      );
    }
  }

  cached = parsed.data;
  return cached;
}

/** True in production builds; used to harden cookies and error output. */
export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}
