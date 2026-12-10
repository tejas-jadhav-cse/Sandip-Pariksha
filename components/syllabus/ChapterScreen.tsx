'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {startPracticeAction} from '@/app/s/(app)/practice/actions';
import {ConceptPracticeCard} from '../practice/ConceptPracticeCard';
import {useIsPhone} from '../useIsPhone';
import styles from './ChapterScreen.module.css';
import type {ChapterView, ConceptView, FileView} from './student-types';

/**
 * Chapter and concept — design/StudentChapter.dc.html on a desktop,
 * design/ConceptMobile.dc.html on a phone.
 *
 * Desktop shows the explanation and the mind map together with the quick test
 * under them. A phone has no room for that, so the same three sections become
 * tabs. It is the one layout in this project that cannot be a media query:
 * tabs have to know which section is showing.
 *
 * The quick test is the paper engine's smallest paper: five objective
 * questions from this one concept, checked one at a time (spec §8.1).
 */

type Panel = 'explanation' | 'mindmap' | 'quiz';

export function ChapterScreen({
  chapter,
  streamName,
  initialConceptCode,
}: {
  chapter: ChapterView;
  streamName: string;
  initialConceptCode: string | null;
}) {
  const t = useTranslations('syllabus');
  const isPhone = useIsPhone();

  // The eyebrow names the topic a concept sits under, as the design does —
  // "CONCEPT 3.2.1 · EVENTS" — so the flattened list carries it along.
  const concepts = chapter.topics.flatMap((topic) =>
    topic.concepts.map((entry) => ({...entry, topicName: topic.name})),
  );
  const [conceptCode, setConceptCode] = useState(initialConceptCode ?? concepts[0]?.code ?? '');
  const [panel, setPanel] = useState<Panel>('explanation');

  const concept = concepts.find((entry) => entry.code === conceptCode) ?? concepts[0] ?? null;

  const router = useRouter();
  const [starting, startTransition] = useTransition();

  /** The whole chapter's Q1–Q6, untimed, with the answer after each one. */
  const startChapterTest = () => {
    startTransition(async () => {
      const started = await startPracticeAction({kind: 'CHAPTER', chapterCode: chapter.code});
      if (started.ok) router.push(`/s/practice/run/${started.attemptId}`);
      // A chapter whose bank is short says so on /s/practice, where the card
      // has room for the short cells; here there is only a button.
      else router.push('/s/practice');
    });
  };

  return (
    <Stack gap={5} className={styles.page}>
      <Text color="secondary" type="supporting">
        <Link href="/s/syllabus">{t('breadcrumbSyllabus')}</Link> / {streamName} /{' '}
        {t('breadcrumbChapter', {number: chapter.number})}
      </Text>

      <HStack justify="between" vAlign="end" wrap="wrap" gap={4}>
        <Stack gap={2}>
          <Heading level={1}>
            {t('chapterHeading', {number: chapter.number, name: chapter.name})}
          </Heading>
          <HStack gap={2} vAlign="center" wrap="wrap">
            {chapter.boardMarks > 0 ? (
              <Badge variant="neutral" label={t('boardMarks', {marks: chapter.boardMarks})} />
            ) : null}
            {chapter.sectionBreakdown.length > 0 ? (
              <Text color="secondary" type="supporting">
                {chapter.sectionBreakdown
                  .map((entry) =>
                    entry.optional > 0
                      ? t('sectionMarksOr', {
                          section: entry.section,
                          marks: entry.marks,
                          optional: entry.optional,
                        })
                      : t('sectionMarks', {section: entry.section, marks: entry.marks}),
                  )
                  .join(' · ')}
              </Text>
            ) : null}
          </HStack>
        </Stack>

        <HStack gap={2} wrap="wrap">
          {chapter.mindMap ? (
            <Button
              variant="secondary"
              href={`/api/content/${chapter.mindMap.id}`}
              target="_blank"
              label={t('chapterMindMap')}
            />
          ) : null}
          {chapter.notes ? (
            <Button
              variant="secondary"
              href={`/api/content/${chapter.notes.id}`}
              target="_blank"
              label={t('chapterNotes')}
            />
          ) : null}
          {/* Live since M6 built chapter tests; it was a disabled M4
              placeholder until the engine behind it existed. */}
          <Button
            variant="primary"
            label={t('chapterTest')}
            isDisabled={starting}
            onClick={startChapterTest}
          />
        </HStack>
      </HStack>

      <Stack className={styles.panes}>
        <Card padding={3}>
          <Stack gap={1}>
            <HStack justify="between" vAlign="center" padding={2}>
              <Text weight="semibold">{t('topics')}</Text>
              <Text color="secondary" type="supporting">
                {t('doneOf', {done: chapter.doneCount, total: chapter.conceptCount})}
              </Text>
            </HStack>

            {chapter.topics.map((topic) => (
              <Stack key={topic.id} gap={1}>
                <HStack
                  as="div"
                  vAlign="center"
                  gap={2}
                  className={`${styles.treeRow} ${styles.treeTopic}`}
                >
                  <Stack as="span" className={`${styles.dot} ${styles.dotTodo}`} />
                  <Text color="inherit">
                    {topic.number} {topic.name}
                  </Text>
                </HStack>

                {topic.concepts.map((entry) => (
                  <button
                    key={entry.code}
                    type="button"
                    className={`${styles.treeRow} ${styles.treeConcept} ${
                      entry.code === concept?.code ? styles.treeRowSelected : ''
                    }`}
                    aria-current={entry.code === concept?.code ? 'true' : undefined}
                    onClick={() => {
                      setConceptCode(entry.code);
                      setPanel('explanation');
                    }}
                  >
                    <Stack
                      as="span"
                      className={`${styles.dot} ${
                        entry.state === 'done'
                          ? styles.dotDone
                          : entry.code === concept?.code
                            ? styles.dotNow
                            : styles.dotTodo
                      }`}
                    />
                    <Text color="inherit">{entry.name}</Text>
                  </button>
                ))}
              </Stack>
            ))}
          </Stack>
        </Card>

        {concept ? (
          <ConceptPanel
            concept={concept}
            topicName={concept.topicName}
            isPhone={isPhone}
            panel={panel}
            onPanel={setPanel}
          />
        ) : (
          <Card padding={6}>
            <Text color="secondary">{t('noConcepts')}</Text>
          </Card>
        )}
      </Stack>
    </Stack>
  );
}

