import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {BatchesScreen} from '@/components/batches/BatchesScreen';
import {requireAction} from '@/lib/auth/current-user';
import {listBatches} from '@/lib/batches/service';
import {prisma} from '@/lib/prisma';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('batches')};
}

/** Batches (spec §12.3): the teaching groups a live exam is run for. */
export default async function BatchesPage() {
  await requireAction('batches.manage');

  const [batches, academicYears, streams] = await Promise.all([
    listBatches(),
    prisma.academicYear.findMany({orderBy: {label: 'desc'}, select: {id: true, label: true}}),
    prisma.stream.findMany({orderBy: {code: 'asc'}, select: {id: true, name: true}}),
  ]);

  return (
    <BatchesScreen
      batches={batches.map((batch) => ({
        id: batch.id,
        name: batch.name,
        academicYearLabel: batch.academicYearLabel,
        streamName: batch.streamName,
        studentCount: batch.studentCount,
      }))}
      options={{academicYears, streams}}
    />
  );
}
