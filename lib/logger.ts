type Level = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<Level, number> = {debug: 10, info: 20, warn: 30, error: 40};

function minLevel(): number {
  const configured = (process.env.LOG_LEVEL as Level | undefined) ?? 'info';
  return LEVEL_ORDER[configured] ?? LEVEL_ORDER.info;
}

/**
 * Minimal structured logger (one JSON line per entry) for the web, realtime
 * and worker processes.
 *
 * Never pass answer keys, passwords, session tokens or TOTP secrets as fields.
 */
function emit(level: Level, message: string, fields?: Record<string, unknown>): void {
  if (LEVEL_ORDER[level] < minLevel()) return;

  const entry = {
    at: new Date().toISOString(),
    level,
    message,
    ...fields,
  };

  const line = JSON.stringify(entry);
  if (level === 'error') process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

export const logger = {
  debug: (message: string, fields?: Record<string, unknown>) => emit('debug', message, fields),
  info: (message: string, fields?: Record<string, unknown>) => emit('info', message, fields),
  warn: (message: string, fields?: Record<string, unknown>) => emit('warn', message, fields),
  error: (message: string, fields?: Record<string, unknown>) => emit('error', message, fields),
};
