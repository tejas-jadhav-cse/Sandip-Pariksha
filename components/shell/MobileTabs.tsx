'use client';

import {usePathname} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AppLink} from '@/components/AppLinkProvider';
import {selectedHref, type NavItem, type NavRole} from './nav-items';
import styles from './MobileTabs.module.css';

/**
 * The bottom tab bar on a phone (spec §12.2 and §12.3,
 * design/StudentHomeMobile.dc.html, design/FacultyDashboardMobile.dc.html).
 *
 * Four destinations per role. Students: Home, Learn, Practice, Progress — a
 * phone is for learning between classes, while timed papers and live exams
 * need a desktop. Faculty: Dashboard, Students, Live exams, Checking. Every
 * other page is in the menu behind the top bar's button.
 *
 * Hidden from 768px up, where the sidebar is on screen. A plain `nav`, because
 * Astryx has no bottom bar and this is the one place the design asks for one.
 */
export function MobileTabs({items, role}: {items: readonly NavItem[]; role: NavRole}) {
  const pathname = usePathname();
  const t = useTranslations(`nav.${role}`);
  const tCommon = useTranslations('common');
  const selected = selectedHref(items, pathname);

  return (
    <nav className={styles.bar} aria-label={tCommon('mainTabs')}>
      {items.map((tab) => {
        const Icon = tab.icon;
        const isSelected = tab.href === selected;
        return (
          <AppLink
            key={tab.href}
            href={tab.href}
            className={`${styles.tab} ${isSelected ? styles.tabOn : ''}`}
            aria-current={isSelected ? 'page' : undefined}
          >
            <Icon size={22} aria-hidden="true" strokeWidth={isSelected ? 2.5 : 2} />
            {t(tab.labelKey)}
          </AppLink>
        );
      })}
    </nav>
  );
}
