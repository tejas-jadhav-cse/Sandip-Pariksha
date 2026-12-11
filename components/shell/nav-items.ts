import {
  Bookmark,
  BookOpen,
  CalendarDays,
  ChartColumn,
  ChartLine,
  ClipboardCheck,
  DatabaseBackup,
  FileText,
  Files,
  Flag,
  FolderOpen,
  House,
  Layers,
  LayoutDashboard,
  Map,
  ListChecks,
  Megaphone,
  PencilLine,
  RadioTower,
  ScrollText,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';

/**
 * Sidebar destinations per role (spec §12.2–§12.4).
 *
 * `labelKey` is a key under the `nav.<role>` namespace in messages/*.json.
 * Icons come from lucide-react, because Astryx's built-in icon meanings cover
 * UI affordances only (close, search, filter…) and have nothing for domain
 * concepts like "syllabus" or "live exam". Astryx's own icons are still used
 * wherever it has one (DECISIONS.md D-13).
 */
export type NavRole = 'student' | 'faculty' | 'superAdmin';

export interface NavItem {
  /** Key under `nav.<role>` in the message catalogues. */
  labelKey: string;
  href: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: Record<NavRole, readonly NavItem[]> = {
  student: [
    {labelKey: 'home', href: '/s', icon: House},
    // The study side is the roadmap now (M10A §2). `/s/syllabus` still
    // answers — search results and the home card deep-link into it for the
    // quick test and the chapter PDFs — but it is no longer a destination of
    // its own, and it goes away once the roadmap can do both (D-85).
    {labelKey: 'roadmap', href: '/s/roadmap', icon: Map},
    {labelKey: 'chapterRoadmaps', href: '/s/roadmaps', icon: BookOpen},
    {labelKey: 'practice', href: '/s/practice', icon: PencilLine},
    {labelKey: 'mocks', href: '/s/practice/mocks', icon: FileText},
    {labelKey: 'live', href: '/s/live', icon: RadioTower},
    {labelKey: 'progress', href: '/s/progress', icon: ChartLine},
    {labelKey: 'bookmarks', href: '/s/bookmarks', icon: Bookmark},
  ],
  faculty: [
    {labelKey: 'dashboard', href: '/f', icon: LayoutDashboard},
    {labelKey: 'students', href: '/f/students', icon: Users},
    {labelKey: 'batches', href: '/f/batches', icon: Layers},
    {labelKey: 'roadmaps', href: '/f/roadmaps', icon: Map},
    {labelKey: 'content', href: '/f/content', icon: FolderOpen},
    {labelKey: 'questions', href: '/f/questions', icon: ListChecks},
    {labelKey: 'papers', href: '/f/papers', icon: Files},
    {labelKey: 'live', href: '/f/live', icon: RadioTower},
    {labelKey: 'checking', href: '/f/checking', icon: ClipboardCheck},
    {labelKey: 'analytics', href: '/f/analytics', icon: ChartColumn},
    {labelKey: 'flags', href: '/f/flags', icon: Flag},
    {labelKey: 'announcements', href: '/f/announcements', icon: Megaphone},
  ],
  superAdmin: [
    {labelKey: 'overview', href: '/sa', icon: LayoutDashboard},
    {labelKey: 'faculty', href: '/sa/faculty', icon: UserCog},
    {labelKey: 'years', href: '/sa/years', icon: CalendarDays},
    {labelKey: 'syllabus', href: '/sa/syllabus', icon: BookOpen},
    {labelKey: 'rules', href: '/sa/rules', icon: SlidersHorizontal},
    {labelKey: 'integrity', href: '/sa/integrity', icon: ShieldCheck},
    {labelKey: 'settings', href: '/sa/settings', icon: Settings},
    {labelKey: 'audit', href: '/sa/audit', icon: ScrollText},
    {labelKey: 'backups', href: '/sa/backups', icon: DatabaseBackup},
  ],
};

/** Mobile bottom tabs for students (spec §12.2). */
export const STUDENT_MOBILE_TABS: readonly NavItem[] = [
  {labelKey: 'home', href: '/s', icon: House},
  {labelKey: 'learn', href: '/s/roadmap', icon: Map},
  {labelKey: 'practice', href: '/s/practice', icon: PencilLine},
  // 'progressTab', not 'progress': a tab is four thumb-widths wide and the
  // sidebar's 'My progress' does not fit in one.
  {labelKey: 'progressTab', href: '/s/progress', icon: ChartLine},
];

/**
 * The selected sidebar item is the longest `href` that the current path starts
 * with, so `/s/roadmaps/3` keeps "Chapter roadmaps" highlighted while `/s` only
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
