/* eslint-disable no-console -- a build script reports to a terminal */
/**
 * Re-renders the fixture posters into the snapshots the extractor tests run
 * against (D-75). Run it when a poster changes:
 *
 *   pnpm exec tsx scripts/roadmaps/snapshot.mts
 */
import {writeFileSync, mkdirSync} from 'node:fs';
import {snapshotPoster} from '../../lib/roadmaps/render';

mkdirSync('fixtures/roadmaps/snapshots', {recursive: true});

for (const [name, file] of [
  ['complete', 'fixtures/roadmaps/XII-Sci-Complete-Syllabus.html'],
  ['ch1', 'fixtures/roadmaps/XII-Sci-Ch1-Advanced-Web-Designing.html'],
] as const) {
  const at = Date.now();
  const snapshot = await snapshotPoster(file);
  writeFileSync(`fixtures/roadmaps/snapshots/${name}.json`, JSON.stringify(snapshot));
  console.log(
    `${name}: ${snapshot.width}x${snapshot.height} · ${snapshot.cards.length} cards · ` +
      `${snapshot.edges.length} edges · ${snapshot.lines.length} lines · ${Date.now() - at} ms`,
  );
  console.log(`  header: ${snapshot.header}`);
  console.log(`  credits: ${snapshot.creditsText?.slice(0, 70)}`);
}
process.exit(0);
