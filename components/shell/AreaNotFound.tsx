import Link from 'next/link';
import {useTranslations} from 'next-intl';
import {SearchX} from 'lucide-react';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {PageFrame} from '@/components/layout/PageFrame';

/**
 * "Page not found" inside a role area. The root not-found page is chrome-free,
 * so a student who followed an old link lost the whole menu; this one keeps
 * the sidebar (or the phone's tab bar) and offers the area's home.
 */
export function AreaNotFound({home}: {home: string}) {
  const t = useTranslations('errors');
  return (
    <PageFrame title={t('notFoundTitle')} width="narrow">
      <EmptyState
        icon={<SearchX size={32} />}
        title={t('notFoundBody')}
        description={t('notFoundInArea')}
        actions={<Button as={Link} href={home} variant="primary" label={t('goHome')} />}
      />
    </PageFrame>
  );
}
