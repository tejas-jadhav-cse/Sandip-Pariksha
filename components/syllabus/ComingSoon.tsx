import {EmptyState} from '@astryxdesign/core/EmptyState';
import {getTranslations} from 'next-intl/server';
import {Hourglass} from 'lucide-react';
import {PageFrame} from '@/components/layout/PageFrame';

/**
 * What a Std 11 student sees everywhere a content area would be (spec §1, §2.5).
 *
 * Std 11 is built and seeded but not launched: its syllabus changes with
 * Maharashtra's NEP rollout for 2027-28, and will be loaded then as a new
 * version. Until the super admin turns the standard on, every learning page
 * says so rather than showing an empty tree, which would read as a fault.
 *
 * A whole page, in the shared frame (D-137): the Astryx empty state under the
 * page's title.
 */
export async function ComingSoon({
  standardNumber,
  title,
}: {
  standardNumber: number;
  /** The page's own title, so the student still knows where they are. */
  title: string;
}) {
  const t = await getTranslations('syllabus');
  const tCommon = await getTranslations('common');

  return (
    <PageFrame title={title} width="narrow">
      <EmptyState
        icon={<Hourglass size={32} aria-hidden="true" />}
        title={tCommon('comingSoon')}
        description={`${t('comingSoonBody', {standard: standardNumber})} ${t('comingSoonHint')}`}
      />
    </PageFrame>
  );
}
