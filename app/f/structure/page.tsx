import {StructureScreen} from '@/components/structure/StructureScreen';
import type {StructureView} from '@/components/structure/types';
import {requireAction} from '@/lib/auth/current-user';
import {structureTree} from '@/lib/structure/service';
import {structureAction} from './actions';

/**
 * School › Class › Course › Subject › Chapter (M10A §7.0).
 *
 * The first screen of the content side: everything a teacher uploads or
 * writes hangs off a subject, and this is where subjects come from.
 */
export default async function StructurePage() {
  await requireAction('structure.manage');

  const schools = await structureTree();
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
        courses: klass.courses.map((course) => ({
          id: course.id,
          code: course.code,
          name: course.name,
          students: course.students,
          subjects: course.subjects.map((subject) => ({
            id: subject.id,
            name: subject.name,
            code: subject.code,
            archived: subject.archived,
            hasBlueprint: subject.hasBlueprint,
            chapters: subject.chapters,
          })),
        })),
      })),
    })),
  };

  return <StructureScreen view={view} act={structureAction} />;
}
