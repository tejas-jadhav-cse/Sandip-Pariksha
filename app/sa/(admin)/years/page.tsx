import {requireAction} from '@/lib/auth/current-user';
import {prisma} from '@/lib/prisma';
import {YearsScreen} from '@/components/admin/YearsScreen';
import {createYearAction, setYearStatusAction} from './actions';

/** Academic years (spec §12.4). */
export const dynamic = 'force-dynamic';

export default async function YearsPage() {
  await requireAction('academicYear.manage');

  const years = await prisma.academicYear.findMany({
    orderBy: {label: 'desc'},
    select: {
      id: true,
      label: true,
      status: true,
      _count: {select: {students: true, batches: true}},
    },
  });

  return (
    <YearsScreen
      years={years.map((year) => ({
        id: year.id,
        label: year.label,
        status: year.status,
        students: year._count.students,
        batches: year._count.batches,
      }))}
      create={createYearAction}
      setStatus={setYearStatusAction}
    />
  );
}
