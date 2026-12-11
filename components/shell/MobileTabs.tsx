'use client';

import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {STUDENT_MOBILE_TABS, selectedHref} from './nav-items';
import styles from './MobileTabs.module.css';

/**
 * The student's bottom tab bar on a phone (spec §12.2,
 * design/StudentHomeMobile.dc.html).
 *
 * Four destinations, because a phone is for learning and practising between
 * classes — exams are desktop-only and live exams need a lab PC, so neither
 * belongs in a thumb-reachable bar.
 *
 * Hidden above the phone breakpoint, where the sidebar is already on screen.
 * It is a plain `nav` rather than Astryx's SideNav because Astryx has no
 * bottom bar, and this is the one place the design asks for one.
 */
export function MobileTabs() {
  const pathname = usePathname();
  const t = useTranslations('nav.student');
  const selected = selectedHref(STUDENT_MOBILE_TABS, pathname);

  return (
    <nav className={styles.bar} aria-label={t('home')}>
      {STUDENT_MOBILE_TABS.map((tab) => {
        const Icon = tab.icon;
        const isSelected = tab.href === selected;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`${styles.tab} ${isSelected ? styles.tabOn : ''}`}
            aria-current={isSelected ? 'page' : undefined}
          >
            <Icon size={22} aria-hidden="true" />
            {t(tab.labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}
