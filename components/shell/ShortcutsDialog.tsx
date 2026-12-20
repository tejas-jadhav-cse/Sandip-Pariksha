'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {useHotkeys} from '@astryxdesign/core/hooks';
import {Kbd} from '@astryxdesign/core/Kbd';
import {List, ListItem} from '@astryxdesign/core/List';
import {VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';

type Role = 'student' | 'faculty' | 'superAdmin';

/** The shortcuts the app already has, by role (D-159). Nothing new is bound here but "?". */
const SHORTCUTS: Record<Role, {group: string; items: {keys: string; label: string}[]}[]> = {
  student: [
    {
      group: 'general',
      items: [
        {keys: 'mod+k', label: 'search'},
        {keys: '?', label: 'help'},
      ],
    },
    {
      group: 'roadmap',
      items: [
        {keys: '+', label: 'zoomIn'},
        {keys: '-', label: 'zoomOut'},
        {keys: '0', label: 'zoomReset'},
        {keys: 'escape', label: 'closeFocus'},
      ],
    },
  ],
  faculty: [
    {group: 'general', items: [{keys: '?', label: 'help'}]},
    {
      group: 'checking',
      items: [
        {keys: '0', label: 'markDigit'},
        {keys: '.', label: 'markHalf'},
        {keys: '-', label: 'markDown'},
        {keys: '+', label: 'markUp'},
        {keys: 'enter', label: 'markSave'},
      ],
    },
  ],
  superAdmin: [{group: 'general', items: [{keys: '?', label: 'help'}]}],
};

/**
 * "?" opens a list of the keyboard shortcuts this role already has (D-159),
 * on Astryx's useHotkeys, Dialog and Kbd. Typing "?" in a field types it:
 * useHotkeys skips typing targets.
 */
export function ShortcutsDialog({role}: {role: Role}) {
  const t = useTranslations('shortcuts');
  const [isOpen, setIsOpen] = useState(false);
  useHotkeys([{keys: '?', onPress: () => setIsOpen(true)}]);

  return (
    <Dialog isOpen={isOpen} onOpenChange={setIsOpen} width={440}>
      <DialogHeader title={t('title')} />
      <VStack gap={4} padding={1}>
        {SHORTCUTS[role].map((section) => (
          <VStack key={section.group} gap={1}>
            <Text type="label" color="secondary">
              {t(`group.${section.group}`)}
            </Text>
            <List density="compact" hasDividers>
              {section.items.map((item) => (
                <ListItem
                  key={item.keys}
                  label={t(`item.${item.label}`)}
                  endContent={<Kbd keys={item.keys} />}
                />
              ))}
            </List>
          </VStack>
        ))}
      </VStack>
    </Dialog>
  );
}
