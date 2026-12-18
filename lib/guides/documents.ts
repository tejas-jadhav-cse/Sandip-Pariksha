import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {getBranding} from '../branding';
import {getEnv} from '../env';
import {getSetting} from '../settings';
import {type Block, fill, parse, plain} from './markdown';

/**
 * The guides and the privacy notice, read from docs/ (Phase 2 §G8, D-141).
 *
 * Read from disk on each request: they are a few kilobytes, and a fix to a
 * guide then needs no rebuild of anything but the image (Dockerfile.web
 * copies docs/guides and docs/privacy next to the server).
 */

export type GuideKey = 'faculty' | 'student';
export type Locale = 'en' | 'mr';

const ROOT = join(process.cwd(), 'docs');

function pathFor(doc: GuideKey | 'privacy', locale: Locale): string {
  if (doc === 'faculty') return join(ROOT, 'guides', 'faculty.md');
  if (doc === 'student') return join(ROOT, 'guides', `student.${locale}.md`);
  return join(ROOT, 'privacy', `privacy.${locale}.md`);
}

export interface LoadedDocument {
  title: string;
  /** Everything after the title. */
  blocks: Block[];
}

function split(blocks: Block[]): LoadedDocument {
  const [first, ...rest] = blocks;
  if (first?.kind === 'heading' && first.level === 1) return {title: plain(first.text), blocks: rest};
  return {title: '', blocks};
}

export async function loadGuide(key: GuideKey, locale: Locale): Promise<LoadedDocument> {
  // The faculty guide is written in English only.
  return split(parse(await readFile(pathFor(key, key === 'faculty' ? 'en' : locale), 'utf8')));
}

/** The values the privacy notice quotes, from the settings that enforce them. */
export async function privacyValues(locale: Locale): Promise<Record<string, string | number>> {
  const [branding, integrityMonths, auditMonths, sessionHours] = await Promise.all([
    getBranding(),
    getSetting('retention.integrityMonths'),
    getSetting('retention.auditMonths'),
    getSetting('security.sessionTimeoutHours'),
  ]);
  const contact =
    getEnv().PRIVACY_CONTACT ||
    (locale === 'mr'
      ? `${branding.collegeName} चे IT विभाग कार्यालय`
      : `the IT department office, ${branding.collegeName}`);
  return {college: branding.collegeName, integrityMonths, auditMonths, sessionHours, contact};
}

export async function loadPrivacy(locale: Locale): Promise<LoadedDocument> {
  const source = await readFile(pathFor('privacy', locale), 'utf8');
  return split(parse(fill(source, await privacyValues(locale))));
}
