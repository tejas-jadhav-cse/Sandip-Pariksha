'use client';

import type {ReactNode} from 'react';
import {useTranslations} from 'next-intl';
import styles from './Board.module.css';

/**
 * The blue band across the top of the board's exam client (owner, 20 Dec
 * 2026): a round emblem, the portal's name in two serif lines, "DEMO" in red
 * on anything that is not a live exam, and — on the exam page — the clock
 * boxes on the right.
 *
 * The emblem is a neutral demo mark, not the board's seal and not the
 * college's logo: the owner asked for neither name on this screen.
 */
export function BoardHeader({isDemo, end}: {isDemo: boolean; end?: ReactNode}) {
  const t = useTranslations('exam.board');
  return (
    <header className={styles.band}>
      <div className={styles.bandBrand}>
        <DemoEmblem label={t('logoAlt')} />
        <div className={styles.bandTitle}>{t('portalName')}</div>
        {isDemo ? <div className={styles.demo}>{t('demo')}</div> : null}
      </div>
      {end ? <div className={styles.bandEnd}>{end}</div> : null}
    </header>
  );
}

/** A plain round seal: two rings, a monitor and "IT". */
function DemoEmblem({label}: {label: string}) {
  return (
    <svg className={styles.emblem} viewBox="0 0 64 64" role="img" aria-label={label}>
      <circle cx="32" cy="32" r="31" fill="#F2C14E" />
      <circle cx="32" cy="32" r="27" fill="#1E2F78" />
      <circle cx="32" cy="32" r="22" fill="#FBEFC6" />
      <rect x="20" y="20" width="24" height="16" rx="2" fill="#1E2F78" />
      <rect x="22.5" y="22.5" width="19" height="11" rx="1" fill="#FBEFC6" />
      <rect x="29" y="36" width="6" height="4" fill="#1E2F78" />
      <rect x="24" y="40" width="16" height="2.5" rx="1" fill="#1E2F78" />
      <text
        x="32"
        y="31.5"
        textAnchor="middle"
        fontSize="8"
        fontWeight="700"
        fontFamily="Georgia, 'Times New Roman', serif"
        fill="#1E2F78"
      >
        IT
      </text>
    </svg>
  );
}
