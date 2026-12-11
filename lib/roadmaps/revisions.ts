/**
 * Swapping one revision of a roadmap for the next (M10A §3 step 6).
 *
 * A teacher replacing a poster is two things happening to one row, and the
 * order matters more than it looks:
 *
 *   1. the new revision goes LIVE;
 *   2. **only then** are the old revision's files swept away.
 *
 * The other order has a window — however short — where the row points at a
 * revision whose files are already gone, and every student mid-page gets a
 * broken roadmap instead of the old one. Done this way, the worst case is
 * some orphaned objects, which cost storage and nothing else.
 *
 * A student still holding a ticket for the old revision is fine either way:
 * the origin answers 404 for a file that is not there, the viewer reloads,
 * and the reload asks the app for a ticket to the revision that is now live.
 *
 * Injected storage rather than imported, so the rule can be tested without
 * one.
 */

export interface RevisionStorage {
  list: (prefix: string) => Promise<string[]>;
  remove: (key: string) => Promise<void>;
}

export interface ReplaceRevisionInput {
  assetId: string;
  /** The revision being retired, or null on a first upload. */
  previousRevision: number | null;
  /** Called first. Anything it throws stops the sweep. */
  goLive: () => Promise<void>;
  storage: RevisionStorage;
}

export interface ReplaceRevisionResult {
  live: boolean;
  deleted: number;
  /** Files the sweep could not remove. Orphans, not failures. */
  leftBehind: string[];
}

export function revisionPrefix(assetId: string, revision: number): string {
  return `roadmaps/${assetId}/${revision}/`;
}

export async function replaceRevision(input: ReplaceRevisionInput): Promise<ReplaceRevisionResult> {
  // If this throws, nothing has been deleted and the old revision is still
  // the live one — which is the right thing to be left with.
  await input.goLive();

  if (input.previousRevision === null) return {live: true, deleted: 0, leftBehind: []};

  const prefix = revisionPrefix(input.assetId, input.previousRevision);
  let keys: string[];
  try {
    keys = await input.storage.list(prefix);
  } catch {
    // The swap has happened; a sweep that cannot even list is left for later.
    return {live: true, deleted: 0, leftBehind: []};
  }

  let deleted = 0;
  const leftBehind: string[] = [];
  for (const key of keys) {
    // A listing that wandered outside the revision is not something to act
    // on: deleting by a key we did not construct is how the wrong thing goes.
    if (!key.startsWith(prefix)) {
      leftBehind.push(key);
      continue;
    }
    try {
      await input.storage.remove(key);
      deleted += 1;
    } catch {
      leftBehind.push(key);
    }
  }

  return {live: true, deleted, leftBehind};
}
