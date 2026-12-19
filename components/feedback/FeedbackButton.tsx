'use client';

import {useEffect, useState, useTransition} from 'react';
import {usePathname} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {MessageSquare} from 'lucide-react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {sendFeedbackAction} from '@/lib/feedback-actions';

/**
 * The pilot Feedback button (Phase 2 §G7, D-140), in every page header that
 * uses the page frame — and so never on the exam screen or in the lobby,
 * which do not.
 *
 * It asks /api/feedback once per page load whether this person is in the
 * pilot, and shows nothing until the answer is yes.
 */

type Audience = 'student' | 'faculty';
let asked: Promise<Audience | null> | null = null;

function audience(): Promise<Audience | null> {
  asked ??= fetch('/api/feedback', {cache: 'no-store'})
    .then((response) => (response.ok ? response.json() : {audience: null}))
    .then((body: {audience?: Audience | null}) => body.audience ?? null)
    .catch(() => null);
  return asked;
}

export function FeedbackButton() {
  const [who, setWho] = useState<Audience | null>(null);
  useEffect(() => {
    let live = true;
    void audience().then((value) => {
      if (live) setWho(value);
    });
    return () => {
      live = false;
    };
  }, []);

  return who ? <FeedbackDialogButton who={who} /> : null;
}

function FeedbackDialogButton({who}: {who: Audience}) {
  const t = useTranslations('feedback');
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState('');
  const [confusing, setConfusing] = useState('');
  const [improve, setImprove] = useState('');
  const [state, setState] = useState<'idle' | 'sent' | 'failed'>('idle');
  const [pending, startTransition] = useTransition();

  const reset = () => {
    setRating('');
    setConfusing('');
    setImprove('');
    setState('idle');
  };

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        icon={<MessageSquare size={16} aria-hidden="true" />}
        label={t('button')}
        onClick={() => {
          reset();
          setOpen(true);
        }}
      />
      <Dialog isOpen={open} onOpenChange={setOpen} purpose="form" width={480}>
        <DialogHeader title={t(`${who}.title`)} subtitle={t(`${who}.subtitle`)} onOpenChange={setOpen} />
        <VStack gap={4} padding={1}>
          {state === 'sent' ? (
            <>
              <Banner status="success" collapsible={false} title={t('thanks')} />
              <HStack justify="end">
                <Button variant="primary" label={t('close')} onClick={() => setOpen(false)} />
              </HStack>
            </>
          ) : (
            <>
              {state === 'failed' ? <Banner status="error" collapsible={false} title={t('failed')} /> : null}
              <VStack gap={2}>
                {/* The control's own label is for screen readers only, so this
                    visible copy is hidden from them: read once, not twice. */}
                <Text weight="medium" aria-hidden="true">
                  {t(`${who}.rating`)}
                </Text>
                <SegmentedControl label={t(`${who}.rating`)} value={rating} onChange={setRating} layout="fill">
                  {['1', '2', '3', '4', '5'].map((value) => (
                    <SegmentedControlItem key={value} value={value} label={value} />
                  ))}
                </SegmentedControl>
                <Text type="supporting" color="secondary">
                  {t('ratingHint')}
                </Text>
              </VStack>
              <TextArea
                label={t(`${who}.confusing`)}
                value={confusing}
                onChange={(value) => setConfusing(value)}
                rows={3}
                maxLength={2000}
                isOptional
              />
              <TextArea
                label={t(`${who}.improve`)}
                value={improve}
                onChange={(value) => setImprove(value)}
                rows={3}
                maxLength={2000}
                isOptional
              />
              <HStack gap={2} justify="end">
                <Button variant="secondary" label={t('cancel')} onClick={() => setOpen(false)} />
                <Button
                  variant="primary"
                  label={pending ? t('sending') : t('send')}
                  isDisabled={pending || rating === ''}
                  onClick={() =>
                    startTransition(async () => {
                      const result = await sendFeedbackAction({
                        rating: Number(rating),
                        confusing,
                        improve,
                        page: pathname,
                      });
                      setState(result.ok ? 'sent' : 'failed');
                    })
                  }
                />
              </HStack>
            </>
          )}
        </VStack>
      </Dialog>
    </>
  );
}
