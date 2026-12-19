import {getTranslations} from 'next-intl/server';
import {Banner} from '@astryxdesign/core/Banner';
import {readWorkerStatus} from '@/lib/worker-health';

/**
 * "Background worker not running" (spec §16).
 *
 * Two audiences. The super admin can fix it, so they get the technical
 * account (D-55, D-56). Faculty cannot restart a service, but it is their
 * live exam that would rely on the web process's own lazy expiry and their
 * roadmap uploads that would wait, so they get what it means for them in
 * plain words and who to tell. Students are not told: there is nothing a
 * student can do and their papers still close.
 *
 * It sits in the faculty layout rather than on one screen so it is on the
 * control room too when M9 builds it — the moment it matters most. It runs
 * the full width above the page frame, as the Banner docs place a page-level
 * notice (D-137).
 */
export async function WorkerBanner({audience}: {audience: 'faculty' | 'admin'}) {
  const status = await readWorkerStatus();
  if (status.alive) return null;

  const t = await getTranslations('admin');

  return (
    <Banner
      status={audience === 'admin' ? 'error' : 'warning'}
      container="section"
      collapsible={false}
      title={audience === 'admin' ? t('workerDownTitle') : t('workerDownFacultyTitle')}
      description={audience === 'admin' ? t('workerDownBody') : t('workerDownFacultyBody')}
    />
  );
}
