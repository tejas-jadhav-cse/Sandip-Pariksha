import {requireUser} from '@/lib/auth/current-user';
import {listBookmarks, listMistakes} from '@/lib/attempts/bookmarks';
import {studentContext} from '@/lib/attempts/context';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {BookmarksScreen, type SavedQuestionView} from '@/components/practice/BookmarksScreen';

/** Bookmarks and mistakes (spec §12.2). */

export const dynamic = 'force-dynamic';

export default async function BookmarksPage() {
  const user = await requireUser('/s/bookmarks');

  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return <ComingSoon standardNumber={user.student?.standardNumber ?? 11} />;
  }

  const [bookmarks, mistakes] = await Promise.all([listBookmarks(user), listMistakes(user)]);

  const view = (question: SavedQuestionView): SavedQuestionView => ({
    questionId: question.questionId,
    type: question.type,
    body: question.body,
    marks: question.marks,
    conceptCode: question.conceptCode,
    conceptName: question.conceptName,
    chapterCode: question.chapterCode,
    chapterName: question.chapterName,
  });

  return <BookmarksScreen bookmarks={bookmarks.map(view)} mistakes={mistakes.map(view)} />;
}
