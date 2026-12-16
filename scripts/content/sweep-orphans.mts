import {loadDotEnv} from '../../lib/load-dotenv';
import {deleteObject, listKeys} from '../../lib/s3';

/**
 * Removes the files the old content uploads left in object storage.
 *
 * The per-chapter and per-concept PDF slots were removed (D-123), and their
 * table with them. A migration can drop rows; it cannot reach object
 * storage — so this is the sweep, and it is a separate command on purpose:
 * deleting uploads is not something a migration should do while nobody is
 * looking. Every object under `content/` is unreferenced now.
 *
 *   pnpm content:sweep-orphans            # lists what is there
 *   pnpm content:sweep-orphans --delete   # and removes it
 */

loadDotEnv();

const PREFIX = 'content/';
const remove = process.argv.includes('--delete');

const keys = await listKeys(PREFIX);

console.log(`${keys.length} stored under ${PREFIX}, none referenced (D-123).`);

if (keys.length === 0) {
  console.log('Nothing to sweep.');
} else {
  for (const key of keys) console.log(`  ${remove ? 'deleting' : 'orphan  '} ${key}`);

  if (remove) {
    let gone = 0;
    for (const key of keys) {
      try {
        await deleteObject(key);
        gone += 1;
      } catch (error: unknown) {
        console.error(
          `  could not delete ${key}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
    console.log(`\nDeleted ${gone} of ${keys.length}.`);
  } else {
    console.log('\nRun again with --delete to remove them.');
  }
}

process.exit(0);
