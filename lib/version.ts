import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

/**
 * The running version, for the About page and the health checks (Phase 2
 * §G1.3, §G4).
 *
 * Production images are built with `APP_VERSION` set to `git describe` (the
 * image has no .git). A developer's checkout asks git directly. Failing both,
 * the package.json version — never an error.
 */
let cached: string | undefined;

export function appVersion(): string {
  if (cached) return cached;
  cached = fromEnv() ?? fromGit() ?? fromPackage() ?? 'unknown';
  return cached;
}

function fromEnv(): string | undefined {
  return process.env.APP_VERSION?.trim() || undefined;
}

function fromGit(): string | undefined {
  try {
    return execFileSync('git', ['describe', '--tags', '--always', '--dirty'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    })
      .toString()
      .trim();
  } catch {
    return undefined;
  }
}

function fromPackage(): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
      version?: string;
    };
    return pkg.version ? `v${pkg.version}` : undefined;
  } catch {
    return undefined;
  }
}
