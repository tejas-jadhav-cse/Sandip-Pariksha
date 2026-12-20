'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {useFormatter, useTranslations} from 'next-intl';
import type {Socket} from 'socket.io-client';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {type DeviceFacts, fitsExam, readDeviceFacts} from '@/components/exam/device';
import {EXAM_LAYOUT, formatClock} from '@/components/exam/layout';
import {enterFullscreen, isFullscreen} from '@/components/exam/integrity';
import {BOARD_RULES, integrityRule} from '@/components/exam/rules-copy';
import {secondsLeftOn} from '@/components/exam/timing';
import {ask, connectLive} from '@/lib/live/client';
import {EVENT, type ExamStarted, type JoinResult} from '@/lib/live/protocol';
import {haptic} from '@/lib/motion/extras/haptics';
import styles from './Live.module.css';

/**
 * The live-exam lobby (design/ExamLobby.dc.html, spec §12.2).
 *
 * A room full of students waiting for one moment. Everything on this screen
 * is there to make that moment work: the device check so a machine that
 * cannot run the paper is found NOW and not at 10:30, full screen as a step
 * they must take (the paper opens in it, and a browser grants it only to a
 * click — the start signal cannot), the countdown, and the board's answer
 * rules because this is the last quiet minute anyone will have to read them.
 *
 * The socket is the only thing that starts the exam. When `exam:started`
 * arrives the screen changes — no polling, no "click here to begin", because
 * every screen in the hall has to turn over together.
 */

type Phase = 'connecting' | 'waiting' | 'refused' | 'starting';

/** How soon before the start a student out of full screen is warned. */
const FULLSCREEN_NAG_SECONDS = 5 * 60;

