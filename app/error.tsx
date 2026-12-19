'use client';

import {useEffect} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {isViewAsRefusal} from '@/lib/auth/view-as-refusal';

export default function GlobalError({error, reset}: {error: Error; reset: () => void}) {
  const t = useTranslations('errors');
  const tViewAs = useTranslations('viewAs');

  useEffect(() => {
    // Never render the raw message: it can carry query or key material.
    console.error(error);
  }, [error]);

  // A button pressed while a super admin is viewing as someone (spec §12.4).
  const isRefused = isViewAsRefusal(error);

  return (
    <Stack padding={6} vAlign="center" hAlign="center" minHeight="100dvh">
      <Card maxWidth={480} padding={6}>
        <Stack gap={3}>
          <Heading level={1}>{isRefused ? tViewAs('refusedTitle') : t('genericTitle')}</Heading>
          <Text color="secondary">{isRefused ? tViewAs('refusedBody') : t('genericBody')}</Text>
          <Button
            variant="primary"
            onClick={reset}
            label={isRefused ? tViewAs('backToPage') : t('retry')}
          />
        </Stack>
      </Card>
    </Stack>
  );
}
