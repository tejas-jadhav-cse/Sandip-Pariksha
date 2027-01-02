import {
  Map,
  MessageSquare,
  Activity,
  BookOpen,
  CalendarDays,
  ChartColumn,
  ChartLine,
  CircleUserRound,
  ClipboardCheck,
  DatabaseBackup,
  FileChartColumn,
  FileText,
  House,
  Layers,
  LayoutDashboard,
  ListChecks,
  Network,
  PencilLine,
  Rocket,
  RadioTower,
  ScrollText,
  Settings,
  ShieldAlert,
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
  /**
   * Other path prefixes that belong to this destination. The chapter pages
   * live under /s/syllabus but are reached from "Syllabus & roadmaps", so
   * without this a student reading a chapter saw "Home" highlighted.
   */
  alsoMatches?: readonly string[];
}

export const NAV_ITEMS: Record<NavRole, readonly NavItem[]> = {
  student: [
    {labelKey: 'home', href: '/s', icon: House},
    // No separate "Syllabus" item: its index 308s to the roadmaps (D-103),
    // so the two led to one page. A student reaches a chapter's quick tests
    // from that chapter's roadmap.
    {labelKey: 'roadmap', href: '/s/roadmap', icon: Map, alsoMatches: ['/s/syllabus']},
    // Practice is its own item: untimed, answers at once. Tests are timed
    // papers in the exam screen (v2 §3).
    {labelKey: 'practice', href: '/s/practice', icon: PencilLine},
    {labelKey: 'tests', href: '/s/tests', icon: FileText},
    {labelKey: 'live', href: '/s/live', icon: RadioTower},
    {labelKey: 'progress', href: '/s/progress', icon: ChartLine},
  ],
  faculty: [
    {labelKey: 'dashboard', href: '/f', icon: LayoutDashboard},
    {labelKey: 'students', href: '/f/students', icon: Users},
    {labelKey: 'batches', href: '/f/batches', icon: Layers},
    {labelKey: 'structure', href: '/f/structure', icon: Network},
    {labelKey: 'roadmaps', href: '/f/roadmaps', icon: Map},
    {labelKey: 'questions', href: '/f/questions', icon: ListChecks},
    // Model papers and PYQs (D-126). Announcements still has no screen, and a
    // sidebar entry that lands on "Not built yet" is worse than no entry.
    {labelKey: 'papers', href: '/f/papers', icon: FileText},
    {labelKey: 'live', href: '/f/live', icon: RadioTower},
    {labelKey: 'checking', href: '/f/checking', icon: ClipboardCheck},
    // The client asked for the live exam reports in the menu (D-173).
    {labelKey: 'reports', href: '/f/reports', icon: FileChartColumn},
    // The owner's menu (D-129), with Integrity flags back (D-131).
    {labelKey: 'analytics', href: '/f/analytics', icon: ChartColumn},
    {labelKey: 'flags', href: '/f/flags', icon: ShieldAlert},
  ],
  superAdmin: [
    {labelKey: 'overview', href: '/sa', icon: LayoutDashboard},
    // Launch readiness (Phase 2 G6): the checklist before go-live.
    {labelKey: 'readiness', href: '/sa/readiness', icon: Rocket},
    {labelKey: 'faculty', href: '/sa/faculty', icon: UserCog},
    {labelKey: 'years', href: '/sa/years', icon: CalendarDays},
    {labelKey: 'syllabus', href: '/sa/syllabus', icon: BookOpen},
    {labelKey: 'rules', href: '/sa/rules', icon: SlidersHorizontal},
    {labelKey: 'integrity', href: '/sa/integrity', icon: ShieldCheck},
    {labelKey: 'settings', href: '/sa/settings', icon: Settings},
    {labelKey: 'audit', href: '/sa/audit', icon: ScrollText},
    {labelKey: 'health', href: '/sa/system', icon: Activity},
    {labelKey: 'backups', href: '/sa/backups', icon: DatabaseBackup},
    // Pilot feedback (Phase 2 G7): who is asked, and what they said.
    {labelKey: 'feedback', href: '/sa/feedback', icon: MessageSquare},
  ],
};

/**
 * Mobile bottom tabs for students. The owner's order (19 Dec 2026), replacing
 * spec §12.2's Home, Learn, Practice, Progress: "Learn" did not say what it
 * opened, and Tests had no tab. Live exam is not a tab (it needs a lab
 * desktop); it, My progress and the account are on the Profile tab.
 */
export const STUDENT_MOBILE_TABS: readonly NavItem[] = [
  {labelKey: 'home', href: '/s', icon: House},
  {labelKey: 'roadmapTab', href: '/s/roadmap', icon: Map, alsoMatches: ['/s/syllabus']},
  {labelKey: 'practice', href: '/s/practice', icon: PencilLine},
  {labelKey: 'tests', href: '/s/tests', icon: FileText},
  {
    labelKey: 'profileTab',
    href: '/s/profile',
    icon: CircleUserRound,
    alsoMatches: ['/s/progress', '/s/live', '/s/result', '/s/review'],
  },
];

/**
 * Mobile bottom tabs for faculty (spec §12.3, design/FacultyDashboardMobile):
 * the four jobs a teacher does from a phone. The rest is in the menu.
 */
export const FACULTY_MOBILE_TABS: readonly NavItem[] = [
  {labelKey: 'dashboard', href: '/f', icon: LayoutDashboard},
  {labelKey: 'students', href: '/f/students', icon: Users},
  {labelKey: 'live', href: '/f/live', icon: RadioTower},
  {labelKey: 'checking', href: '/f/checking', icon: ClipboardCheck},
];

/**
 * The selected sidebar item is the longest `href` that the current path starts
 * with, so `/s/syllabus/SCI-3` keeps "Syllabus" highlighted while `/s` only
 * matches exactly.
 */
export function selectedHref(items: readonly NavItem[], pathname: string): string | undefined {
  let best: {href: string; length: number} | undefined;
  for (const item of items) {
    for (const prefix of [item.href, ...(item.alsoMatches ?? [])]) {
      const matches = pathname === prefix || pathname.startsWith(`${prefix}/`);
      if (!matches) continue;
      if (!best || prefix.length > best.length) best = {href: item.href, length: prefix.length};
    }
  }
  return best?.href;
}
