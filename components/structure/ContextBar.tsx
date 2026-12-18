'use client';

import {useTranslations} from 'next-intl';
import {BreadcrumbItem, Breadcrumbs} from '@astryxdesign/core/Breadcrumbs';

/**
 * Where you are in the tree (M10A §2.1).
 *
 * School › Class › Course › Subject, at the top of every screen whose content
 * belongs to one of them. The structure is the spine of M10A, and a teacher
 * looking at a question bank needs to know which subject's it is before they
 * believe anything on the page — a college runs several courses and will one
 * day run several subjects per course.
 *
 * Presentational on purpose: it takes four strings. The screens that own a
 * course picker keep it; this says what the picker settled on. Astryx
 * `Breadcrumbs` in the page frame's `before` slot, above the title, as the
 * detail-page template places them (D-137). None of the parts is a link: the
 * course tabs are how a teacher moves.
 */
export interface StructureContext {
  school: string;
  className: string;
  course: string;
  subject: string;
}

export function ContextBar({context}: {context: StructureContext}) {
  const t = useTranslations('structure');
  const parts = [context.school, context.className, context.course, context.subject];

  return (
    <Breadcrumbs label={t('whereYouAre')} variant="supporting" separator="›">
      {parts.map((part, index) => (
        <BreadcrumbItem key={`${part}-${index}`} isCurrent={index === parts.length - 1}>
          {part}
        </BreadcrumbItem>
      ))}
    </Breadcrumbs>
  );
}
