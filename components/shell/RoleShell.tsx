'use client';

import Link from 'next/link';
import {useState} from 'react';
import {usePathname} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AppShell} from '@astryxdesign/core/AppShell';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {LayerProvider} from '@astryxdesign/core/Layer';
import {Info, KeyRound, Search} from 'lucide-react';
import {Button} from '@astryxdesign/core/Button';
import {SideNav, SideNavHeading, SideNavItem, SideNavSection} from '@astryxdesign/core/SideNav';
import {Stack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import {MotionSetting} from '@/components/MotionSetting';
import {ShortcutsDialog} from './ShortcutsDialog';
import {SearchPalette, openSearchPalette} from '@/components/search/SearchPalette';
import {useIsPhone} from '@/components/useIsPhone';
import type {StatusTone} from '@/lib/ui/status-tone';
import {MobileTabs} from './MobileTabs';
import {AboutDialog} from './AboutDialog';
import {SignOutButton} from './SignOutButton';
import {
  FACULTY_MOBILE_TABS,
  NAV_ITEMS,
  STUDENT_MOBILE_TABS,
  selectedHref,
  type NavRole,
} from './nav-items';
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
 *
 * `badges` are the faculty sidebar's counts (spec §12.3: live exams, Q7/Q8
 * waiting, flags to review), keyed by the item's href and read by the layout.
 */

export type NavBadgeVariant = 'neutral' | 'red' | 'yellow';
export type NavBadges = Partial<Record<string, {label: string; variant: NavBadgeVariant}>>;

/** The phone's bottom tab bar is this tall (MobileTabs.module.css), so
 * toasts and popovers keep clear of it. */
const TAB_BAR_HEIGHT = 72;
export function RoleShell({
  role,
  user,
  appName,
  collegeName,
  version,
  banner,
  badges,
  children,
}: {
  role: NavRole;
  user?: {
    name: string;
    loginId: string;
    /** Students: "12th Science · Division A" and the course badge (spec §12.2). */
    classLine?: string;
    course?: {label: string; variant: StatusTone};
  };
  badges?: NavBadges;
  /** From lib/branding.ts, resolved by the layout (Phase 2 §G1.3). */
  appName: string;
  /** `displayCollegeName` (lib/branding.ts): the setting, or its translation. */
  collegeName: string;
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

  const isPhone = useIsPhone();
  const items = NAV_ITEMS[role];
  const selected = selectedHref(items, pathname);
  const mobileTabs =
    role === 'student' ? STUDENT_MOBILE_TABS : role === 'faculty' ? FACULTY_MOBILE_TABS : null;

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
              // The phone's top bar is one 48px row: a second line spilled
              // under it and over the page.
              subheading={isPhone ? undefined : collegeName}
            />
          }
          // Search was only reachable from Home's bar or a keyboard shortcut a
          // phone does not have; here it is on every page and in the phone menu.
          topContent={
            role === 'student' ? (
              <Stack paddingInline={2}>
                <Button
                  variant="secondary"
                  icon={<Search size={16} aria-hidden="true" />}
                  label={tCommon('search')}
                  onClick={openSearchPalette}
                />
              </Stack>
            ) : undefined
          }
          footer={
            <Stack padding={2}>
              {/* A card, so who is signed in reads as a profile card apart from
                  the nav background — flat, as the owner wants no shadows. */}
              <Card padding={3}>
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
                      {user.classLine ? (
                        <Text type="supporting" color="secondary" display="block">
                          {user.classLine}
                        </Text>
                      ) : null}
                      {user.course ? (
                        <Stack paddingBlockStart={1}>
                          <Badge variant={user.course.variant} label={user.course.label} />
                        </Stack>
                      ) : null}
                    </Stack>
                  ) : null}

                  {/* Own lines: side by side they wrapped in the 240px nav. */}
                  <LanguageSwitcher />
                  {/* Reduce motion, for this device (D-153). Faculty and the
                      super admin have no Profile page, so it sits here. */}
                  <MotionSetting />
                  {user ? <SignOutButton role={role} /> : null}
                  {/* The one way to choose your own password after the first
                      sign-in: the page said "from the account menu", and there
                      was no such link. */}
                  {user ? (
                    <Button
                      href="/change-password"
                      variant="ghost"
                      size="sm"
                      icon={<KeyRound size={16} />}
                      label={tCommon('changePassword')}
                    />
                  ) : null}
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
                    collegeName={collegeName}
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
                href={item.href}
                icon={item.icon}
                label={tNav(item.labelKey)}
                isSelected={item.href === selected}
                endContent={
                  badges?.[item.href] ? (
                    <Badge
                      variant={badges[item.href]!.variant}
                      label={badges[item.href]!.label}
                    />
                  ) : undefined
                }
              />
            ))}
          </SideNavSection>
        </SideNav>
      }
    >
      {/* On a phone with a tab bar, toasts and popovers keep clear of it. */}
      <LayerProvider inset={isPhone && mobileTabs ? {blockEnd: TAB_BAR_HEIGHT} : undefined}>
        <VStack className={mobileTabs ? `${styles.column} ${styles.withTabs}` : styles.column}>
          {banner}
          <StackItem size="fill" className={styles.page}>
            {children}
          </StackItem>
        </VStack>
        {mobileTabs ? <MobileTabs items={mobileTabs} role={role} /> : null}
        {role === 'student' ? <SearchPalette /> : null}
        {/* "?" lists the keyboard shortcuts this role has (D-159). */}
        <ShortcutsDialog role={role} />
      </LayerProvider>
    </AppShell>
  );
}
