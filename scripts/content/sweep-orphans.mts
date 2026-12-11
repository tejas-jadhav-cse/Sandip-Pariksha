import {prisma} from '../../lib/prisma';
import {deleteObject, listKeys} from '../../lib/s3';

/**
 * Finds stored content files no `ContentItem` row points at any more.
 *
 * A migration can drop rows; it cannot reach object storage. Removing the
 * per-concept mind map (D-106) deleted its rows and left its PDFs behind, and
 * so would any future removal — so this is the sweep, and it is a separate
 * command on purpose: deleting a teacher's uploads is not something a
 * migration should do while nobody is looking.
 *
 *   pnpm content:sweep-orphans            # lists what is unreferenced
 *   pnpm content:sweep-orphans --delete   # and removes it
 *
 * Listing is the default because the answer is the interesting part. A file
 * that is unreferenced because a row was deleted is rubbish; a file that is
 * unreferenced because a *migration went wrong* is evidence, and deleting it
 * by reflex would destroy the only copy.
 */

const PREFIX = 'content/';
const remove = process.argv.includes('--delete');

const keys = await listKeys(PREFIX);
const referenced = new Set(
  (await prisma.contentItem.findMany({select: {fileKey: true}})).map((row) => row.fileKey),
);

const orphans = keys.filter((key) => !referenced.has(key));

console.log(`${keys.length} stored, ${referenced.size} referenced, ${orphans.length} orphaned.`);

if (orphans.length === 0) {
  console.log('Nothing to sweep.');
} else {
  for (const key of orphans) console.log(`  ${remove ? 'deleting' : 'orphan  '} ${key}`);

  if (remove) {
    let gone = 0;
    for (const key of orphans) {
      try {
        await deleteObject(key);
        gone += 1;
      } catch (error: unknown) {
        console.error(
          `  could not delete ${key}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
    console.log(`\nDeleted ${gone} of ${orphans.length}.`);
  } else {
    console.log('\nRun again with --delete to remove them.');
  }
}

await prisma.$disconnect();
process.exit(0);
