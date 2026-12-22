import type {LucideIcon} from 'lucide-react';
import {
  BookOpenCheck,
  CalendarCheck2,
  Check,
  CloudUpload,
  DatabaseBackup,
  FileText,
  Flag,
  Languages,
  Map,
  Maximize,
  Radio,
  Save,
  TimerOff,
} from 'lucide-react';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Collapsible, CollapsibleGroup} from '@astryxdesign/core/Collapsible';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Token} from '@astryxdesign/core/Token';
import {ActivityMapArt} from '@landing/components/ActivityMapArt';
import {BoardFacts} from '@landing/components/BoardFacts';
import {HeroBadge} from '@landing/components/HeroBadge';
import {HeroDots} from '@landing/components/HeroDots';
import {SpotlightTile} from '@landing/components/SpotlightTile';
import {CtaGrain} from '@landing/components/CtaGrain';
import {JoinCode} from '@landing/components/JoinCode';
import {Screenshot} from '@landing/components/Screenshot';
import type {Messages} from '@landing/lib/i18n';
import {format} from '@landing/lib/locale';

/**
 * The landing page's sections, top to bottom (D-167). Server components:
 * only the join box, the header, the language switch and the phone bar ship
 * script. Every colour, size and gap is an Astryx Neutral token
 * (landing/app/landing.css); icons are lucide, one size per context.
 */

export interface Links {
  signIn: string;
  join: string;
  privacy: string;
  help: string;
  about: string;
}

function SectionHeading({
  id,
  eyebrow,
  title,
  line,
}: {
  id: string;
  eyebrow: string;
  title: string;
  line?: string;
}) {
  return (
    <VStack gap={2} className="lp-section-heading">
      <Text type="label" color="secondary">
        {eyebrow}
      </Text>
      <Heading level={2} id={id} textWrap="balance">
        {title}
      </Heading>
      {line ? (
        <Text color="secondary" textWrap="pretty">
          {line}
        </Text>
      ) : null}
    </VStack>
  );
}

/*
 * Lucide icons render straight to SVG here (server components; Astryx's Icon
 * is a client component and cannot take a component from the server). One
 * size per context: 20 px in tiles, 16 px in the faculty list.
 */
function TileIcon({icon: Glyph}: {icon: LucideIcon}) {
  return (
    <span className="lp-tile-icon" aria-hidden="true">
      <Glyph size={20} strokeWidth={1.75} />
    </span>
  );
}

// --- 2. Hero ---------------------------------------------------------------

export function Hero({t, links}: {t: Messages; links: Links}) {
  return (
    <section id="hero" className="lp-hero" aria-labelledby="hero-title">
      <HeroDots />
      <span className="lp-container lp-hero-grid">
        <VStack gap={6} className="lp-hero-text lp-rise">
          <HeroBadge label={t.hero.badge} />
          <Heading
            level={1}
            type="display-1"
            id="hero-title"
            textWrap="balance"
            className="lp-hero-title"
          >
            {t.hero.headline}
          </Heading>
          <Text type="large" weight="normal" color="secondary" textWrap="pretty">
            {t.hero.line}
          </Text>
          <span className="lp-hero-actions lp-touch">
            <span className="lp-hero-signin">
              <Button
                href={links.signIn}
                label={t.common.signIn}
                variant="primary"
                size="lg"
                width="100%"
              />
            </span>
            <JoinCode
              strings={{
                label: t.hero.codeLabel,
                placeholder: t.hero.codePlaceholder,
                hint: t.hero.codeHint,
                submit: t.hero.codeSubmit,
              }}
            />
          </span>
          <BoardFacts facts={t.hero.facts} label={t.hero.factsLabel} />
        </VStack>
        <span className="lp-hero-shot motion-fade-up">
          <Screenshot name="student-home" alt={t.hero.shotAlt} frame="laptop" isPriority />
        </span>
      </span>
    </section>
  );
}

// --- 3. Trust line ---------------------------------------------------------

export function TrustLine({t}: {t: Messages}) {
  return (
    <section className="lp-trust" aria-label={t.trust.label}>
      <ul className="lp-container lp-trust-list">
        {t.trust.items.map((item) => (
          <li key={item}>
            <Text type="supporting" color="secondary">
              {item}
            </Text>
          </li>
        ))}
      </ul>
    </section>
  );
}

// --- 4. Features (bento) ---------------------------------------------------

