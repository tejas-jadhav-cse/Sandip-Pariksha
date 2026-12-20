# Motion

How the app moves (D-153). Motion has four jobs: **orient** (where am I, where
did this come from), **confirm** (it worked), **guide** (look here) and
**soften waiting**. An animation that does none of them is removed.

## Astryx decides first

Astryx (`pnpm exec astryx docs motion`) ships the motion foundations, and they
win every conflict:

- **Tokens:** `--duration-fast-min/fast/fast-max` (130/175/230 ms),
  `--duration-medium-min/medium/medium-max` (310/410/550 ms), `--duration-slow*`
  (continuous loops only), `--duration-exit`; curves `--ease-standard`,
  `--ease-entrance`, `--ease-move` (all one decelerating curve at the
  theme's `standard` character) and `--ease-exit` (accelerating).
- **Components that already animate** keep their own motion, untouched:
  Dialog, AlertDialog, Drawer, BottomSheet (drag to close with springs and
  velocity), Popover, Menu, Tooltip, Toast, TabList, SegmentedControl,
  Collapsible, Switch, Checkbox, Button / IconButton (press feedback), Skeleton,
  Spinner, ProgressBar.
- **Script motion:** Astryx's animator, springs, gestures (pan, velocity,
  rubber band) and haptics are inside `@astryxdesign/core`. The app adds
  **no JS animation library** (0 KB).
- **Reduce Motion policy:** nothing moves, scales or clips. With a mouse the
  change is instant; under a finger it is an opacity-only cross-fade of
  200 ms or less.

## The app's tokens (`lib/motion/motion.css`)

Aliases that pick an Astryx token for each job. Use these in CSS modules.

| Token | Astryx token | Use |
|---|---|---|
| `--motion-instant` | `--duration-fast-min` (130 ms) | press, small colour changes |
| `--motion-fast` | `--duration-fast` (175 ms) | hover, tabs, chips, toggles, page content |
| `--motion-base` | `--duration-fast-max` (230 ms) | cards, dropdowns, entrances |
| `--motion-slow` | `--duration-medium-min` (310 ms) | dialogs, sheets, side panels |
| `--motion-exit` | `--duration-exit` | anything leaving |
| `--motion-ease-enter` | `--ease-entrance` | things arriving |
| `--motion-ease-exit` | `--ease-exit` | things leaving |
| `--motion-ease-move` | `--ease-move` | moving within the screen |
| `--motion-rise` / `--motion-nudge` / `--motion-slide` | `--spacing-2` / `-1` / `-6` | travel distances |
| `--motion-travel` | — | 1, or 0 under Reduce motion: multiply every distance by it |

Never animate `width`, `height`, `top` or `left`; use `transform` and
`opacity`. Nothing over 400 ms except a deliberate celebration.

## Patterns

| Class / helper | Does | Job |
|---|---|---|
| `.motion-fade` | fades in | orient |
| `.motion-fade-up` | fades in, rises 8 px | orient |
| `.motion-scale-in` | fades in from 0.96 | orient |
| `.motion-slide-from-right` / `-bottom` | slides in from an edge | orient |
| `.motion-stagger` | children fade up 30 ms apart, capped at 8 | orient |
| `.motion-swap` | on a container: whatever replaces its `aria-busy` skeleton fades in | soften waiting |
| `.motion-step-forward` / `-back` | a step in a sequence slides in from the right / left | orient |
| `.motion-stagger-inner` | wrap a grid: its cells come in turn | orient |
| `.motion-breathe` | slow opacity loop for "still waiting" (never on a paper) | soften waiting |
| `.motion-flag` | a count that went up bumps and lights once (re-key to replay) | guide |
| `data-motion-once="home"` + `<MotionOnce id="home" />` | an entrance plays once per session | orient |
| `data-motion-inview` + `data-motion-draw="grow-x\|grow-y\|reveal-x"` | a chart draws in when first on screen | orient |
| `<CountUpNumber value storageKey />` | counts from the value last shown on this device | confirm |
| `burstConfetti(el)` (extras) | one small burst for a milestone | confirm |
| `haptic(ms)` (extras) | a short vibration on Android, off under Reduce motion | confirm |
| `.motion-press` | scale 0.98 on press — custom surfaces only | confirm |
| `.motion-tabular` | tabular figures for changing numbers | — |
| `useCountUp()` (`lib/motion/extras`) | number animates to its value in 600 ms | confirm |
| Astryx `Skeleton` | shimmer while loading (static under Reduce motion) | soften waiting |
| `useReducedMotion()`, `isMotionReduced()` | script checks | — |
| `motionMs('--motion-base')` | a token in ms for the Web Animations API | — |

## When to use what

| Situation | Use |
|---|---|
| Hover, focus, toggle | an Astryx component's own state; else a colour transition on `--motion-fast` |
| Something appears on the page | `.motion-fade-up` (or `.motion-fade` if it must not move) |
| A list of cards appears | `.motion-stagger` on the list |
| A panel, sheet, dialog, menu, toast | the Astryx component — don't add motion |
| Something leaves | `--motion-exit` on `--motion-ease-exit`, or no exit at all (menus, tooltips) |
| A number changes | `useCountUp` + `.motion-tabular` |
| Waiting for data | Astryx `Skeleton` shaped like the final layout, marked `aria-busy="true"`, inside a `.motion-swap` container |
| A page change | nothing to do: the role area's `template.tsx` plays the content entrance (D-154) |
| A tab panel changes | key the panel by tab and give it `.motion-fade` |
| The exam screen | functional motion only (question change, autosave, timer threshold) |

## Reduce motion

One switch, in `lib/motion/motion.css`: every `--motion-*` duration becomes
0 ms (mouse) or a short opacity fade (finger), `--motion-travel` becomes 0.
So any pattern built on the tokens is reduced for free.

The choice — **Follow device** (default), **On**, **Off** — is in the student's
Profile page and the sidebar's account card for every role. It is stored in
`localStorage` (`sp-motion`) on the device, not on the account, and set on
`<html data-motion>` by an inline head script before first paint.

- **On** also reaches Astryx components: a CSS rule stops their CSS
  transitions, and Astryx's own mark (`data-astryx-reduced-motion`) makes its
  script animator reduce too.
- **Off** plays the app's own motion even when the OS asks for less. Astryx
  components still follow the OS: Astryx lets no app loosen it.

Effects that are not Astryx patterns (count-up, confetti, chart draw-in, the
activity-map fill, the lobby countdown) live in `lib/motion/extras`, so they
can be removed in one change.

## The exam paper

Functional motion only (D-157): no page transition, stagger, count-up,
confetti, hover lift or loop. The clock pulses softly once when it turns red;
Astryx's Banner and Dialog keep their own motion. `tests/unit/motion.test.ts`
fails if a motion class or a looping animation appears under
`components/exam` (outside the result and review pages), and
`tests/e2e/motion.desktop.spec.ts` checks the running animations on a paper.

## Decisions

D-153 motion system · D-154 app-wide transitions (why not the View
Transitions API yet) · D-155 micro-interactions · D-156 student screens ·
D-157 exam screen · D-158 faculty and super admin · D-159 extras · D-160
checks and budgets.
