'use client';

import {useTranslations} from 'next-intl';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Divider} from '@astryxdesign/core/Divider';
import {Link} from '@astryxdesign/core/Link';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {CREATOR, CREATOR_LINKEDIN, ROADMAP_CREDITS} from '@/lib/credits';
import searchStyles from '@/components/search/SearchPalette.module.css';

/**
 * About, as a pop-up over the current page (like the search palette) instead
 * of leaving for /about. Same rows as the public /about page, which stays for
 * the sign-in screen.
 */
export function AboutDialog({
  isOpen,
  onOpenChange,
  appName,
  collegeName,
  version,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  appName: string;
  collegeName: string;
  version: string;
}) {
  const t = useTranslations('about');
  const [first, second] = ROADMAP_CREDITS;

  const rows: [string, React.ReactNode][] = [
    [
      t('version'),
      <Text key="v" type="code">
        {version}
      </Text>,
    ],
    [
      t('creator'),
      <Link key="c" href={CREATOR_LINKEDIN} target="_blank" rel="noopener noreferrer">
        {CREATOR} · LinkedIn
      </Link>,
    ],
    [t('roadmaps'), t('roadmapNames', {first, second})],
    [t('college'), collegeName],
  ];

  return (
    // Blurs the page behind, like the search pop-up (owner, 21 Dec 2026, D-162).
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      width={440}
      className={searchStyles.palette}
    >
      <DialogHeader title={t('title')} subtitle={appName} onOpenChange={onOpenChange} />
      <Stack gap={3} padding={4}>
        {rows.map(([label, value], index) => (
          <Stack key={label} gap={3}>
            {index > 0 ? <Divider /> : null}
            <HStack hAlign="between" vAlign="center" gap={3}>
              <Text color="secondary">{label}</Text>
              <Text weight="medium">{value}</Text>
            </HStack>
          </Stack>
        ))}
      </Stack>
    </Dialog>
  );
}
