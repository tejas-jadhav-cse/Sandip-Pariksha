/**
 * Sidebar destinations per role (spec §12.2–§12.4).
 *
 * `labelKey` is a key under the `nav.<role>` namespace in messages/*.json.
 * Icons are deliberately absent: Astryx's built-in icon meanings cover UI
 * affordances only (close, search, filter…), not domain concepts like
 * "syllabus" or "live exam". Picking an icon set is tracked in TODO.md.
 */
export type NavRole = 'student' | 'faculty' | 'superAdmin';

export interface NavItem {
  /** Key under `nav.<role>` in the message catalogues. */
  labelKey: string;
  href: string;
}

export const NAV_ITEMS: Record<NavRole, readonly NavItem[]> = {
  student: [
    {labelKey: 'home', href: '/s'},
    {labelKey: 'syllabus', href: '/s/syllabus'},
    {labelKey: 'practice', href: '/s/practice'},
    {labelKey: 'mocks', href: '/s/practice/mocks'},
    {labelKey: 'live', href: '/s/live'},
    {labelKey: 'progress', href: '/s/progress'},
    {labelKey: 'bookmarks', href: '/s/bookmarks'},
  ],
  faculty: [
    {labelKey: 'dashboard', href: '/f'},
    {labelKey: 'students', href: '/f/students'},
    {labelKey: 'batches', href: '/f/batches'},
    {labelKey: 'content', href: '/f/content'},
    {labelKey: 'questions', href: '/f/questions'},
    {labelKey: 'papers', href: '/f/papers'},
    {labelKey: 'live', href: '/f/live'},
    {labelKey: 'checking', href: '/f/checking'},
    {labelKey: 'analytics', href: '/f/analytics'},
    {labelKey: 'flags', href: '/f/flags'},
    {labelKey: 'announcements', href: '/f/announcements'},
  ],
  superAdmin: [
    {labelKey: 'overview', href: '/sa'},
    {labelKey: 'faculty', href: '/sa/faculty'},
    {labelKey: 'years', href: '/sa/years'},
    {labelKey: 'syllabus', href: '/sa/syllabus'},
    {labelKey: 'rules', href: '/sa/rules'},
    {labelKey: 'integrity', href: '/sa/integrity'},
    {labelKey: 'settings', href: '/sa/settings'},
    {labelKey: 'audit', href: '/sa/audit'},
    {labelKey: 'health', href: '/sa/health'},
    {labelKey: 'backups', href: '/sa/backups'},
  ],
};

/** Mobile bottom tabs for students (spec §12.2). */
export const STUDENT_MOBILE_TABS: readonly NavItem[] = [
  {labelKey: 'home', href: '/s'},
  {labelKey: 'learn', href: '/s/syllabus'},
  {labelKey: 'practice', href: '/s/practice'},
  {labelKey: 'progress', href: '/s/progress'},
];

/**
 * The selected sidebar item is the longest `href` that the current path starts
 * with, so `/s/syllabus/SCI-3` keeps "Syllabus" highlighted while `/s` only
 * matches exactly.
 */
export function selectedHref(items: readonly NavItem[], pathname: string): string | undefined {
  let best: NavItem | undefined;
  for (const item of items) {
    const matches = pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (!matches) continue;
    if (!best || item.href.length > best.href.length) best = item;
  }
  return best?.href;
}
