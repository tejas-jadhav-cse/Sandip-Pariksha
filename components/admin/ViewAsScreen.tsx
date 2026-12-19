'use client';

import {useState, useTransition} from 'react';
import {useTranslations} from 'next-intl';
import {Eye, Search} from 'lucide-react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {findViewAsTargetAction, startViewAsAction} from '@/app/sa/(admin)/view-as/actions';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import type {ViewAsCandidate} from '@/lib/auth/view-as';

/**
 * View as (spec §6, §12.4): see the app exactly as one student or teacher
 * does, without being able to change anything.
 *
 * Two steps on purpose — find, then start — so the super admin sees whose
 * account it is (name, PRN, class) before anything is recorded against it.
 * Starting reloads the whole page into that person's home, with the red
 * banner on top; Exit in that banner comes back here.
 */

const RULES = ['ruleReadOnly', 'ruleAudit', 'ruleExams', 'ruleEnds'] as const;

export function ViewAsScreen({initial}: {initial: ViewAsCandidate | null}) {
  const t = useTranslations('viewAs');

  const [typed, setTyped] = useState('');
  const [candidate, setCandidate] = useState<ViewAsCandidate | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [isFinding, startFinding] = useTransition();
  const [isStarting, startStarting] = useTransition();

  const find = () =>
    startFinding(async () => {
      setError(null);
      const result = await findViewAsTargetAction(typed);
      if (!result.ok) {
        setCandidate(null);
        setError(t(`error.${result.messageKey}`));
        return;
      }
      setCandidate(result.candidate);
    });

  const start = (person: ViewAsCandidate) =>
    startStarting(async () => {
      setError(null);
      const result = await startViewAsAction(person.userId);
      if (!result.ok) {
        setError(t(`refusal.${result.messageKey}`));
        return;
      }
      // A full page load, not a router push: nothing cached as the super
      // admin should carry over into the other person's pages.
      window.location.assign(result.href);
    });

  return (
    <PageFrame width="narrow" title={t('title')} subtitle={t('subtitle')}>
      <Card padding={4}>
        <VStack gap={3}>
          <TextInput
            label={t('loginLabel')}
            description={t('loginHint')}
            value={typed}
            onChange={setTyped}
            onEnter={find}
            autoComplete="off"
            hasSpellCheck={false}
            autoCapitalize="characters"
          />
          <HStack hAlign="end">
            <Button
              variant="secondary"
              icon={<Search size={16} aria-hidden="true" />}
              label={t('find')}
              isLoading={isFinding}
              isDisabled={typed.trim().length === 0}
              onClick={find}
            />
          </HStack>
        </VStack>
      </Card>

      {error ? <Banner status="error" collapsible={false} title={error} /> : null}

      {candidate ? (
        <Card padding={4}>
          <VStack gap={4}>
            <VStack gap={1}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Heading level={2}>{candidate.name}</Heading>
                <Badge variant="neutral" label={t(`role.${candidate.role}`)} />
              </HStack>
              <Text type="code" color="secondary" display="block">
                {candidate.loginId}
              </Text>
              {candidate.student ? (
                <Text type="supporting" color="secondary" display="block">
                  {t('classLine', {
                    standard: candidate.student.standardNumber,
                    stream: candidate.student.streamName,
                    division: candidate.student.division,
                  })}
                </Text>
              ) : null}
            </VStack>

            {candidate.refusal ? (
              <Banner
                status="warning"
                collapsible={false}
                title={t(`refusal.${candidate.refusal}`)}
              />
            ) : null}

            <HStack hAlign="end">
              <Button
                variant="primary"
                icon={<Eye size={16} aria-hidden="true" />}
                label={t('start', {name: candidate.name})}
                isLoading={isStarting}
                isDisabled={candidate.refusal !== null}
                onClick={() => start(candidate)}
              />
            </HStack>
          </VStack>
        </Card>
      ) : null}

      <PageSection title={t('rulesTitle')}>
        <Card padding={2}>
          <List hasDividers density="compact">
            {RULES.map((rule) => (
              <ListItem key={rule} label={t(rule)} />
            ))}
          </List>
        </Card>
      </PageSection>
    </PageFrame>
  );
}
