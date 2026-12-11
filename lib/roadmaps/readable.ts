/**
 * Which roadmaps a student can read (M10A §5, D-93).
 *
 * **Not `status: 'LIVE'`.** `status` describes the last upload attempt, and
 * `revision` describes what is actually published. A teacher who uploads a
 * broken replacement leaves the row FAILED with its previous revision whole
 * and still on disk — that is the promise D-93 makes, that a failed
 * replacement changes nothing a student can see.
 *
 * Filtering on the status breaks exactly that promise: the roadmap the class
 * read this morning vanishes because the teacher's second attempt was missing
 * a font. A revision above zero means something went live once and its files
 * were never swept, which is the real question.
 *
 * PROCESSING is included for the same reason. A replacement being rendered
 * right now has not replaced anything yet.
 */
export const READABLE = {revision: {gt: 0}} as const;
