import type {Metadata} from 'next';
import {getLocale, getTranslations} from 'next-intl/server';
import {BackLink} from '@/components/layout/BackLink';
import {PageFrame} from '@/components/layout/PageFrame';
import {MarkdownDocument} from '@/components/help/MarkdownDocument';
import {getCurrentUser} from '@/lib/auth/current-user';
import {loadPrivacy} from '@/lib/guides/documents';
import {homePathFor} from '@/lib/rbac';

/**
 * The privacy notice (Phase 2 §G8, D-141), from docs/privacy, with the
 * retention periods filled in from the settings that enforce them. Public:
 * it is linked from the sign-in page.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common');
  return {title: t('privacy')};
}

export default async function PrivacyPage() {
  const [t, locale, user] = await Promise.all([
    getTranslations('help'),
    getLocale(),
    getCurrentUser(),
  ]);
  const doc = await loadPrivacy(locale === 'mr' ? 'mr' : 'en');

  return (
    <PageFrame
      before={
        <BackLink
          href={user ? homePathFor(user.role) : '/login'}
          label={user ? t('back') : t('toSignIn')}
        />
      }
      title={doc.title}
      width="narrow"
    >
      <MarkdownDocument blocks={doc.blocks} />
    </PageFrame>
  );
}
