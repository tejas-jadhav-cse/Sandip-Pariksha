'use client';

import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack} from '@astryxdesign/core/Stack';
import {Token} from '@astryxdesign/core/Token';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import {ChevronRight} from 'lucide-react';
import {useIsPhone} from '@/components/useIsPhone';
import type {ChapterBarView} from './types';

/**
 * "Start a chapter" in Home's Practise tile. Desktop: one compact chip per
 * chapter number, the name in its tooltip and accessible name. A phone has
 * no hover, so a row of bare numbers said nothing there: it gets a list, one
 * row per chapter with its number and name, each a 44px touch target.
 */
export function HomeChapterLinks({chapters}: {chapters: ChapterBarView[]}) {
  const t = useTranslations('home');
  const isPhone = useIsPhone();
  const href = (code: string) => `/s/practice/session?chapter=${encodeURIComponent(code)}`;

  if (isPhone) {
    return (
      <List hasDividers aria-label={t('bento.chapters')}>
        {chapters.map((chapter) => (
          <ListItem
            key={chapter.code}
            href={href(chapter.code)}
            label={chapter.title ?? chapter.name}
            startContent={<Badge variant="neutral" label={String(chapter.number ?? '·')} />}
            endContent={<ChevronRight size={18} aria-hidden="true" />}
          />
        ))}
      </List>
    );
  }

  return (
    <HStack as="nav" aria-label={t('bento.chapters')} gap={2} wrap="wrap">
      {chapters.map((chapter) => {
        const name = t('bento.chapterChip', {
          number: chapter.number ?? '',
          name: chapter.title ?? chapter.name,
        });
        return (
          <Tooltip key={chapter.code} content={name} hasHoverIndication={false}>
            <Token
              label={String(chapter.number ?? chapter.name)}
              aria-label={name}
              href={href(chapter.code)}
            />
          </Tooltip>
        );
      })}
    </HStack>
  );
}
