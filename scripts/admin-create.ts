/**
 * `pnpm admin:create --email <address> [--reset]` — creates the super admin
 * on a fresh server (Phase 2 §G1.4). Run it once, in an interactive terminal:
 *
 *   docker compose -f docker/compose.prod.yml exec -it worker pnpm admin:create --email you@college.edu
 *
 * What it does:
 *   1. makes a 16-character password and an authenticator (TOTP) secret;
 *   2. prints the enrolment QR code in the terminal — scan it with Google
 *      Authenticator, Microsoft Authenticator or similar;
 *   3. asks for a 6-digit code from the app, so a QR that was not scanned
 *      cannot lock the account out;
 *   4. stores the Argon2id hash and the secret in the database, and prints
 *      the password ONCE. The first sign-in at /sa/login asks for a new one.
 *
 * Nothing is written to any file and nothing goes into Git. `--reset` does
 * the same for an existing super admin who lost their phone or password, and
 * signs them out everywhere.
 */
import {randomInt} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import QRCode from 'qrcode';
import {z} from 'zod';
import {loadDotEnv} from '../lib/load-dotenv';

loadDotEnv();

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789-_!@#%';

function strongPassword(length = 16): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const value = process.argv[i + 1];
  return value && !value.startsWith('--') ? value : '';
}

function fail(message: string): never {
  process.stderr.write(`\n${message}\n`);
  process.exit(1);
}

async function main() {
  // Imported after loadDotEnv(): these read DATABASE_URL when first used.
  const {prisma} = await import('../lib/prisma');
  const {hashPassword} = await import('../lib/auth/password');
  const {audit} = await import('../lib/audit');
  const {formatSecretForTyping, generateTotpSecret, totpUri, verifyTotp} =
    await import('../lib/auth/totp');

  const email = z.email().safeParse((arg('email') ?? '').trim().toLowerCase());
  if (!email.success) fail('Usage: pnpm admin:create --email <address> [--reset]');
  const loginId = email.data;
  const reset = process.argv.includes('--reset');

  if (!process.stdin.isTTY) {
    fail(
      'This needs an interactive terminal to confirm the authenticator code.\n' +
        'With Docker, add -it:  docker compose ... exec -it worker pnpm admin:create --email …',
    );
  }

  const existing = await prisma.user.findUnique({where: {loginId}});
  if (existing && existing.role !== 'SUPER_ADMIN') {
    fail(
      `${loginId} already belongs to a ${existing.role.toLowerCase()} account. Use another address.`,
    );
  }
  if (existing && !reset) {
    fail(
      `${loginId} is already a super admin. To issue a new password and authenticator, add --reset.`,
    );
  }

  const secret = generateTotpSecret();
  const uri = totpUri(loginId, secret);
  const qr = await QRCode.toString(uri, {type: 'terminal', small: true, errorCorrectionLevel: 'M'});

  process.stdout.write(
    `\nScan this with your authenticator app (Google Authenticator, Microsoft Authenticator, …):\n\n${qr}\n` +
      `Can't scan? Type this key into the app instead:\n\n    ${formatSecretForTyping(secret)}\n\n`,
  );

  const rl = createInterface({input: process.stdin, output: process.stdout});
  let confirmed = false;
  for (let attempt = 1; attempt <= 3 && !confirmed; attempt += 1) {
    const code = await rl.question('Type the 6-digit code the app shows now: ');
    confirmed = verifyTotp(secret, code);
    if (!confirmed)
      process.stdout.write('That code did not match. Check the phone and try again.\n');
  }
  rl.close();
  if (!confirmed) fail('Nothing was saved: the authenticator code was not confirmed.');

  const password = strongPassword();
  const passwordHash = await hashPassword(password);
  const fields = {
    passwordHash,
    totpSecret: secret,
    mustChangePassword: true,
    status: 'ACTIVE' as const,
    failedLogins: 0,
    lockedUntil: null,
    deletedAt: null,
  };

  const user = existing
    ? await prisma.user.update({where: {id: existing.id}, data: fields})
    : await prisma.user.create({data: {role: 'SUPER_ADMIN', loginId, ...fields}});

  if (existing) await prisma.session.deleteMany({where: {userId: user.id}});

  await audit({
    actorId: null,
    action: existing ? 'superAdmin.reset' : 'superAdmin.create',
    entity: 'User',
    entityId: user.id,
    after: {loginId, via: 'cli'},
  });
  await prisma.$disconnect();

  process.stdout.write(
    `\n${existing ? 'Reset' : 'Created'} super admin ${loginId}.\n\n` +
      `    Password: ${password}\n\n` +
      'This password is shown once and is not stored anywhere readable. Sign in at\n' +
      '/sa/login with it and a code from the app; you will be asked to choose a new\n' +
      'password straight away. Clear this terminal afterwards.\n',
  );
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});
