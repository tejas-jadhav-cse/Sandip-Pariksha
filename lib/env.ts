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

  SUPER_ADMIN_EMAIL: z.email(),
  SUPER_ADMIN_INITIAL_PASSWORD: z.string().min(8),

  TZ: z.string().default('Asia/Kolkata'),
  SEED_SAMPLE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function getEnv(): Env {
  if (cached) return cached;

  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}\n\nSee .env.example.`);
  }

  cached = parsed.data;
  return cached;
}

/** True in production builds; used to harden cookies and error output. */
export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}
