import {RoadmapStatus} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import {prisma} from '../prisma';

/**
 * Who may see a poster's bytes (M10A §11).
 *
 * Asked once, here, rather than written out again in each of the routes that
 * stream a file — the tiles, the minimap, a crop, the original PDF. Four
 * copies of a check is three chances for one of them to drift, and the one
 * that drifts is the one that serves the Science poster to a Commerce class.
 *
 * Two rules, and both matter:
 *  - a student only ever sees a **published** poster, and only one from their
 *    own stream;
 *  - a teacher may see a draft, because reviewing it is the job.
 */

export interface ViewableDocument {
  id: string;
  revision: number;
  status: RoadmapStatus;
  title: string;
  streamId: string;
  dziPrefix: string;
  sourceKey: string;
  minimapKey: string | null;
  thumbKey: string | null;
  width: number;
  height: number;
  imageWidth: number;
  imageHeight: number;
  tileScale: number;
}

export async function documentForViewer(
  user: CurrentUser,
  documentId: string,
): Promise<ViewableDocument | null> {
  const document = await prisma.roadmapDocument.findUnique({
    where: {id: documentId},
    select: {
      id: true,
      revision: true,
      status: true,
      title: true,
      streamId: true,
      dziPrefix: true,
      sourceKey: true,
      minimapKey: true,
      thumbKey: true,
      width: true,
      height: true,
      imageWidth: true,
      imageHeight: true,
      tileScale: true,
      stream: {select: {code: true, standard: {select: {isLive: true}}}},
    },
  });
  if (!document) return null;

  if (user.role === 'STUDENT') {
    const student = user.student;
    if (!student || !student.standardIsLive) return null;
    if (student.streamCode !== document.stream.code) return null;
    if (document.status !== RoadmapStatus.LIVE) return null;
  }

  const {stream: _stream, ...rest} = document;
  return rest;
}
