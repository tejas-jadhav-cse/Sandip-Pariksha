import styles from './PageFrame.module.css';

/**
 * Wraps a role area's pages from its `template.tsx`, which Next re-mounts on
 * every navigation — so each page change plays the short enter transition.
 */
export function PageEnter({children}: {children: React.ReactNode}) {
  return <div className={styles.enter}>{children}</div>;
}
