import {maskToken} from './roadmaps/token';

type Level = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<Level, number> = {debug: 10, info: 20, warn: 30, error: 40};

function minLevel(): number {
  const configured = (process.env.LOG_LEVEL as Level | undefined) ?? 'info';
  return LEVEL_ORDER[configured] ?? LEVEL_ORDER.info;
}

/**
 * Field names whose values are never written down, at any depth: passwords,
 * tokens, cookies, TOTP secrets, answer keys (Phase 2 §G4.4, SECURITY.md).
 */
const SECRET_KEY =
  /passw(or)?d|passphrase|secret|token|cookie|authorization|totp|answer_?key|accepted_?answers|api_?key|credential/i;

const REDACTED = '[redacted]';
const MAX_DEPTH = 4;

/**
 * Masks secrets inside free text: a roadmap ticket in a path (reusing
 * `maskToken`), `password=…`/`token=…` in a query string or connection URL,
 * and the password in `scheme://user:password@host`.
 */
export function redactText(text: string): string {
  return maskToken(text)
    .replace(/(\/\/[^/\s:@]+:)[^@\s/]+@/g, `$1${REDACTED}@`)
    .replace(
      /\b(password|passwd|pwd|token|secret|session|code|key)=([^&\s"']+)/gi,
      (_match, name: string) => `${name}=${REDACTED}`,
    );
}

/** Copies `fields` with every secret-named field and secret-shaped string masked. */
export function redactFields(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[…]';
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return redactText(value.message);
  if (Array.isArray(value)) return value.map((item) => redactFields(item, depth + 1));

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = SECRET_KEY.test(key) ? REDACTED : redactFields(item, depth + 1);
  }
  return out;
}

/** The name the process logs under: SERVICE_ROLE, set per container. */
function serviceName(): string {
  return process.env.SERVICE_ROLE ?? 'web';
}

/**
 * Minimal structured logger (one JSON line per entry) for the web, realtime,
 * worker and roadmap processes.
 *
 * Every line carries `at`, `level`, `service` and `message`; a line about a
 * request carries its `requestId` — the one Caddy put on the request and sent
 * back to the browser as `X-Request-Id`, so one ID finds the access log line,
 * the app's lines and the System page's error row (docs/runbook/logs.md).
 *
 * Fields pass through `redactFields` on the way out. That is a safety net,
 * not a licence: still never pass answer keys, passwords, session tokens or
 * TOTP secrets as fields.
 */
function emit(level: Level, message: string, fields?: Record<string, unknown>): void {
  if (LEVEL_ORDER[level] < minLevel()) return;

  const entry = {
    at: new Date().toISOString(),
    level,
    service: serviceName(),
    message,
    ...(fields ? (redactFields(fields) as Record<string, unknown>) : {}),
  };

  let line: string;
  try {
    line = JSON.stringify(entry);
  } catch {
    line = JSON.stringify({at: entry.at, level, service: entry.service, message});
  }
  if (level === 'error') process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

export const logger = {
  debug: (message: string, fields?: Record<string, unknown>) => emit('debug', message, fields),
  info: (message: string, fields?: Record<string, unknown>) => emit('info', message, fields),
  warn: (message: string, fields?: Record<string, unknown>) => emit('warn', message, fields),
  error: (message: string, fields?: Record<string, unknown>) => emit('error', message, fields),
};
