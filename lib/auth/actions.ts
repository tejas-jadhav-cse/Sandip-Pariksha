'use server';

import {redirect} from 'next/navigation';
import {cookies} from 'next/headers';
import {Role, UserStatus} from '@prisma/client';
import {z} from 'zod';
import {prisma} from '../prisma';
import {AUDIT, audit} from '../audit';
import {LOCALE_COOKIE, isLocale} from '../i18n/locales';
import {homePathFor} from '../rbac';
import {getSetting} from '../settings';
import {hashPassword, verifyPassword} from './password';
import {type ChangePasswordState, MIN_PASSWORD_LENGTH, type SignInState} from './policy';
import {getCurrentUser} from './current-user';
import {clearFailedLogins, ipLimitExceeded, lockState, recordFailedLogin} from './lockout';
import {VIEW_AS_COOKIE} from './cookie-names';
import {createSession, destroyAllSessions, destroySession, requestContext} from './session';
import {generateTotpSecret, verifyTotp} from './totp';

/**
 * Sign-in, sign-out and password change (spec §12.1, §16).
 *
 * Every path through here writes an audit entry, and every failure returns the
 * SAME message whether the login id is unknown, the password is wrong or the
 * account is blocked. Telling them apart would let anyone test whether a PRN
 * exists, and PRNs are guessable by design — they run in sequence.
 *
 * The one exception is a locked account: the person genuinely needs to know
 * to come back later, and they can only see it after failing five times, by
 * which point they have already proved they are hammering that account.
 */

const signInSchema = z.object({
  loginId: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(256),
  next: z.string().optional(),
});

/** Only ever follow a same-site path, never an absolute URL from the form. */
function safeNext(next: string | undefined, fallback: string): string {
  if (!next) return fallback;
  // "/\evil.com" is "//evil.com" to a browser, which treats a backslash as
  // a slash (OWASP review, A01).
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return fallback;
  return next;
}

// ---------------------------------------------------------------------------
// Student and faculty
// ---------------------------------------------------------------------------

export async function signIn(_previous: SignInState, formData: FormData): Promise<SignInState> {
  const parsed = signInSchema.safeParse({
    loginId: formData.get('loginId'),
    password: formData.get('password'),
    next: formData.get('next') ?? undefined,
  });
  if (!parsed.success) return {error: 'invalidCredentials'};

  const {loginId, password} = parsed.data;
  const context = await requestContext();

  if (await ipLimitExceeded(context.ip)) {
    await audit({action: AUDIT.loginBlocked, entity: 'User', ip: context.ip, after: {loginId}});
    return {error: 'rateLimited'};
  }

  const user = await prisma.user.findUnique({where: {loginId}});

  // Unknown account: still verify something so the response time does not
  // reveal whether the id exists.
  if (!user || user.deletedAt) {
    await verifyPassword('$argon2id$v=19$m=19456,t=2,p=1$notarealsalt$notarealhash', password);
    await audit({action: AUDIT.loginFailed, entity: 'User', ip: context.ip, after: {loginId}});
    return {error: 'invalidCredentials'};
  }

  // The super admin signs in only at /sa/login, with a code (spec §12.1).
  if (user.role === Role.SUPER_ADMIN) {
    await audit({
      actorId: user.id,
      action: AUDIT.loginFailed,
      entity: 'User',
      entityId: user.id,
      ip: context.ip,
      after: {reason: 'super admin must use /sa/login'},
    });
    return {error: 'invalidCredentials'};
  }

  const lock = lockState(user);
  if (lock.isLocked) {
    await audit({
      actorId: user.id,
      action: AUDIT.loginBlocked,
      entity: 'User',
      entityId: user.id,
      ip: context.ip,
      after: {reason: 'locked'},
    });
    return {error: 'lockedOut', minutesLeft: lock.minutesLeft};
  }

  if (!(await verifyPassword(user.passwordHash, password))) {
    const result = await recordFailedLogin(user);
    await audit({
      actorId: user.id,
      action: result.justLocked ? AUDIT.loginLocked : AUDIT.loginFailed,
      entity: 'User',
      entityId: user.id,
      ip: context.ip,
      after: {failedLogins: user.failedLogins + 1},
    });
    if (result.isLocked) return {error: 'lockedOut', minutesLeft: result.minutesLeft};
    return {error: 'invalidCredentials'};
  }

  if (user.status === UserStatus.BLOCKED) {
    await audit({
      actorId: user.id,
      action: AUDIT.loginBlocked,
      entity: 'User',
      entityId: user.id,
      ip: context.ip,
      after: {reason: 'blocked'},
    });
    return {error: 'blocked'};
  }

  await clearFailedLogins(user.id);
  await createSession(user.id, context);
  await applyUserLanguage(user.uiLanguage);
  await audit({
    actorId: user.id,
    action: AUDIT.loginSuccess,
    entity: 'User',
    entityId: user.id,
    ip: context.ip,
    after: {role: user.role},
  });

  if (user.mustChangePassword) redirect('/change-password');
  redirect(safeNext(parsed.data.next, homePathFor(user.role)));
}