export function Features({t, links}: {t: Messages; links: Links}) {
  const f = t.features;
  const small: {
    key: string;
    icon: LucideIcon;
    title: string;
    line: string;
    extra?: React.ReactNode;
  }[] = [
    {key: 'mocks', icon: FileText, ...f.mocks},
    {key: 'live', icon: Radio, ...f.live},
    {key: 'roadmaps', icon: Map, ...f.roadmaps},
    {
      key: 'progress',
      icon: CalendarCheck2,
      ...f.progress,
      extra: <ActivityMapArt label={f.progress.mapLabel} />,
    },
    {key: 'language', icon: Languages, ...f.language},
  ];
  return (
    <section
      id="features"
      className="lp-section"
      aria-labelledby="features-title"
      data-motion-inview
    >
      <span className="lp-container">
        <VStack gap={8}>
          <span className="lp-reveal">
            <SectionHeading id="features-title" eyebrow={f.eyebrow} title={f.title} line={f.line} />
          </span>
          <ul className="lp-bento lp-stagger">
            <li className="lp-tile lp-tile-large">
              <SpotlightTile tone="tint">
                <Card variant="transparent" padding={6} height="100%">
                  <VStack gap={5} height="100%">
                    <TileIcon icon={BookOpenCheck} />
                    <VStack gap={2}>
                      <Heading level={3}>{f.practice.title}</Heading>
                      {/* Primary, not secondary: secondary text on the tint
                        falls under 4.5:1 in dark mode. */}
                      <Text color="primary" textWrap="pretty">
                        {f.practice.line}
                      </Text>
                    </VStack>
                    <ul className="lp-chips" aria-label={f.practice.chipsLabel}>
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <li key={n}>
                          <Token label={format(f.practice.chip, {n})} size="lg" />
                        </li>
                      ))}
                    </ul>
                    <span className="lp-tile-cta">
                      <Button href={links.signIn} label={f.practice.cta} variant="secondary" />
                    </span>
                  </VStack>
                </Card>
              </SpotlightTile>
            </li>
            {small.map((tile) => (
              <li key={tile.key} className="lp-tile">
                <SpotlightTile>
                  <Card variant="transparent" padding={6} height="100%">
                    <VStack gap={4}>
                      <TileIcon icon={tile.icon} />
                      <VStack gap={2}>
                        <Heading level={3}>{tile.title}</Heading>
                        <Text color="secondary" textWrap="pretty">
                          {tile.line}
                        </Text>
                      </VStack>
                      {tile.extra}
                    </VStack>
                  </Card>
                </SpotlightTile>
              </li>
            ))}
          </ul>
        </VStack>
      </span>
    </section>
  );
}

// --- 5. How it works -------------------------------------------------------

export function HowItWorks({t}: {t: Messages}) {
  return (
    <section
      id="how-it-works"
      className="lp-section"
      aria-labelledby="how-title"
      data-motion-inview
    >
      <span className="lp-container">
        <VStack gap={8}>
          <span className="lp-reveal">
            <SectionHeading id="how-title" eyebrow={t.how.eyebrow} title={t.how.title} />
          </span>
          <ol className="lp-steps lp-stagger">
            {t.how.steps.map((step, index) => (
              <li key={step.title} className="lp-step">
                <span className="lp-step-number" aria-hidden="true">
                  {index + 1}
                </span>
                <VStack gap={1} className="lp-step-text">
                  <span className="lp-visually-hidden">
                    {format(t.how.stepLabel, {n: index + 1})}
                  </span>
                  <Heading level={3}>{step.title}</Heading>
                  <Text color="secondary" textWrap="pretty">
                    {step.line}
                  </Text>
                </VStack>
              </li>
            ))}
          </ol>
        </VStack>
      </span>
    </section>
  );
}

// --- 6. For faculty --------------------------------------------------------

function PointIcon({icon: Glyph}: {icon: LucideIcon}) {
  return (
    <span className="lp-point-icon" aria-hidden="true">
      <Glyph size={16} strokeWidth={2} />
    </span>
  );
}

const FACULTY_ICONS: LucideIcon[] = [CloudUpload, Radio, Check, Flag, CalendarCheck2];

