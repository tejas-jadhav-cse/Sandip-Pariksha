import type {Metadata} from 'next';
import {FacultyScreen} from '@/components/faculty/FacultyScreen';
import {requireAction} from '@/lib/auth/current-user';
import {listFaculty} from '@/lib/faculty/service';

export const metadata: Metadata = {title: 'Faculty accounts'};

/** Faculty accounts (spec §12.4) — create, reset passwords, print slips. */
export default async function FacultyAccountsPage() {
  await requireAction('faculty.manage');
  const faculty = await listFaculty();

  return (
    <FacultyScreen
      faculty={faculty.map((person) => ({
        userId: person.userId,
        facultyId: person.facultyId,
        name: person.name,
        email: person.email,
        mobile: person.mobile,
        status: person.status,
        isLocked: person.isLocked,
        lastLoginAt: person.lastLoginAt?.toISOString() ?? null,
      }))}
    />
  );
}
