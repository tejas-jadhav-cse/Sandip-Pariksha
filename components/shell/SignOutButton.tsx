'use client';

import {useState, useTransition} from 'react';
import {useTranslations} from 'next-intl';
import {LogOut} from 'lucide-react';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Button} from '@astryxdesign/core/Button';
import {signOut} from '@/lib/auth/actions';
import type {NavRole} from './nav-items';

/**
 * Sign out, in red, behind a question (v2 §2).
 *
 * Astryx's AlertDialog puts focus on Cancel and makes the action destructive,
 * which is exactly the ask: a stray click in the sidebar costs nothing, and
 * Esc or Cancel leave everything as it was.
 *
 * It only exists inside the role shell. The exam screen and the live lobby
 * live in the chrome-free `(exam)` group, so there is no sign-out to press
 * during a timed paper (tests/e2e/sign-out.desktop.spec.ts checks that).
 */
export function SignOutButton({role, isWide = false}: {role: NavRole; isWide?: boolean}) {
  const t = useTranslations('common');
  const [isOpen, setIsOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <>
      <Button
        variant="destructive"
        size={isWide ? 'lg' : 'sm'}
        width={isWide ? '100%' : undefined}
        icon={<LogOut size={16} />}
        label={t('signOut')}
        onClick={() => setIsOpen(true)}
      />
      <AlertDialog
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        title={t('signOutTitle')}
        description={role === 'student' ? t('signOutBodyStudent') : t('signOutBodyStaff')}
        cancelLabel={t('cancel')}
        actionLabel={t('signOut')}
        isActionLoading={pending}
        onAction={() => startTransition(() => signOut())}
      />
    </>
  );
}