function ConceptPanel({
  concept,
  topicName,
  isPhone,
  panel,
  onPanel,
}: {
  concept: ConceptView;
  topicName: string;
  isPhone: boolean;
  panel: Panel;
  onPanel: (panel: Panel) => void;
}) {
  const t = useTranslations('syllabus');

  const showExplanation = !isPhone || panel === 'explanation';
  const showMindMap = !isPhone || panel === 'mindmap';
  const showQuiz = !isPhone || panel === 'quiz';

  return (
    <Stack gap={4}>
      <Stack className={styles.mobileTabs}>
        <SegmentedControl
          label={t('conceptSections')}
          layout="fill"
          value={panel}
          onChange={(value) => onPanel(value as Panel)}
        >
          <SegmentedControlItem value="explanation" label={t('tabExplanation')} />
          <SegmentedControlItem value="mindmap" label={t('tabMindMap')} />
          <SegmentedControlItem value="quiz" label={t('tabQuickTest')} />
        </SegmentedControl>
      </Stack>

      {showExplanation ? (
        <Card padding={6}>
          <Stack gap={3}>
            {/* No bookmark here: a bookmark is a question (spec §7), and it is
                offered on each question in practice and in a review. */}
            <Text color="secondary" type="supporting" weight="semibold">
              {t('conceptEyebrow', {
                number: concept.number,
                topic: topicName.toUpperCase(),
              })}
            </Text>

            <Heading level={2}>{concept.name}</Heading>

            {concept.summary ? (
              <Text>{concept.summary}</Text>
            ) : (
              <Text color="secondary">{t('noSummary')}</Text>
            )}

            {concept.explanation ? (
              <Viewer file={concept.explanation} label={t('explanationViewer')} />
            ) : null}

            {concept.extra ? (
              <HStack>
                <Button
                  variant="ghost"
                  href={`/api/content/${concept.extra.id}`}
                  target="_blank"
                  label={t('extraReading')}
                />
              </HStack>
            ) : null}
          </Stack>
        </Card>
      ) : null}

      {showMindMap ? (
        <Card padding={6}>
          <Stack gap={3}>
            <Heading level={3}>{t('mindMap')}</Heading>
            {concept.mindMap ? (
              <Viewer file={concept.mindMap} label={t('mindMapViewer', {name: concept.name})} />
            ) : (
              <Stack className={styles.viewerEmpty}>
                <Text color="secondary">{t('noMindMap')}</Text>
              </Stack>
            )}
          </Stack>
        </Card>
      ) : null}

      {showQuiz ? <ConceptPracticeCard conceptId={concept.id} conceptName={concept.name} /> : null}
    </Stack>
  );
}

/**
 * The in-app viewer.
 *
 * A PDF goes in an iframe pointed at `/api/content/<id>`, which is where the
 * session check lives — so the browser's own viewer renders it and nothing
 * about the file is reachable without signing in. An image is just an image;
 * the mime comes from the database rather than from sniffing the response,
 * because the element has to be chosen before the bytes arrive.
 *
 * The browser's viewer has a save button, whatever `allowDownload` says. That
 * setting decides whether the route offers an attachment; it was never going
 * to stop a determined student, and the README says so.
 */
function Viewer({file, label}: {file: FileView; label: string}) {
  if (file.mime !== 'application/pdf') {
    // A plain <img>, not next/image: the bytes come from our own route behind
    // a session check, which the image optimiser cannot pass — and if it
    // could, it would keep a private file in a shared cache.
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={styles.viewerImage} src={`/api/content/${file.id}`} alt={label} />;
  }

  return <iframe className={styles.viewer} src={`/api/content/${file.id}`} title={label} />;
}