export function Lobby({
  code,
  realtimeUrl,
  student,
  rules,
  college,
}: {
  code: string;
  realtimeUrl: string;
  student: {name: string; prn: string; className: string};
  /** The exam's own integrity rules, so the copy says what will happen. */
  rules: {warningLimit: number; autoSubmitOnLimit: boolean};
  college: string;
}) {
  const t = useTranslations('lobby');
  const exam = useTranslations('exam');
  const format = useFormatter();
  const router = useRouter();

  const [phase, setPhase] = useState<Phase>('connecting');
  const [refusal, setRefusal] = useState<string>('not-found');
  const [joined, setJoined] = useState<Extract<JoinResult, {ok: true}> | null>(null);
  const [lab, setLab] = useState('');
  const [labSent, setLabSent] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [online, setOnline] = useState(true);
  const [facts, setFacts] = useState<DeviceFacts | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const socketRef = useRef<Socket | null>(null);

  /** The device facts the teacher sees beside this student's name. */
  const device = useCallback(
    () => ({
      ua: typeof navigator === 'undefined' ? '' : navigator.userAgent,
      // The screen, not the window: what the paper will have in full screen.
      screen: typeof window === 'undefined' ? '' : `${window.screen.width}x${window.screen.height}`,
      lab: lab.trim() || undefined,
    }),
    [lab],
  );

  useEffect(() => {
    setFacts(readDeviceFacts());
  }, []);

  useEffect(() => {
    const socket = connectLive(realtimeUrl);
    socketRef.current = socket;

    const join = async () => {
      const result = await ask<JoinResult>(socket, EVENT.lobbyJoin, {
        code,
        device: {
          ua: navigator.userAgent,
          screen: `${window.screen.width}x${window.screen.height}`,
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
      haptic(15); // joined the lobby (D-159)
    };

    socket.on('connect', () => {
      setOnline(true);
      void join();
    });
    socket.on('disconnect', () => setOnline(false));
    socket.on('connect_error', () => setOnline(false));

    socket.on(EVENT.examStarted, (payload: ExamStarted) => {
      setPhase('starting');
      haptic(30); // the exam is starting (D-159)
      // Full screen first, then the paper. Without the student's own click
      // the browser usually refuses — which is why "Enter full screen" is a
      // step in the lobby — and failing is not a reason to miss the exam: the
      // paper then asks for it itself.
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

  // Tell the teacher which machine this is, once it has been typed — and say
  // when it has reached them.
  useEffect(() => {
    if (phase !== 'waiting' || !lab.trim()) return;
    const id = window.setTimeout(() => {
      const sent = lab.trim();
      void ask<JoinResult>(socketRef.current!, EVENT.lobbyJoin, {code, device: device()})
        .then((result) => {
          if (result.ok) setLabSent(sent);
        })
        .catch(() => undefined);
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

  // The countdown to the scheduled start, by the server's clock.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Measured against the time the join answered: `now` moves on, the offset
  // between the two clocks does not.
  const clock = useJoinedAt(joined);

  if (phase === 'refused') {
    return <Refused reason={refusal} code={code} />;
  }

  const toStart = joined ? secondsLeftOn(joined.exam.scheduledAt, clock.offset, now) : null;

  const pointerOk = facts ? !facts.coarsePointer && facts.finePointer : true;
  const screenOk = facts ? fitsExam({...facts, coarsePointer: false, finePointer: true}) : true;

  const checks = [
    {ok: pointerOk, label: pointerOk ? t('checkBrowser') : t('checkBrowserTouch')},
    {
      ok: screenOk,
      label: facts
        ? t('checkScreenSize', {
            width: facts.screenWidth,
            height: facts.screenHeight,
            minWidth: EXAM_LAYOUT.minWidth,
            minHeight: EXAM_LAYOUT.minHeight,
          })
        : t('checkScreen', {width: EXAM_LAYOUT.minWidth, height: EXAM_LAYOUT.minHeight}),
    },
    {ok: online, label: online ? t('checkConnection') : t('checkConnectionLost')},
    {ok: fullscreen, label: fullscreen ? t('checkFullscreen') : t('checkFullscreenOff')},
  ];

  const startingSoon = toStart !== null && toStart <= FULLSCREEN_NAG_SECONDS;
  const at = (value: string) =>
    format.dateTime(new Date(value), {hour: 'numeric', minute: '2-digit'});

  return (
    <Stack gap={5} className={styles.lobby}>
      <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap" className={styles.lobbyBar}>
        <Text weight="bold">{t('header', {college})}</Text>
        <Text type="supporting" color="secondary">
          {t('examCode')} <span className={styles.code}>{code}</span>
        </Text>
      </HStack>

      {!online ? (
        <Banner
          status="error"
          role="alert"
          collapsible={false}
          title={t('connectionLostTitle')}
          description={t('connectionLostBody')}
        />
      ) : null}

      {phase === 'waiting' && !fullscreen && startingSoon ? (
        <Banner
          status="warning"
          role="alert"
          collapsible={false}
          title={t('fullscreenNag')}
          endContent={
            <Button
              size="sm"
              variant="primary"
              label={t('enterFullScreen')}
              onClick={() => void enterFullscreen()}
            />
          }
        />
      ) : null}

      <div className={styles.lobbyGrid}>
        <Stack gap={4}>
          <Card padding={6}>
            <Stack gap={3}>
              <HStack>
                {/* Waiting breathes, calmly; starting holds still (D-156). */}
                <span className={phase === 'starting' ? undefined : 'motion-breathe'}>
                  <Badge
                    variant={phase === 'starting' ? 'success' : 'warning'}
                    label={phase === 'starting' ? t('starting') : t('waiting')}
                  />
                </span>
              </HStack>

              <Heading level={1}>{joined?.exam.title ?? t('loading')}</Heading>

              <div className={styles.lobbyTiles}>
                <Tile
                  label={t('startsIn')}
                  value={
                    toStart === null ? '—' : toStart > 0 ? formatClock(toStart) : t('anyMoment')
                  }
                />
                <Tile label={t('marks')} value={String(joined?.exam.totalMarks ?? '—')} />
                <Tile
                  label={t('duration')}
                  value={
                    joined?.exam.durationMin
                      ? t('minutes', {minutes: joined.exam.durationMin})
                      : '—'
                  }
                />
                <Tile label={t('scheduled')} value={joined ? at(joined.exam.scheduledAt) : '—'} />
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
              {fullscreen ? (
                <Text type="supporting" color="secondary">
                  {t('fullscreenReady')}
                </Text>
              ) : (
                <Stack gap={2}>
                  <Text weight="semibold">{t('fullscreenStep')}</Text>
                  <HStack>
                    <Button
                      variant="primary"
                      size="lg"
                      label={t('enterFullScreen')}
                      onClick={() => void enterFullscreen()}
                    />
                  </HStack>
                </Stack>
              )}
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
                      {t('joinedAt', {at: at(joined.you.joinedAt)})}
                    </Text>
                  ) : null}
                </Stack>
              </HStack>

              <TextInput
                label={t('labLabel')}
                value={lab}
                onChange={(value: string) => {
                  setLab(value);
                  setLabSent(null);
                }}
                placeholder={t('labPlaceholder')}
                description={labSent !== null && labSent === lab.trim() ? t('labSent') : undefined}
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
              <Text color="secondary">{integrityRule(exam, rules)}</Text>
              <Text color="secondary">{t('duringCopyPaste')}</Text>
              {/* They ticked "I have read" on the instructions page; asking
                  again here did nothing, so it is only acknowledged. */}
              <Text type="supporting" weight="semibold">
                {t('instructionsAcknowledged')}
              </Text>
            </Stack>
          </Card>
        </Stack>
      </div>
    </Stack>
  );
}

/**
 * The browser's clock against the server's, taken once when the join
 * answered — the server's `serverNow` is old news a second later.
 */
function useJoinedAt(joined: Extract<JoinResult, {ok: true}> | null): {offset: number} {
  const ref = useRef<{serverNow: string; offset: number} | null>(null);
  if (joined && ref.current?.serverNow !== joined.exam.serverNow) {
    ref.current = {
      serverNow: joined.exam.serverNow,
      offset: Date.now() - new Date(joined.exam.serverNow).getTime(),
    };
  }
  return {offset: ref.current?.offset ?? 0};
}

function Tile({label, value}: {label: string; value: string}) {
  return (
    <Stack gap={0} className={styles.lobbyTile}>
      <Text type="supporting" color="secondary">
        {label}
      </Text>
      <Text size="lg" weight="semibold" hasTabularNumbers>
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
          {/* A routed link, not a full page load. */}
          <Button href="/s" variant="primary" label={t('backHome')} />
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
