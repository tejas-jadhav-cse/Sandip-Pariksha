'use client';

import Link from 'next/link';
import {useState} from 'react';
import {usePathname} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AppShell} from '@astryxdesign/core/AppShell';
import {Card} from '@astryxdesign/core/Card';
import {Info} from 'lucide-react';
import {Button} from '@astryxdesign/core/Button';
import {SideNav, SideNavHeading, SideNavItem, SideNavSection} from '@astryxdesign/core/SideNav';
import {Stack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import {SearchPalette} from '@/components/search/SearchPalette';
import {MobileTabs} from './MobileTabs';
import {AboutDialog} from './AboutDialog';
import {SignOutButton} from './SignOutButton';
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
  appName,
  version,
  banner,
  children,
}: {
  role: NavRole;
  user?: {name: string; loginId: string};
  /** From lib/branding.ts, resolved by the layout (Phase 2 §G1.3). */
  appName: string;
  /** The running version, for the About pop-up (lib/version.ts). */
  version: string;
  /**
   * A page-wide notice above every page of the area (the faculty area's
   * worker banner). It sits outside the page frame so the frame keeps its
   * own header and scrolling.
   */
  banner?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const tNav = useTranslations(`nav.${role}`);
  const tCommon = useTranslations('common');

  const items = NAV_ITEMS[role];
  const selected = selectedHref(items, pathname);

  return (
    <AppShell
      // Every page is a PageFrame layout that owns its padding (D-137).
      contentPadding={0}
      sideNav={
        <SideNav
          header={
            <SideNavHeading
              as={Link}
              heading={appName}
              headingHref={items[0]?.href ?? '/'}
              subheading={tCommon('collegeName')}
            />
          }
          footer={
            <Stack padding={2}>
              {/* A raised card, so who is signed in reads as a profile card
                  apart from the nav background. */}
              <Card elevation="low" padding={3}>
                <Stack gap={2}>
                  {user ? (
                    <Stack gap={0}>
                      <Text weight="medium" display="block">
                        {user.name}
                      </Text>
                      {/* The super admin's name is their email; printing it twice
                      was clutter (D-120). */}
                      {user.name !== user.loginId ? (
                        <Text type="code" color="secondary" display="block">
                          {user.loginId}
                        </Text>
                      ) : null}
                    </Stack>
                  ) : null}

                  {/* Own lines: side by side they wrapped in the 240px nav. */}
                  <LanguageSwitcher />
                  {user ? <SignOutButton role={role} /> : null}
                  <Button
                    onClick={() => setIsAboutOpen(true)}
                    variant="ghost"
                    size="sm"
                    icon={<Info size={16} />}
                    label={tCommon('about')}
                  />
                  <AboutDialog
                    isOpen={isAboutOpen}
                    onOpenChange={setIsAboutOpen}
                    appName={appName}
                    version={version}
                  />
                </Stack>
              </Card>
            </Stack>
          }
          // Not `collapsible` (the left-sidebar template's): the footer —
          // name, PRN, language, sign out — has no icon form yet, and folded
          // to 48px it was clipped (D-137).
        >
          <SideNavSection title={tCommon('menu')} isHeaderHidden>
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
          </SideNavSection>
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
        <VStack className={styles.column}>
          {banner}
          <StackItem size="fill" className={styles.page}>
            {children}
          </StackItem>
        </VStack>
      )}
    </AppShell>
  );
}
