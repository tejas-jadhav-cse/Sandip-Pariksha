import type {Metadata} from 'next';
import {getLocale, getTranslations} from 'next-intl/server';
import {Button} from '@astryxdesign/core/Button';
import {BackLink} from '@/components/layout/BackLink';
import {PageFrame} from '@/components/layout/PageFrame';
import {MarkdownDocument} from '@/components/help/MarkdownDocument';
import {getCurrentUser} from '@/lib/auth/current-user';
import {type GuideKey, loadGuide} from '@/lib/guides/documents';
import {homePathFor} from '@/lib/rbac';

/**
 * The guides (Phase 2 §G8, D-141): the student guide and the faculty guide,
 * from docs/guides. Public, so a student who cannot sign in yet can read how
 * to; a signed-in teacher gets the faculty guide first.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common');
  return {title: t('help')};
}

const PDF: Record<GuideKey, Record<'en' | 'mr', string>> = {
  student: {en: '/guides/student-guide-en.pdf', mr: '/guides/student-guide-mr.pdf'},
  faculty: {en: '/guides/faculty-guide.pdf', mr: '/guides/faculty-guide.pdf'},
};

export default async function HelpPage({searchParams}: {searchParams: Promise<{guide?: string}>}) {
  const [t, locale, user, query] = await Promise.all([
    getTranslations('help'),
    getLocale(),
    getCurrentUser(),
    searchParams,
  ]);
  const lang = locale === 'mr' ? 'mr' : 'en';
  const staff = user?.role === 'FACULTY' || user?.role === 'SUPER_ADMIN';
  const guide: GuideKey =
    query.guide === 'faculty' || query.guide === 'student'
      ? query.guide
      : staff
        ? 'faculty'
        : 'student';
  const doc = await loadGuide(guide, lang);
  const other: GuideKey = guide === 'faculty' ? 'student' : 'faculty';

  return (
    <PageFrame
      before={
        <BackLink
          href={user ? homePathFor(user.role) : '/login'}
          label={user ? t('back') : t('toSignIn')}
        />
      }
      title={doc.title}
      subtitle={guide === 'faculty' && lang === 'mr' ? t('englishOnly') : t('subtitle')}
      width="default"
      actions={
        <>
          {/* A signed-in student has no use for the faculty guide. */}
          {user?.role === 'STUDENT' ? null : (
            <Button href={`/help?guide=${other}`} variant="secondary" label={t(`open.${other}`)} />
          )}
          <Button href={PDF[guide][lang]} variant="primary" label={t('pdf')} />
        </>
      }
    >
      <MarkdownDocument blocks={doc.blocks} />
    </PageFrame>
  );
}
