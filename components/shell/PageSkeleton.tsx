import {Skeleton} from '@astryxdesign/core/Skeleton';
import {Stack} from '@astryxdesign/core/Stack';
import styles from './PageFrame.module.css';

/**
 * What a page looks like while its server data loads (`loading.tsx` in each
 * role area). The shape every screen shares — a title, a line under it, a row
 * of tiles and one large panel — so the swap to real content does not jump.
 * Astryx's Skeleton pulses on its own and stops under reduced motion.
 */
export function PageSkeleton({label}: {label: string}) {
  return (
    <div role="status" aria-live="polite" aria-label={label} className={styles.skeleton}>
      <Stack gap={6}>
        <Stack gap={2}>
          <Skeleton width="min(280px, 70%)" height={32} radius={2} />
          <Skeleton width="min(420px, 90%)" height={20} radius={2} index={1} />
        </Stack>
        <div className={styles.skeletonTiles}>
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} height={112} radius={3} index={index + 2} />
          ))}
        </div>
        <Skeleton height={320} radius={3} index={5} />
      </Stack>
    </div>
  );
}