// ---------------------------------------------------------------------------
// Super admin
// ---------------------------------------------------------------------------

const superAdminSchema = signInSchema.extend({
  code: z.string().trim().max(12).optional(),
  /** Set when the form is confirming a freshly generated secret. */
  enrolSecret: z.string().trim().max(64).optional(),
});

export async function signInSuperAdmin(
  _previous: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const parsed = superAdminSchema.safeParse({
    loginId: formData.get('email'),
    password: formData.get('password'),
    code: formData.get('code') ?? undefined,
    enrolSecret: formData.get('enrolSecret') ?? undefined,
  });
  if (!parsed.success) return {error: 'invalidCredentials'};

  const {loginId, password, code, enrolSecret} = parsed.data;
  const context = await requestContext();

  if (await ipLimitExceeded(context.ip)) {
    await audit({action: AUDIT.loginBlocked, entity: 'User', ip: context.ip, after: {loginId}});
    return {error: 'rateLimited'};
  }

  const user = await prisma.user.findUnique({where: {loginId}});
  if (!user || user.deletedAt || user.role !== Role.SUPER_ADMIN) {
    await verifyPassword('$argon2id$v=19$m=19456,t=2,p=1$notarealsalt$notarealhash', password);
    await audit({action: AUDIT.loginFailed, entity: 'User', ip: context.ip, after: {loginId}});
    return {error: 'invalidCredentials'};
  }

  const lock = lockState(user);
  if (lock.isLocked) {
    await audit({
      actorId: user.id,
      action: AUDIT.loginBlocked,
      entity: 'User',
      entityId: user.id,
      ip: context.ip,
      after: {reason: 'locked'},
    });
    return {error: 'lockedOut', minutesLeft: lock.minutesLeft};
  }

  if (!(await verifyPassword(user.passwordHash, password))) {
    const result = await recordFailedLogin(user);
    await audit({
      actorId: user.id,
      action: result.justLocked ? AUDIT.loginLocked : AUDIT.loginFailed,
      entity: 'User',
      entityId: user.id,
      ip: context.ip,
    });
    if (result.isLocked) return {error: 'lockedOut', minutesLeft: result.minutesLeft};
    return {error: 'invalidCredentials'};
  }

  // --- first sign-in: enrol an authenticator app ---------------------------
  if (!user.totpSecret) {
    // Second pass: the person has scanned the QR and typed a code from it.
    if (enrolSecret && code) {
      if (!verifyTotp(enrolSecret, code)) {
        await audit({
          actorId: user.id,
          action: AUDIT.totpFailed,
          entity: 'User',
          entityId: user.id,
          ip: context.ip,
          after: {stage: 'enrolment'},
        });
        return {...(await enrolmentState(loginId, enrolSecret)), error: 'totpInvalid'};
      }

      await prisma.user.update({where: {id: user.id}, data: {totpSecret: enrolSecret}});
      await audit({
        actorId: user.id,
        action: AUDIT.totpEnrolled,
        entity: 'User',
        entityId: user.id,
        ip: context.ip,
      });
    } else {
      // First pass: generate a secret and show the QR. Nothing is stored yet,
      // so an abandoned enrolment leaves the account exactly as it was.
      return enrolmentState(loginId, generateTotpSecret());
    }
  } else {
    if (!code) return {error: 'totpRequired'};
    if (!verifyTotp(user.totpSecret, code)) {
      const result = await recordFailedLogin(user);
      await audit({
        actorId: user.id,
        action: AUDIT.totpFailed,
        entity: 'User',
        entityId: user.id,
        ip: context.ip,
      });
      if (result.isLocked) return {error: 'lockedOut', minutesLeft: result.minutesLeft};
      return {error: 'totpInvalid'};
    }
  }

  if (user.status === UserStatus.BLOCKED) return {error: 'blocked'};

  await clearFailedLogins(user.id);
  await createSession(user.id, context);
  await applyUserLanguage(user.uiLanguage);
  await audit({
    actorId: user.id,
    action: AUDIT.loginSuccess,
    entity: 'User',
    entityId: user.id,
    ip: context.ip,
    after: {role: user.role},
  });

  redirect(homePathFor(Role.SUPER_ADMIN));
}

