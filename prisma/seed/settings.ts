import type {Prisma} from '@prisma/client';

/**
 * Global settings the super admin edits in `/sa/rules`, `/sa/integrity` and
 * `/sa/settings` (spec §12.4). Seeded with the spec's defaults so no screen
 * has to invent one, and read through `lib/settings.ts` from M2 onward.
 *
 * Seeding uses `create`-if-absent, never update: re-running the seed must not
 * silently undo a change the super admin made.
 */
export const DEFAULT_SETTINGS: {key: string; value: Prisma.InputJsonValue | null}[] = [
  // --- Scoring (spec §9.2) -------------------------------------------------
  {key: 'scoring.negativeMarking', value: false},
  // MCQ2 / MCQ3: any wrong option selected scores the whole question zero;
  // otherwise one mark per correct option selected.
  {key: 'scoring.mcqWrongOptionZero', value: true},
  {key: 'scoring.mcqPartialPerCorrect', value: true},
  // Q7: when more than five are attempted, the first five by section order
  // count. Pending confirmation against the board scheme (TODO.md).
  {key: 'scoring.shortCountFirstAttempted', value: true},
  // Q8: if both OR options are attempted, the higher mark counts.
  {key: 'scoring.codeHigherOfOr', value: true},
  {key: 'scoring.manualStep', value: 0.5},

  // --- Answer normalisation (spec §9.1) ------------------------------------
  {key: 'normalisation.ignoreTrailingPunctuation', value: true},

  // --- Readiness score (spec §9.4) -----------------------------------------
  {
    key: 'readiness.weights',
    value: {conceptAccuracy: 0.6, recentFullMocks: 0.3, syllabusAttempted: 0.1},
  },
  {key: 'readiness.recentMockCount', value: 3},

  // --- Live exam defaults (spec §12.4 /sa/integrity) -----------------------
  {
    key: 'liveExam.defaultRules',
    value: {
      warningLimit: 3,
      autoSubmitOnLimit: true,
      shuffle: true,
      lockdownRequired: false,
      releaseAnswers: false,
      releaseQ7Q8: true,
    },
  },

  // --- College and display (spec §12.4 /sa/settings) -----------------------
  {key: 'college.name', value: 'Sandip University Junior College, Nashik'},
  {key: 'college.logoKey', value: null},
  {key: 'display.showRank', value: false},
  {key: 'i18n.defaultLanguage', value: 'en'},
  {key: 'content.allowDownloadByDefault', value: false},

  // --- Security (spec §16) -------------------------------------------------
  {key: 'security.sessionTimeoutHours', value: 12},
  {key: 'security.forcePasswordChangeOnFirstLogin', value: false},
  {key: 'security.loginAttemptsBeforeLock', value: 5},
  {key: 'security.loginLockMinutes', value: 15},

  // --- Placeholder (TODO.md) -----------------------------------------------
  // The HSC IT exam date drives the countdown on the student home screen.
  {key: 'boardExamDate', value: null},
];