export function ForFaculty({t, links}: {t: Messages; links: Links}) {
  return (
    <section
      id="for-faculty"
      className="lp-section"
      aria-labelledby="faculty-title"
      data-motion-inview
    >
      <span className="lp-container lp-split">
        <VStack gap={6} className="lp-reveal">
          <SectionHeading
            id="faculty-title"
            eyebrow={t.faculty.eyebrow}
            title={t.faculty.title}
            line={t.faculty.line}
          />
          <ul className="lp-points">
            {t.faculty.points.map((point, index) => (
              <li key={point}>
                <HStack gap={3} vAlign="start">
                  <PointIcon icon={FACULTY_ICONS[index] ?? Check} />
                  <Text>{point}</Text>
                </HStack>
              </li>
            ))}
          </ul>
          <span>
            <Button href={links.signIn} label={t.faculty.signIn} variant="secondary" />
          </span>
        </VStack>
        <span className="lp-reveal">
          <Screenshot name="faculty-questions" alt={t.faculty.shotAlt} frame="window" />
        </span>
      </span>
    </section>
  );
}

// --- 7. Reliable and fair --------------------------------------------------

export function Reliability({t, testedStudents}: {t: Messages; testedStudents: number | null}) {
  const r = t.reliable.items;
  const items: {key: string; icon: LucideIcon; title: string; line: string}[] = [
    {key: 'fullscreen', icon: Maximize, ...r.fullscreen},
    {key: 'autosave', icon: Save, ...r.autosave},
    {key: 'autosubmit', icon: TimerOff, ...r.autosubmit},
    {key: 'flags', icon: Flag, ...r.flags},
    {key: 'backups', icon: DatabaseBackup, ...r.backups},
  ];
  return (
    <section className="lp-section" aria-labelledby="reliable-title" data-motion-inview>
      <span className="lp-container">
        <VStack gap={8}>
          <span className="lp-reveal">
            <SectionHeading
              id="reliable-title"
              eyebrow={t.reliable.eyebrow}
              title={t.reliable.title}
              line={testedStudents ? format(t.reliable.tested, {n: testedStudents}) : undefined}
            />
          </span>
          <ul className="lp-reliable lp-stagger">
            {items.map((item) => (
              <li key={item.key}>
                <VStack gap={3}>
                  <TileIcon icon={item.icon} />
                  <VStack gap={1}>
                    <Heading level={3}>{item.title}</Heading>
                    <Text color="secondary" textWrap="pretty">
                      {item.line}
                    </Text>
                  </VStack>
                </VStack>
              </li>
            ))}
          </ul>
        </VStack>
      </span>
    </section>
  );
}

// --- 8. FAQ ----------------------------------------------------------------

export function Faq({t, links}: {t: Messages; links: Links}) {
  return (
    <section id="faq" className="lp-section" aria-labelledby="faq-title" data-motion-inview>
      <span className="lp-container lp-faq">
        <span className="lp-reveal">
          <SectionHeading id="faq-title" eyebrow={t.faq.eyebrow} title={t.faq.title} />
        </span>
        <span className="lp-reveal">
          <CollapsibleGroup type="single" hasDividers>
            {t.faq.items.map((item, index) => (
              <Collapsible
                key={item.question}
                value={`q${index}`}
                trigger={
                  <Text type="body" weight="semibold">
                    {item.question}
                  </Text>
                }
              >
                <VStack gap={2}>
                  <Text color="secondary" textWrap="pretty">
                    {item.answer}
                  </Text>
                  {'link' in item && item.link ? (
                    <span>
                      <Link href={links.privacy}>{item.link}</Link>
                    </span>
                  ) : null}
                </VStack>
              </Collapsible>
            ))}
          </CollapsibleGroup>
        </span>
      </span>
    </section>
  );
}

// --- 9. Final call to action -----------------------------------------------

export function FinalCta({t, links}: {t: Messages; links: Links}) {
  return (
    <section id="get-started" className="lp-section" aria-labelledby="cta-title" data-motion-inview>
      <span className="lp-container lp-reveal">
        {/* A grainy colour field (React Bits Grainient, D-168) under the card. */}
        <span className="lp-cta-band">
          <CtaGrain />
          <span className="lp-cta-card">
            <Card padding={10}>
              <VStack gap={6} hAlign="center">
                <VStack gap={2} hAlign="center">
                  <Heading level={2} id="cta-title" justify="center">
                    {t.cta.title}
                  </Heading>
                  <Text color="secondary" justify="center" textWrap="balance">
                    {t.cta.line}
                  </Text>
                </VStack>
                <span className="lp-cta-actions lp-touch">
                  <Button href={links.signIn} label={t.common.signIn} variant="primary" size="lg" />
                  <Button
                    href={links.join}
                    label={t.common.joinExam}
                    variant="secondary"
                    size="lg"
                  />
                </span>
              </VStack>
            </Card>
          </span>
        </span>
      </span>
    </section>
  );
}
