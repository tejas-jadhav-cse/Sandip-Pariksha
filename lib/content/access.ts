import {PubStatus, VersionStatus} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import {prisma} from '../prisma';
import {can} from '../rbac';

/**
 * Who may open an uploaded file.
 *
 * One function, called by the route that serves bytes and by the pages that
 * decide whether to render a viewer at all. Keeping it in one place is the
 * point: a second copy of this rule written slightly differently is how a
 * Commerce student ends up reading the Science notes.
 *
 * The rules, in the order they bite:
 *  1. Nobody signed out gets anything.
 *  2. Faculty and the super admin may open anything, published or not — they
 *     are the ones reviewing it.
 *  3. A student may open a file only when it is PUBLISHED, it hangs off their
 *     own stream, it is in the syllabus version that is currently ACTIVE, and
 *     their standard is live (spec §1: Std 11 shows "Coming soon").
 */

export type ContentRefusal =
  | 'signed-out'
  | 'not-found'
  | 'not-published'
  | 'other-stream'
  | 'old-version'
  | 'standard-not-live';

export interface ServableContent {
  id: string;
  title: string;
  fileKey: string;
  mime: string;
  sizeBytes: number;
  allowDownload: boolean;
  status: PubStatus;
}

export type ContentAccess =
  {ok: true; item: ServableContent} | {ok: false; refusal: ContentRefusal};

export async function contentForViewer(
  user: CurrentUser | null,
  id: string,
): Promise<ContentAccess> {
  if (!user) return {ok: false, refusal: 'signed-out'};

  const item = await prisma.contentItem.findUnique({
    where: {id},
    include: {
      chapter: {include: {version: true}},
      concept: {include: {topic: {include: {chapter: {include: {version: true}}}}}},
    },
  });
  if (!item) return {ok: false, refusal: 'not-found'};

  const servable: ServableContent = {
    id: item.id,
    title: item.title,
    fileKey: item.fileKey,
    mime: item.mime,
    sizeBytes: item.sizeBytes,
    allowDownload: item.allowDownload,
    status: item.status,
  };

  // Faculty and the super admin review drafts; that is the whole job.
  if (can(user, 'content.manage')) return {ok: true, item: servable};

  const student = user.student;
  if (!student) return {ok: false, refusal: 'other-stream'};
  if (!student.standardIsLive) return {ok: false, refusal: 'standard-not-live'};
  if (item.status !== PubStatus.PUBLISHED) return {ok: false, refusal: 'not-published'};

  // A chapter slot hangs off the chapter; a concept slot off concept → topic
  // → chapter. Either way the chapter is what carries the stream.
  const chapter = item.chapter ?? item.concept?.topic.chapter ?? null;
  if (!chapter) return {ok: false, refusal: 'not-found'};

  const stream = await prisma.stream.findUnique({where: {id: chapter.streamId}});
  if (!stream || stream.code !== student.streamCode) {
    return {ok: false, refusal: 'other-stream'};
  }
  if (chapter.version.status !== VersionStatus.ACTIVE) {
    return {ok: false, refusal: 'old-version'};
  }

  return {ok: true, item: servable};
}

/** HTTP status for a refusal — 404 where saying "it exists" would itself leak. */
export function statusForRefusal(refusal: ContentRefusal): number {
  switch (refusal) {
    case 'signed-out':
      return 401;
    case 'not-found':
      return 404;
    default:
      // A student asking for another stream's notes, or for a draft, is told
      // the same thing as one asking for a file that was never there. Whether
      // a particular chapter has notes yet is not theirs to learn by probing.
      return 404;
  }
}
