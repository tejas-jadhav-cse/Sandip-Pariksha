'use client';

import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {LogOut} from 'lucide-react';
import {AppShell} from '@astryxdesign/core/AppShell';
import {Button} from '@astryxdesign/core/Button';
import {SideNav, SideNavHeading, SideNavItem} from '@astryxdesign/core/SideNav';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import {signOut} from '@/lib/auth/actions';
import {SearchPalette} from '@/components/search/SearchPalette';
import {MobileTabs} from './MobileTabs';
import {NAV_ITEMS, selectedHref, type NavRole} from './nav-items';
import styles from './RoleShell.module.css';

/**
 * Sidebar + content frame shared by the student, faculty and super-admin
 * areas (spec §12.2–§12.4). The board-style exam screen does NOT use this —
 * it runs chrome-free under app/s/exam.
 *
 * The footer carries who is signed in and the way out, because from M2 there
 * is a session to end. The user is passed down from the layout's own guard
 * rather than read again here: one database read per request, and a client
 * component never queries.
 */
export function RoleShell({
  role,
  user,
  children,
}: {
  role: NavRole;
  user?: {name: string; loginId: string};
  children: React.ReactNode;
}) {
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
            <Stack padding={2} gap={2}>
              {user ? (
                <Stack gap={0}>
                  <Text weight="medium" display="block">
                    {user.name}
                  </Text>
                  <Text type="code" color="secondary" display="block">
                    {user.loginId}
                  </Text>
                </Stack>
              ) : null}

              <HStack justify="between" vAlign="center" gap={2}>
                <LanguageSwitcher />
                {user ? (
                  <form action={signOut}>
                    <Button
                      type="submit"
                      variant="ghost"
                      size="sm"
                      icon={<LogOut size={16} />}
                      label={tCommon('signOut')}
                    />
                  </form>
                ) : null}
              </HStack>
            </Stack>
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
      {role === 'student' ? (
        <>
          <div className={styles.withTabs}>{children}</div>
          <MobileTabs />
          <SearchPalette />
        </>
      ) : (
        children
      )}
    </AppShell>
  );
}
