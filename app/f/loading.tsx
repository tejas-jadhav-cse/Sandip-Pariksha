import {getTranslations} from 'next-intl/server';
import {PageSkeleton} from '@/components/shell/PageSkeleton';

/** A skeleton of the page, not a spinner, while its data loads (D-120). */
export default async function Loading() {
  const t = await getTranslations('common');
  return <PageSkeleton label={t('loading')} />;
}
