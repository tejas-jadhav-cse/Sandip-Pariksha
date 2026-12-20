'use client';

import {useEffect, useState} from 'react';
import {useFormatter, useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {boardVars} from './board';
import {BoardHeader} from './BoardHeader';
import styles from './Board.module.css';
import {enterFullscreen} from './integrity';
import {BOARD_COLOURS} from './layout';
import {BOARD_RULES, integrityRule} from './rules-copy';
import type {ExamIntroView} from './types';

/**
 * The instructions page, before the clock starts — laid out as the board's
 * exam client lays it out (owner, 20 Dec 2026): the blue band, the seat
 * number and name, the date and time in red, one table of colours and
 * rules, "All The Best For Exam !!!!" and a green START EXAM.
 *
 * Our rows are the board's, adjusted to what this app does: the colours,
 * how to move between questions, that answers are saved and restored, the
 * board's answer-writing rules (spec §2.2, which the auto-marker enforces
 * word for word), the integrity rule when it applies, and that the clock
 * starts only at START EXAM.
 *
 * START EXAM enters full screen first, inside the click, because the
 * browser only grants it to a gesture. If it refuses, the exam still opens:
 * a refused `requestFullscreen` is a browser policy, not a student cheating.
 */

export function Instructions({
  intro,
  onStart,
  isStarting,
  problem,
}: {
  intro: ExamIntroView;
  onStart: () => Promise<void>;
  /** The clock has been started and the paper is on its way. */
  isStarting: boolean;
  problem: 'window' | 'failed' | null;
}) {
  const t = useTranslations('exam');
  const tb = useTranslations('exam.board');
  const format = useFormatter();
  const [agreed, setAgreed] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [now, setNow] = useState<Date | null>(null);

  // The date and time, ticking, as the board shows it (set after mount, so
  // the server's render and the browser's agree).
  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const busy = pressed || isStarting;

  const start = () => {
    // Before any await: full screen needs the click's own gesture.
    void enterFullscreen();
    setPressed(true);
    void onStart().finally(() => setPressed(false));
  };

  const duration =
    intro.durationMin === null ? t('untimed') : t('minutes', {minutes: intro.durationMin});

  return (
    <div className={styles.frame} style={boardVars()}>
      <BoardHeader isDemo={intro.board.isDemo} />

      <main className={styles.intro}>
        <div className={styles.introTop}>
          <div className={styles.introWho}>
            <span className={styles.introSeat}>{intro.board.seatNo}</span>
            <span>{intro.studentName}</span>
          </div>
          <div className={styles.introDate} aria-hidden="true">
            {now
              ? format.dateTime(now, {
                  day: 'numeric',
                  month: 'numeric',
                  year: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                  second: '2-digit',
                  timeZone: 'Asia/Kolkata',
                })
              : null}
          </div>
        </div>

        <h1 className={styles.srOnly}>{tb('instructionsTitle')}</h1>

        <table className={styles.introTable}>
          <tbody>
            <tr>
              <td className={styles.introSwatchCell} />
              <td className={styles.notePurple}>{tb('coloursTitle')}</td>
            </tr>
            <tr>
              <td className={styles.introSwatchCell}>
                <span
                  className={styles.introSwatch}
                  style={{background: BOARD_COLOURS.squareOff}}
                  aria-hidden="true"
                />
              </td>
              <td className={styles.notePurple}>{tb('notSubmitted')}</td>
            </tr>
            <tr>
              <td className={styles.introSwatchCell}>
                <span
                  className={styles.introSwatch}
                  style={{background: BOARD_COLOURS.squareOn}}
                  aria-hidden="true"
                />
              </td>
              <td className={styles.notePurple}>{tb('submittedColour')}</td>
            </tr>
            <tr>
              <td />
              <td className={styles.noteRed}>
                <div>
                  {tb('paperLine', {title: intro.title, marks: intro.totalMarks, duration})}
                </div>
                {intro.durationMin !== null ? (
                  <div>{t('clockStartsOnStart', {minutes: intro.durationMin})}</div>
                ) : null}
                <div>{tb('navNote')}</div>
              </td>
            </tr>
            <tr>
              <td />
              <td className={styles.noteGreen}>{tb('restoreNote')}</td>
            </tr>
            <tr>
              <td />
              <td className={styles.notePurple}>
                <div>{t('answerRulesTitle')}</div>
                <ol className={styles.introRules}>
                  {BOARD_RULES.map((rule) => (
                    <li key={rule.key}>
                      {rule.example === null
                        ? t(`boardRules.${rule.key}`)
                        : t.rich(`boardRules.${rule.key}`, {
                            example: () => <code>{rule.example}</code>,
                          })}
                    </li>
                  ))}
                </ol>
              </td>
            </tr>
            {intro.settings.integrity ? (
              <tr>
                <td />
                <td className={styles.noteRed}>
                  <div>{t('examRuleFullScreen')}</div>
                  <div>{integrityRule(t, intro.settings)}</div>
                </td>
              </tr>
            ) : null}
            {intro.hasManual ? (
              <tr>
                <td />
                <td className={styles.notePurple}>
                  {t('examRuleManual', {total: intro.totalMarks})}
                </td>
              </tr>
            ) : null}
            <tr>
              <td />
              <td className={styles.noteRed}>{tb('submitEach')}</td>
            </tr>
            <tr>
              <td />
              <td className={styles.allTheBest}>{tb('allTheBest')}</td>
            </tr>
          </tbody>
        </table>

        {problem ? (
          <div className={styles.introProblem}>
            <Banner
              status="error"
              collapsible={false}
              title={problem === 'window' ? t('beginWindowClosed') : t('beginFailed')}
            />
          </div>
        ) : null}

        <label className={styles.introAgree}>
          <input
            type="checkbox"
            checked={agreed}
            disabled={busy}
            onChange={(event) => setAgreed(event.target.checked)}
          />
          {t('iHaveRead')}
        </label>

        <div className={styles.introStart}>
          <button
            type="button"
            className={styles.startButton}
            onClick={start}
            disabled={!agreed || busy}
            aria-busy={busy || undefined}
          >
            {tb('startExam')}
          </button>
        </div>
      </main>
    </div>
  );
}
