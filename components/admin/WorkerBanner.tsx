import {getTranslations} from 'next-intl/server';
import {Banner} from '@astryxdesign/core/Banner';
import {readWorkerStatus} from '@/lib/worker-health';

/**
 * "Background worker not running" (spec §16).
 *
 * Faculty are the people who can act on this: it is their PDF uploads that
 * are not being read, and it is their exam that is relying on the web
 * process's own lazy expiry rather than the job that was supposed to close it
 * (D-55, D-56). Students are not told, because there is nothing a student can
 * do and their papers still close.
 *
 * It sits in the faculty layout rather than on one screen so it is on the
 * control room too when M9 builds it — the moment it matters most. It runs
 * the full width above the page frame, as the Banner docs place a page-level
 * notice (D-137).
 */
export async function WorkerBanner() {
  const status = await readWorkerStatus();
  if (status.alive) return null;

  const t = await getTranslations('admin');

  return (
    <Banner
      status="error"
      container="section"
      collapsible={false}
      title={t('workerDownTitle')}
      description={t('workerDownBody')}
    />
  );
}
