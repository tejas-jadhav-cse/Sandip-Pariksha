/**
 * The seed plan's shape, for the browser.
 *
 * Its own module because the screen is a client component and the service it
 * comes from imports Prisma: a type-only re-export keeps the database out of
 * the bundle while the two sides still agree on what a plan looks like.
 */
export type {ExistingTopic, SeedConcept, SeedTopic, SyllabusDiff} from './seed-syllabus';
export type {SeedPlan, SeedResult} from './seed-service';
