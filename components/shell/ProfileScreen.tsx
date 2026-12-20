'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {Avatar} from '@astryxdesign/core/Avatar';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {
  ChartLine,
  ChevronRight,
  CircleHelp,
  Info,
  KeyRound,
  RadioTower,
} from 'lucide-react';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import {MotionSetting} from '@/components/MotionSetting';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import type {StatusTone} from '@/lib/ui/status-tone';
import {AboutDialog} from './AboutDialog';
import {SignOutButton} from './SignOutButton';

/**
 * The student's Profile tab (app/s/(app)/profile): an identity card, then
 * the pages that are not tabs, then the account. Rows are an Astryx List of
 * links (dense data is rows, not cards), each with an icon and a chevron.
 */
export function ProfileScreen({
  name,
  loginId,
  classLine,
  course,
  appName,
  collegeName,
  version,
}: {
  name: string;
  loginId: string;
  classLine: string | null;
  course: {label: string; tone: StatusTone} | null;
  appName: string;
  collegeName: string;
  version: string;
}) {
  const t = useTranslations('profilePage');
  const tNav = useTranslations('nav.student');
  const tCommon = useTranslations('common');
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const chevron = <ChevronRight size={18} aria-hidden="true" />;

  return (
    <PageFrame title={t('title')} subtitle={t('subtitle')} width="narrow">
      <Card padding={5}>
        <HStack gap={4} vAlign="center">
          <Avatar name={name} size="lg" tooltip={false} />
          <VStack gap={1}>
            <Heading level={2}>{name}</Heading>
            <Text type="code" color="secondary">
              {loginId}
            </Text>
            {classLine || course ? (
              <HStack gap={2} vAlign="center" wrap="wrap">
                {classLine ? (
                  <Text type="supporting" color="secondary">
                    {classLine}
                  </Text>
                ) : null}
                {course ? <Badge variant={course.tone} label={course.label} /> : null}
              </HStack>
            ) : null}
          </VStack>
        </HStack>
      </Card>

      <PageSection title={t('learning')}>
        <Card padding={1}>
          <List hasDividers>
            <ListItem
              href="/s/progress"
              label={tNav('progress')}
              description={t('progressHint')}
              startContent={<ChartLine size={20} aria-hidden="true" />}
              endContent={chevron}
            />
            <ListItem
              href="/s/live"
              label={tNav('live')}
              description={t('liveHint')}
              startContent={<RadioTower size={20} aria-hidden="true" />}
              endContent={chevron}
            />
          </List>
        </Card>
      </PageSection>

      <PageSection title={t('account')}>
        <Card padding={1}>
          <List hasDividers>
            <ListItem
              href="/change-password"
              label={tCommon('changePassword')}
              description={t('passwordHint')}
              startContent={<KeyRound size={20} aria-hidden="true" />}
              endContent={chevron}
            />
            <ListItem
              href="/help"
              label={t('help')}
              description={t('helpHint')}
              startContent={<CircleHelp size={20} aria-hidden="true" />}
              endContent={chevron}
            />
            <ListItem
              onClick={() => setIsAboutOpen(true)}
              label={tCommon('about')}
              description={t('aboutHint')}
              startContent={<Info size={20} aria-hidden="true" />}
              endContent={chevron}
            />
            <ListItem label={t('language')} endContent={<LanguageSwitcher />} />
            <ListItem
              label={tCommon('motion.label')}
              description={t('motionHint')}
              endContent={<MotionSetting isLabelHidden />}
            />
          </List>
        </Card>
      </PageSection>

      <SignOutButton role="student" isWide />
      <AboutDialog
        isOpen={isAboutOpen}
        onOpenChange={setIsAboutOpen}
        appName={appName}
        collegeName={collegeName}
        version={version}
      />
    </PageFrame>
  );
}
