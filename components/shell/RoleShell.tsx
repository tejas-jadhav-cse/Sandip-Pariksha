'use client';

import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AppShell} from '@astryxdesign/core/AppShell';
import {SideNav, SideNavHeading, SideNavItem} from '@astryxdesign/core/SideNav';
import {HStack} from '@astryxdesign/core/Stack';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import {NAV_ITEMS, selectedHref, type NavRole} from './nav-items';

/**
 * Sidebar + content frame shared by the student, faculty and super-admin
 * areas (spec §12.2–§12.4). The board-style exam screen does NOT use this —
 * it runs chrome-free under app/s/exam.
 */
export function RoleShell({role, children}: {role: NavRole; children: React.ReactNode}) {
  const pathname = usePathname();
  const tNav = useTranslations(`nav.${role}`);
  const tCommon = useTranslations('common');

  const items = NAV_ITEMS[role];
  const selected = selectedHref(items, pathname);

  return (
    <AppShell
      contentPadding={5}
      sideNav={
        <SideNav
          header={
            <SideNavHeading
              as={Link}
              heading={tCommon('appName')}
              headingHref={items[0]?.href ?? '/'}
              subheading={tCommon('collegeName')}
            />
          }
          footer={
            <HStack padding={2}>
              <LanguageSwitcher />
            </HStack>
          }
        >
          {items.map((item) => (
            <SideNavItem
              key={item.href}
              as={Link}
              href={item.href}
              icon={item.icon}
              label={tNav(item.labelKey)}
              isSelected={item.href === selected}
            />
          ))}
        </SideNav>
      }
    >
      {children}
    </AppShell>
  );
}