async function enrolmentState(email: string, secret: string): Promise<SignInState> {
  const {formatSecretForTyping, totpQrSvg} = await import('./totp');
  return {
    enrolment: {
      secretKey: secret,
      typedKey: formatSecretForTyping(secret),
      qrSvg: await totpQrSvg(email, secret),
    },
  };
}

// ---------------------------------------------------------------------------
// Sign out
// ---------------------------------------------------------------------------

export async function signOut(): Promise<never> {
  const context = await requestContext();
  // Signing out ends any view-as too. (While one is running this action is
  // refused like every other write — Exit comes first — so this only ever
  // sweeps up a ticket left behind; it would be dead anyway, being bound to
  // the session that ends here.)
  (await cookies()).delete(VIEW_AS_COOKIE);
  const userId = await destroySession();
  if (userId) {
    await audit({
      actorId: userId,
      action: AUDIT.logout,
      entity: 'User',
      entityId: userId,
      ip: context.ip,
    });
  }
  redirect('/login');
}

// ---------------------------------------------------------------------------
// Change password
// ---------------------------------------------------------------------------

export async function changePassword(
  _previous: ChangePasswordState,
  formData: FormData,
): Promise<ChangePasswordState> {
  const current = String(formData.get('currentPassword') ?? '');
  const next = String(formData.get('newPassword') ?? '');
  const confirm = String(formData.get('confirmPassword') ?? '');

  const me = await getCurrentUser();
  if (!me) return {error: 'notSignedIn'};

  const user = await prisma.user.findUnique({where: {id: me.id}});
  if (!user) return {error: 'notSignedIn'};

  if (!(await verifyPassword(user.passwordHash, current))) {
    await audit({
      actorId: user.id,
      action: AUDIT.loginFailed,
      entity: 'User',
      entityId: user.id,
      after: {reason: 'wrong current password on change'},
    });
    return {error: 'wrongCurrent'};
  }
  if (next.length < MIN_PASSWORD_LENGTH) {
    return {error: 'tooShort', minLength: MIN_PASSWORD_LENGTH};
  }
  if (next !== confirm) return {error: 'mismatch'};
  if (next === current) return {error: 'sameAsOld'};

  await prisma.user.update({
    where: {id: user.id},
    data: {passwordHash: await hashPassword(next), mustChangePassword: false},
  });

  // Every other device is signed out: a password change is how a student
  // reacts to someone else knowing their slip.
  await destroyAllSessions(user.id);
  const context = await requestContext();
  await createSession(user.id, context);

  await audit({
    actorId: user.id,
    action: AUDIT.passwordChanged,
    entity: 'User',
    entityId: user.id,
    ip: context.ip,
  });

  redirect(homePathFor(user.role));
}

// ---------------------------------------------------------------------------
// Interface language
// ---------------------------------------------------------------------------

async function applyUserLanguage(language: string): Promise<void> {
  if (!isLocale(language)) return;
  const jar = await cookies();
  jar.set(LOCALE_COOKIE, language, {path: '/', maxAge: 31_536_000, sameSite: 'lax'});
}

/**
 * Saves the interface language. Signed in, it is stored on the account so the
 * choice follows the person to any lab PC (spec §12.1); signed out, the cookie
 * is all there is.
 */
export async function setLanguage(language: string): Promise<void> {
  if (!isLocale(language)) return;
  await applyUserLanguage(language);

  const me = await getCurrentUser();
  if (!me) return;

  await prisma.user.update({where: {id: me.id}, data: {uiLanguage: language}});
  await audit({
    actorId: me.id,
    action: AUDIT.languageChanged,
    entity: 'User',
    entityId: me.id,
    after: {uiLanguage: language},
  });
}

/** Exposed for the forced-change screen, which needs the policy to explain it. */
export async function passwordPolicy(): Promise<{minLength: number; forcedOnFirstLogin: boolean}> {
  return {
    minLength: MIN_PASSWORD_LENGTH,
    forcedOnFirstLogin: await getSetting('security.forcePasswordChangeOnFirstLogin'),
  };
}
