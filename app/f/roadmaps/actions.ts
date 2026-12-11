'use server';

import {revalidatePath} from 'next/cache';
import {requireAction} from '@/lib/auth/current-user';
import {publishRoadmap, unpublishRoadmap} from '@/lib/roadmaps/service';

/** Publishing a reviewed poster (M10A §7.4). Always a click, never automatic. */
export async function publishRoadmapAction(
  documentId: string,
): Promise<{ok: boolean; message?: string}> {
  const user = await requireAction('content.manage');
  const result = await publishRoadmap(user, documentId);

  revalidatePath('/f/roadmaps');
  revalidatePath(`/f/roadmaps/${documentId}/review`);

  if (result.ok) return {ok: true};
  return {
    ok: false,
    message:
      result.reason === 'not-found'
        ? 'That roadmap is no longer here.'
        : 'That roadmap is not ready to publish yet.',
  };
}

export async function unpublishRoadmapAction(documentId: string): Promise<{ok: boolean}> {
  const user = await requireAction('content.manage');
  const result = await unpublishRoadmap(user, documentId);

  revalidatePath('/f/roadmaps');
  revalidatePath(`/f/roadmaps/${documentId}/review`);
  return result;
}
