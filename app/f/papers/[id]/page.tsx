import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {PaperPreviewScreen} from '@/components/papers/PaperPreviewScreen';
import {requireAction} from '@/lib/auth/current-user';
import {paperForPreview} from '@/lib/papers/service';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('paperPreview')};
}
export const dynamic = 'force-dynamic';

/** A model paper, PYQ or live exam paper, read-only, with its answers (D-126). */
export default async function PaperPreviewPage({params}: {params: Promise<{id: string}>}) {
  await requireAction('papers.manage');
  const {id} = await params;
  const paper = await paperForPreview(id);
  if (!paper) notFound();
  return <PaperPreviewScreen paper={paper} />;
}
