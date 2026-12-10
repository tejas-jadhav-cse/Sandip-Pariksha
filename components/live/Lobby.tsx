'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import type {Socket} from 'socket.io-client';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {EXAM_LAYOUT} from '@/components/exam/layout';
import {enterFullscreen, isFullscreen} from '@/components/exam/integrity';
import {ask, connectLive} from '@/lib/live/client';
import {EVENT, type ExamStarted, type JoinResult} from '@/lib/live/protocol';
import styles from './Live.module.css';

/**
 * The live-exam lobby (design/ExamLobby.dc.html, spec §12.2).
 *
 * A room full of students waiting for one moment. Everything on this screen
 * is there to make that moment work: the device check so a machine that
 * cannot run the paper is found NOW and not at 10:30, the full-screen button
 * so the browser has already been asked, and the board's answer rules because
 * this is the last quiet minute anyone will have to read them.
 *
 * The socket is the only thing that starts the exam. When `exam:started`
 * arrives the screen changes — no polling, no "click here to begin", because
 * every screen in the hall has to turn over together.
 */

type Phase = 'connecting' | 'waiting' | 'refused' | 'starting';

export function Lobby({
  code,
  realtimeUrl,
  student,
}: {
  code: string;
  realtimeUrl: string;
  student: {name: string; prn: string; className: string};
}) {
  const t = useTranslations('lobby');
  const router = useRouter();

  const [phase, setPhase] = useState<Phase>('connecting');
  const [refusal, setRefusal] = useState<string>('not-found');
  const [joined, setJoined] = useState<Extract<JoinResult, {ok: true}> | null>(null);
  const [lab, setLab] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [online, setOnline] = useState(true);

  const socketRef = useRef<Socket | null>(null);

  /** The device facts the teacher sees beside this student's name. */
  const device = useCallback(
    () => ({
      ua: typeof navigator === 'undefined' ? '' : navigator.userAgent,
      screen: typeof window === 'undefined' ? '' : `${window.innerWidth}x${window.innerHeight}`,
      lab: lab.trim() || undefined,
    }),
    [lab],
  );

  useEffect(() => {
    const socket = connectLive(realtimeUrl);
    socketRef.current = socket;

    const join = async () => {
      const result = await ask<JoinResult>(socket, EVENT.lobbyJoin, {
        code,
        device: {
          ua: navigator.userAgent,
          screen: `${window.innerWidth}x${window.innerHeight}`,
        },
      });

      if (!result.ok) {
        setRefusal(result.reason);
        setPhase('refused');
        return;
      }

      setJoined(result);
      // A student who dropped mid-paper and came back is already writing:
      // send them straight on rather than into a lobby that has closed.
      if (result.you.attemptId) {
        router.replace(`/s/exam/${result.you.attemptId}`);
        return;
      }
      setPhase('waiting');
    };

    socket.on('connect', () => {
      setOnline(true);
      void join();
    });
    socket.on('disconnect', () => setOnline(false));
    socket.on('connect_error', () => setOnline(false));

    socket.on(EVENT.examStarted, (payload: ExamStarted) => {
      setPhase('starting');
      // Full screen first, then the paper: the request needs the gesture the
      // student already gave, and failing is not a reason to miss the exam.
      void (async () => {
        if (!isFullscreen()) await enterFullscreen();
        router.replace(`/s/exam/${payload.attemptId}`);
      })();
    });

    return () => {
      socket.removeAllListeners();
      socket.close();
      socketRef.current = null;
    };
  }, [code, realtimeUrl, router]);

  // Tell the teacher which machine this is, once it has been typed.
  useEffect(() => {
    if (phase !== 'waiting' || !lab.trim()) return;
    const id = window.setTimeout(() => {
      void ask(socketRef.current!, EVENT.lobbyJoin, {code, device: device()});
    }, 800);
    return () => window.clearTimeout(id);
  }, [lab, phase, code, device]);

  // The teacher's "not in full screen" tile reads this.
  useEffect(() => {
    const sync = () => setFullscreen(isFullscreen());
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    if (phase !== 'waiting') return;
    const id = window.setInterval(() => {
      socketRef.current?.emit(EVENT.heartbeat, {
        answered: 0,
        total: 0,
        currentSection: null,
        fullscreen: isFullscreen(),
      });
    }, 5000);
    return () => window.clearInterval(id);
  }, [phase]);

  if (phase === 'refused') {
    return <Refused reason={refusal} code={code} />;
  }

  const big = typeof window !== 'undefined' && window.innerWidth >= EXAM_LAYOUT.minWidth;
  const checks = [
    {ok: true, label: t('checkBrowser')},
    {
      ok: big,
      label: t('checkScreen', {width: EXAM_LAYOUT.minWidth, height: EXAM_LAYOUT.minHeight}),
    },
    {ok: online, label: online ? t('checkConnection') : t('checkConnectionLost')},
    {ok: fullscreen, label: fullscreen ? t('checkFullscreen') : t('checkFullscreenOff')},
  ];

  return (
    <Stack gap={5} className={styles.lobby}>
      <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap" className={styles.lobbyBar}>
        <Text weight="bold">{t('header')}</Text>
        <Text type="supporting" color="secondary">
          {t('examCode')} <span className={styles.code}>{code}</span>
        </Text>
      </HStack>

      <div className={styles.lobbyGrid}>
        <Stack gap={4}>
          <Card padding={6}>
            <Stack gap={3}>
              <HStack>
                <Badge
                  variant={phase === 'starting' ? 'success' : 'warning'}
                  label={phase === 'starting' ? t('starting') : t('waiting')}
                />
              </HStack>

              <Heading level={1}>{joined?.exam.title ?? t('loading')}</Heading>

              <div className={styles.lobbyTiles}>
                <Tile label={t('marks')} value={String(joined?.exam.totalMarks ?? '—')} />
                <Tile
                  label={t('duration')}
                  value={
                    joined?.exam.durationMin
                      ? t('minutes', {minutes: joined.exam.durationMin})
                      : '—'
                  }
                />
                <Tile label={t('sections')} value={String(joined?.exam.sections ?? '—')} />
                <Tile
                  label={t('scheduled')}
                  value={
                    joined
                      ? new Date(joined.exam.scheduledAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '—'
                  }
                />
              </div>

              <Text color="secondary">{t('blurb')}</Text>
            </Stack>
          </Card>

          <Card padding={6}>
            <Stack gap={3}>
              <Heading level={2}>{t('deviceCheck')}</Heading>
              <div className={styles.checkGrid}>
                {checks.map((check) => (
                  <div
                    key={check.label}
                    className={`${styles.check} ${check.ok ? styles.checkOk : styles.checkWarn}`}
                  >
                    <span aria-hidden="true">{check.ok ? '✓' : '!'}</span>
                    <Text type="supporting">{check.label}</Text>
                  </div>
                ))}
              </div>
              <HStack>
                <Button
                  variant="primary"
                  label={t('enterFullScreen')}
                  isDisabled={fullscreen}
                  onClick={() => void enterFullscreen()}
                />
              </HStack>
            </Stack>
          </Card>
        </Stack>

        <Stack gap={4}>
          <Card padding={5}>
            <Stack gap={3}>
              <HStack gap={3} vAlign="center">
                <div className={styles.avatar} aria-hidden="true">
                  {initials(student.name)}
                </div>
                <Stack gap={0}>
                  <Text weight="semibold">{student.name}</Text>
                  <Text type="supporting" color="secondary">
                    {t('who', {prn: student.prn, className: student.className})}
                  </Text>
                  {joined ? (
                    <Text type="supporting" color="secondary">
                      {t('joinedAt', {
                        at: new Date(joined.you.joinedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                      })}
                    </Text>
                  ) : null}
                </Stack>
              </HStack>

              <TextInput
                label={t('labLabel')}
                value={lab}
                onChange={(value: string) => setLab(value)}
                placeholder={t('labPlaceholder')}
              />
            </Stack>
          </Card>

          <Card padding={5}>
            <Stack gap={2}>
              <Heading level={2}>{t('boardRulesTitle')}</Heading>
              <ol className={styles.rules}>
                {BOARD_RULES.map((rule) => (
                  <li key={rule.key}>
                    <Text type="supporting">
                      {rule.example === null
                        ? t(`boardRules.${rule.key}`)
                        : t.rich(`boardRules.${rule.key}`, {
                            example: () => <code>{rule.example}</code>,
                          })}
                    </Text>
                  </li>
                ))}
              </ol>
            </Stack>
          </Card>

          <Card padding={5}>
            <Stack gap={2}>
              <Heading level={2}>{t('duringTitle')}</Heading>
              <Text color="secondary">{t('duringBlurb')}</Text>
              <CheckboxInput
                label={t('iHaveRead')}
                value={agreed}
                onChange={(value: boolean) => setAgreed(value)}
              />
            </Stack>
          </Card>
        </Stack>
      </div>
    </Stack>
  );
}

/** The board's own notation, never translated and never passed as markup. */
const BOARD_RULES: {key: string; example: string | null}[] = [
  {key: 'rule1', example: 'HTML'},
  {key: 'rule2', example: '<form>'},
  {key: 'rule3', example: '6'},
  {key: 'rule4', example: '#'},
  {key: 'rule5', example: '.jpg'},
  {key: 'rule6', example: null},
  {key: 'rule7', example: 'alt+p'},
];

function Tile({label, value}: {label: string; value: string}) {
  return (
    <Stack gap={0} className={styles.lobbyTile}>
      <Text type="supporting" color="secondary">
        {label}
      </Text>
      <Text size="lg" weight="semibold">
        {value}
      </Text>
    </Stack>
  );
}

function Refused({reason, code}: {reason: string; code: string}) {
  const t = useTranslations('lobby');

  return (
    <div className={styles.refusedPage}>
      <Card padding={6} className={styles.refusedCard}>
        <Stack gap={3} hAlign="center">
          <Heading level={1} justify="center">
            {t(`refused.${reason}.title`)}
          </Heading>
          <Text color="secondary" justify="center">
            {t(`refused.${reason}.body`)}
          </Text>
          <Text type="supporting" color="secondary">
            {t('examCode')} <span className={styles.code}>{code}</span>
          </Text>
          <Button as="a" href="/s" variant="primary" label={t('backHome')} />
        </Stack>
      </Card>
    </div>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase();
}
