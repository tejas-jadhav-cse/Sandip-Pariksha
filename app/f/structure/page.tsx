import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {StructureScreen} from '@/components/structure/StructureScreen';
import type {StructureView} from '@/components/structure/types';
import {requireAction} from '@/lib/auth/current-user';
import {deletePolicy} from '@/lib/structure/delete';
import {structureTree} from '@/lib/structure/service';
import {structureAction} from './actions';

/**
 * School › Class › Course › Subject › Chapter (M10A §7.0).
 *
 * The first screen of the content side: everything a teacher uploads or
 * writes hangs off a subject, and this is where subjects come from. Delete
 * is drawn only on what this person may delete (D-124); the server checks
 * again.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('structure')};
}

export default async function StructurePage() {
  const user = await requireAction('structure.manage');

  const [schools, mayDelete] = await Promise.all([structureTree(), deletePolicy(user)]);
  const view: StructureView = {
    schools: schools.map((school) => ({
      id: school.id,
      code: school.code,
      name: school.name,
      classes: school.classes.map((klass) => ({
        id: klass.id,
        name: klass.name,
        number: klass.number,
        comingSoon: klass.comingSoon,
        canDelete: mayDelete(klass.createdById, school.id),
        courses: klass.courses.map((course) => ({
          id: course.id,
          code: course.code,
          name: course.name,
          students: course.students,
          canDelete: mayDelete(course.createdById, school.id),
          subjects: course.subjects.map((subject) => ({
            id: subject.id,
            name: subject.name,
            code: subject.code,
            archived: subject.archived,
            hasBlueprint: subject.hasBlueprint,
            canDelete: mayDelete(subject.createdById, school.id),
            chapters: subject.chapters.map((chapter) => ({
              id: chapter.id,
              number: chapter.number,
              code: chapter.code,
              name: chapter.name,
              counts: chapter.counts,
              canDelete: mayDelete(chapter.createdById, school.id),
            })),
          })),
        })),
      })),
    })),
  };

  return <StructureScreen view={view} act={structureAction} />;
}
