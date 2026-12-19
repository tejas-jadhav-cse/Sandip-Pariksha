'use client';

import {useTranslations} from 'next-intl';
import {Pagination} from '@astryxdesign/core/Pagination';
import {AppLink} from '@/components/AppLinkProvider';

/**
 * Pages of My progress's results list. Each page is its own address
 * (`?page=2#results`), so a page can be opened in a new tab and the browser's
 * back button walks back through them; the fragment keeps the list in view
 * instead of jumping to the top of the page.
 */
export function ResultsPager({page, pages}: {page: number; pages: number}) {
  const t = useTranslations('progress');
  return (
    <Pagination
      page={page}
      totalPages={pages}
      // The links navigate; nothing else to do on a change.
      onChange={() => undefined}
      getPageHref={(next) => `/s/progress?page=${next}#results`}
      as={AppLink}
      size="sm"
      label={t('resultsPages')}
    />
  );
}
