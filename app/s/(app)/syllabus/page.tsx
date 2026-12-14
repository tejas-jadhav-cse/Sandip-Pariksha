import {redirect} from 'next/navigation';

/**
 * The syllabus index, which the roadmap index replaced (M10A §5, D-85).
 *
 * A 308 rather than a rewrite, so a saved link in somebody's browser or notes
 * both end up where the chapters actually are now.
 *
 * **Only the index.** `/s/syllabus/<chapter>` still answers, because it is
 * where a concept's quick test lives and the simplified M10A deliberately
 * gives the roadmap no practise button of its own (D-88): the roadmap is for
 * reading, the chapter page is for practising, and each links to the other.
 * Redirecting a student from a working quick test to a page that has none
 * would be a regression dressed up as progress.
 */
export default function StudentSyllabusIndex(): never {
  redirect('/s/roadmap');
}
