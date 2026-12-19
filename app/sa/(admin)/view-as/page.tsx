import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {ViewAsScreen} from '@/components/admin/ViewAsScreen';
import {requireAction} from '@/lib/auth/current-user';
import {findViewAsCandidate} from '@/lib/auth/view-as';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('viewAs');
  return {title: t('metaTitle')};
}

export const dynamic = 'force-dynamic';

/**
 * View as (spec §12.4): the super admin types a PRN or a faculty ID, sees who
 * it is, and starts. `?user=<id>` comes from a row's "View as" on Faculty
 * accounts — an opaque id, so no PRN or name ends up in an address.
 *
 * Not in the sidebar (its items are fixed); the Overview page links here.
 */
export default async function ViewAsPage({searchParams}: {searchParams: Promise<{user?: string}>}) {
  const me = await requireAction('user.impersonate');
  const {user} = await searchParams;

  const initial =
    typeof user === 'string' && user.length > 0 && user.length <= 64
      ? await findViewAsCandidate(me, {userId: user})
      : null;

  return <ViewAsScreen initial={initial} />;
}
