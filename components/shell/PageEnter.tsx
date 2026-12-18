import styles from './PageFrame.module.css';

/**
 * Wraps a role area's pages from its `template.tsx`, which Next re-mounts on
 * every navigation — so each page change plays the short enter transition.
 */
export function PageEnter({
  children,
  fill = false,
}: {
  children: React.ReactNode;
  /**
   * The page is an Astryx `Layout` (components/layout/PageFrame, D-137) that
   * pins its header and scrolls its own content, so this wrapper passes the
   * full height down instead of growing with the page.
   */
  fill?: boolean;
}) {
  return <div className={fill ? `${styles.enter} ${styles.fill}` : styles.enter}>{children}</div>;
}
