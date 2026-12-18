'use client';

import {createContext, useContext, useEffect, useId, useState, useTransition} from 'react';
import {usePathname, useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import styles from './CourseSwitcher.module.css';

/**
 * The course tabs at the top of a faculty screen (D-122).
 *
 * The URL's `?course=` is the one source of truth. The server reads it and
 * renders that course, exactly — never a different one it thinks is better —
 * and hands the result back as `value`. Clicking a tab:
 *
 *  1. highlights it at once (`pending`), and never shows an older tab again,
 *     however many clicks are still in flight;
 *  2. replaces the URL inside a transition, so the server renders the new
 *     course while the old content stays on screen, dimmed;
 *  3. lets go of `pending` only when every navigation has landed, in the
 *     same commit that brings the new content.
 *
 * The old screens kept the selection in two places — the control's own
 * motion layer and the server's answer — and showed whichever was newer,
 * which is how a click flashed new → old → new (D-122).
 */

export interface CourseOption {
  id: string;
  label: string;
}

interface SwitchState {
  /** What the tabs show: the click in flight, else what the server rendered. */
  shown: string;
  /** The content region's id, so each tab can say which panel it controls. */
  panelId: string;
  isPending: boolean;
  choose: (id: string) => void;
}

const SwitchContext = createContext<SwitchState | null>(null);

/** The value an "All courses" tab carries: no `?course=` in the URL. */
export const ALL_COURSES = '__all__';

export function CourseSwitch({
  value,
  param = 'course',
  clear = [],
  children,
}: {
  /** The course the server rendered — read from the URL, or its default. */
  value: string;
  param?: string;
  /** Other parameters that mean nothing in another course (a chapter, a page). */
  clear?: readonly string[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, setPending] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const panelId = useId();

  // Every navigation from the tabs has landed: the props now carry the last
  // one, so the optimistic value has nothing left to say.
  useEffect(() => {
    if (!isPending) setPending(null);
  }, [isPending]);

  const choose = (id: string): void => {
    if (id === (pending ?? value)) return;
    setPending(id);
    const params = new URLSearchParams(window.location.search);
    for (const key of clear) params.delete(key);
    if (id === ALL_COURSES) params.delete(param);
    else params.set(param, id);
    const query = params.toString();
    startTransition(() => {
      router.replace(query ? `${pathname}?${query}` : pathname, {scroll: false});
    });
  };

  return (
    <SwitchContext
      value={{shown: pending ?? value, panelId, isPending: isPending || pending !== null, choose}}
    >
      {children}
    </SwitchContext>
  );
}

function useSwitch(): SwitchState {
  const state = useContext(SwitchContext);
  if (!state) throw new Error('CourseTabs and CourseContent belong inside a CourseSwitch.');
  return state;
}

/**
 * Whether `CourseTabs` draws anything for these courses. A page frame passes
 * the tabs only when it does, so a one-course college gets the header's
 * normal bottom padding instead of an empty tab row (D-137).
 */
export function hasCourseTabs(courses: readonly CourseOption[], withAll = false): boolean {
  return courses.length + (withAll ? 1 : 0) >= 2;
}

/**
 * The tabs themselves. Renders nothing when there is only one course. They go
 * in the page frame's `tabs` slot, flush with the header's own divider
 * (D-137), so they draw none of their own.
 */
export function CourseTabs({
  courses,
  withAll = false,
}: {
  courses: readonly CourseOption[];
  /** Offer "All courses" first, for screens that can show every course at once. */
  withAll?: boolean;
}) {
  const t = useTranslations('courseSwitcher');
  const {shown, panelId, choose} = useSwitch();
  if (!hasCourseTabs(courses, withAll)) return null;

  return (
    <div className={styles.tabs} data-testid="course-tabs">
      <TabList
        role="tablist"
        aria-label={t('label')}
        value={shown}
        onChange={choose}
        overflow="auto"
      >
        {withAll ? <Tab value={ALL_COURSES} label={t('all')} panelId={panelId} /> : null}
        {courses.map((course) => (
          <Tab key={course.id} value={course.id} label={course.label} panelId={panelId} />
        ))}
      </TabList>
    </div>
  );
}

/**
 * The part of the screen that belongs to the selected course. While a switch
 * is in flight it stays put and dims — the header, the tabs and everything
 * outside stay exactly as they are.
 */
export function CourseContent({children}: {children: React.ReactNode}) {
  const {isPending, panelId} = useSwitch();
  return (
    <section
      id={panelId}
      role="tabpanel"
      className={styles.content}
      aria-busy={isPending || undefined}
      data-pending={isPending ? 'true' : undefined}
      data-testid="course-content"
    >
      {children}
    </section>
  );
}
