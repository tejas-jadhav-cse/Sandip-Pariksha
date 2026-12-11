import {Text} from '@astryxdesign/core/Text';
import styles from './ContextBar.module.css';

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
 * course picker keep it; this says what the picker settled on.
 */
export interface StructureContext {
  school: string;
  className: string;
  course: string;
  subject: string;
}

export function ContextBar({context}: {context: StructureContext}) {
  const parts = [context.school, context.className, context.course, context.subject];

  return (
    <nav className={styles.bar} aria-label="Where you are">
      {parts.map((part, index) => (
        <span key={`${part}-${index}`} className={styles.part}>
          {index > 0 ? (
            <span className={styles.sep} aria-hidden="true">
              ›
            </span>
          ) : null}
          <Text type="supporting" color={index === parts.length - 1 ? 'primary' : 'secondary'}>
            {part}
          </Text>
        </span>
      ))}
    </nav>
  );
}
